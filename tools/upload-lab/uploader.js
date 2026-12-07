/**
 * 上传引擎：切片、并发池、暂停/继续、取消、按片重试、合并。
 * 不接触 DOM，也不直接操作 IndexedDB，全部通过 server 接口完成。
 */

export const UPLOAD_STATE = Object.freeze({
  idle: 'idle',
  preparing: 'preparing',
  uploading: 'uploading',
  pausing: 'pausing',
  paused: 'paused',
  completing: 'completing',
  done: 'done',
  canceled: 'canceled',
  error: 'error',
});

const RETRY_LIMIT = 3;
const BASE_BACKOFF = 300;

/**
 * 创建上传引擎实例。
 * @param {Object} server 假服务端实例（Task 2 createMockServer 返回值）
 * @param {Object} [options] 可覆盖默认参数：chunkSize、concurrency
 * @returns {Object} 上传引擎控制接口与事件订阅方法
 */
export function createUploader(server, options = {}) {
  const settings = { chunkSize: 1024 * 1024, concurrency: 4, ...options };
  const listeners = new Map();

  let source = null;
  let fileKey = '';
  let session = null;
  let state = UPLOAD_STATE.idle;
  let error = null;
  let queue = [];
  let status = new Map();
  let failures = new Set();
  let active = new Map();
  let paused = false;
  let canceled = false;
  let runToken = 0;
  let objectUrl = '';

  function emit(type, payload) {
    const handlers = listeners.get(type);
    if (!handlers) return;
    handlers.forEach((handler) => handler(payload));
  }

  function log(level, text) {
    emit('log', { level, text });
  }

  function setState(next) {
    state = next;
    emit('state', snapshot());
  }

  /** 生成当前状态快照，供事件与 UI 渲染使用。 */
  function snapshot() {
    return {
      state,
      error: error ? { message: error.message, status: error.status, code: error.code } : null,
      totalBytes: session ? session.size : source ? source.size : 0,
      receivedBytes: session ? session.receivedBytes : 0,
      totalChunks: session ? session.totalChunks : 0,
      doneChunks: session ? session.received.length : 0,
      failures: [...failures].sort((a, b) => a - b),
      active: [...active.keys()].sort((a, b) => a - b),
      session,
      source: source
        ? { name: source.name, size: source.size, source: source.source, seed: source.seed, fileKey }
        : null,
    };
  }

  /** 更新并广播单个分片的状态。 */
  function setChunk(index, next) {
    status.set(index, next);
    emit('chunk', { index, status: next });
  }

  /** 以服务端 received 为准，重建本地分片状态并清空失败集合。 */
  function resetChunkStatus() {
    status = new Map();
    failures.clear();
    if (!session) return;
    for (let index = 0; index < session.totalChunks; index += 1) {
      status.set(index, 'pending');
    }
    session.received.forEach((index) => status.set(index, 'done'));
  }

  /** 按会话缺失的分片重建上传队列。 */
  function buildQueue() {
    if (!session) {
      queue = [];
      return;
    }
    const received = new Set(session.received);
    queue = [];
    for (let index = 0; index < session.totalChunks; index += 1) {
      if (!received.has(index)) queue.push(index);
    }
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /** 指数退避：300ms * 2^attempt + 0–100ms 抖动。 */
  function backoff(attempt) {
    return BASE_BACKOFF * 2 ** attempt + Math.random() * 100;
  }

  function abortAll() {
    active.forEach((controller) => controller.abort());
  }

  function revokeUrl() {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = '';
    }
  }

  function selectSource(next) {
    if (state === UPLOAD_STATE.uploading || state === UPLOAD_STATE.preparing) {
      throw new Error('上传进行中，不能更换文件');
    }
    revokeUrl();
    source = next;
    fileKey = '';
    session = null;
    error = null;
    paused = false;
    canceled = false;
    queue = [];
    status = new Map();
    failures.clear();
    setState(UPLOAD_STATE.idle);
  }

  async function ensureFingerprint() {
    if (!source) throw new Error('请先选择文件');
    if (!fileKey) {
      log('info', 'HASH 计算文件指纹…');
      fileKey = await source.fingerprint();
      log('success', `HASH fileKey=${fileKey.slice(0, 8)}`);
    }
    return fileKey;
  }

  function configure(partial) {
    Object.assign(settings, partial || {});
  }

  /** 并发 worker：循环取片，直到队列空或收到暂停/取消/换代。 */
  async function workerLoop(token) {
    while (token === runToken && !paused && !canceled) {
      const index = queue.shift();
      if (index === undefined) return;
      await uploadOne(index);
    }
  }

  async function run() {
    const token = ++runToken;
    const workers = [];
    for (let i = 0; i < Math.max(1, settings.concurrency); i += 1) {
      workers.push(workerLoop(token));
    }
    await Promise.all(workers);
  }

  /** 上传单个分片：含重试、退避、中止与配额/404 特殊处理。 */
  async function uploadOne(index) {
    setChunk(index, 'active');
    for (let attempt = 0; attempt <= RETRY_LIMIT; attempt += 1) {
      if (paused || canceled || !session) {
        setChunk(index, paused || canceled ? 'paused' : 'pending');
        return;
      }
      const controller = new AbortController();
      active.set(index, controller);
      const start = index * settings.chunkSize;
      const blob = source.slice(start, Math.min(start + settings.chunkSize, source.size));
      try {
        session = await server.putChunk({
          sessionId: session.id,
          index,
          blob,
          signal: controller.signal,
        });
        active.delete(index);
        failures.delete(index);
        setChunk(index, 'done');
        log('success', `PUT  /upload/chunk/${index} 200 ${blob.size} B`);
        emit('progress', snapshot());
        return;
      } catch (err) {
        active.delete(index);
        if (err && err.name === 'AbortError') {
          setChunk(index, paused || canceled ? 'paused' : 'pending');
          if (paused && active.size === 0 && !canceled) setState(UPLOAD_STATE.paused);
          return;
        }
        if (err && err.name === 'QuotaExceededError') {
          error = err;
          log('error', `PUT  /upload/chunk/${index} 存储配额不足，停止上传`);
          setState(UPLOAD_STATE.error);
          emit('error', { message: '存储配额不足：请点「清理所有数据」后重试' });
          return;
        }
        if (err && err.status === 404) {
          active.delete(index);
          error = err;
          log('error', `PUT  /upload/chunk/${index} 404 会话已失效，停止上传`);
          setState(UPLOAD_STATE.error);
          emit('error', { message: err.message });
          return;
        }
        if (attempt === RETRY_LIMIT) {
          failures.add(index);
          setChunk(index, 'failed');
          log('error', `PUT  /upload/chunk/${index} ${err.status || 'ERR'} 重试耗尽`);
          emit('progress', snapshot());
          return;
        }
        log('warn', `PUT  /upload/chunk/${index} ${err.status || 'ERR'} 第 ${attempt + 1} 次失败，退避重试`);
        await sleep(backoff(attempt));
      }
    }
  }

  /** 合并分片、生成 object URL 并广播 done。 */
  async function complete() {
    setState(UPLOAD_STATE.completing);
    log('info', 'POST /upload/complete 合并分片');
    try {
      const result = await server.completeSession(session.id);
      session = result.session;
      revokeUrl();
      objectUrl = URL.createObjectURL(result.blob);
      setState(UPLOAD_STATE.done);
      log('success', `COMPLETE 校验通过 ${result.blob.size} B`);
      emit('done', { url: objectUrl, size: result.blob.size, name: session.name });
    } catch (err) {
      error = err;
      setState(UPLOAD_STATE.error);
      log('error', `COMPLETE ${err.status || ''} ${err.message}`);
      emit('error', { message: err.message });
    }
  }

  /** 计算指纹、创建/复用会话并开始上传。 */
  async function start() {
    if (!source) throw new Error('请先选择文件');
    if (state === UPLOAD_STATE.uploading || state === UPLOAD_STATE.preparing) return;
    paused = false;
    canceled = false;
    error = null;
    setState(UPLOAD_STATE.preparing);
    try {
      await ensureFingerprint();
      log('info', `POST /upload/init chunkSize=${settings.chunkSize}`);
      session = await server.initSession(
        {
          fileKey,
          name: source.name,
          size: source.size,
          type: source.type,
          lastModified: source.lastModified,
          source: source.source,
          seed: source.seed,
        },
        settings.chunkSize,
      );
    } catch (err) {
      error = err;
      setState(UPLOAD_STATE.error);
      emit('error', { message: err.message });
      return;
    }
    resetChunkStatus();
    emit('session', snapshot());
    if (session.received.length > 0) {
      log('warn', `RESUME 复用会话，已收 ${session.received.length}/${session.totalChunks}`);
    }
    log('info', `会话 ${session.id.slice(0, 8)}，共 ${session.totalChunks} 片`);
    buildQueue();
    setState(UPLOAD_STATE.uploading);
    await run();
    if (state !== UPLOAD_STATE.uploading) return;
    if (failures.size > 0) {
      error = new Error(`有 ${failures.size} 个分片重试耗尽`);
      setState(UPLOAD_STATE.error);
      return;
    }
    await complete();
  }

  /** 中止在途分片并停止取新任务。 */
  function pause() {
    if (state !== UPLOAD_STATE.uploading) return;
    paused = true;
    runToken += 1;
    setState(UPLOAD_STATE.pausing);
    log('warn', `PAUSE 中止 ${active.size} 个在途分片`);
    abortAll();
    if (active.size === 0) setState(UPLOAD_STATE.paused);
  }

  /** 先向服务端对账，再补齐缺失分片。 */
  async function resume() {
    if (state !== UPLOAD_STATE.paused || !session) return;
    paused = false;
    setState(UPLOAD_STATE.uploading);
    log('info', 'GET  /upload/status 对账');
    try {
      session = await server.getSession(session.id);
    } catch (err) {
      error = err;
      setState(UPLOAD_STATE.error);
      emit('error', { message: err.message });
      return;
    }
    resetChunkStatus();
    emit('session', snapshot());
    buildQueue();
    log('info', `待补 ${queue.length} 片`);
    await run();
    if (state !== UPLOAD_STATE.uploading) return;
    if (failures.size > 0) {
      error = new Error(`有 ${failures.size} 个分片重试耗尽`);
      setState(UPLOAD_STATE.error);
      return;
    }
    await complete();
  }

  /** 中止上传并删除服务端会话与分片。 */
  async function cancel() {
    if (!session) {
      canceled = true;
      paused = true;
      runToken += 1;
      setState(UPLOAD_STATE.canceled);
      return;
    }
    paused = true;
    canceled = true;
    runToken += 1;
    setState(UPLOAD_STATE.pausing);
    abortAll();
    log('warn', 'DELETE /upload/session 删除会话与分片');
    try {
      await server.cancelSession(session.id);
      log('success', '已取消，服务端数据已清理');
    } catch (err) {
      log('error', `DELETE /upload/session ${err.status || 'ERR'} ${err.message}`);
    }
    session = null;
    queue = [];
    status = new Map();
    failures.clear();
    revokeUrl();
    setState(UPLOAD_STATE.canceled);
  }

  /** 将失败分片重新排队并继续上传。 */
  async function retryFailed() {
    if (!session || paused || state === UPLOAD_STATE.uploading) return;
    const list = [...failures];
    if (!list.length) return;
    failures.clear();
    list.forEach((index) => {
      status.set(index, 'pending');
      queue.push(index);
      emit('chunk', { index, status: 'pending' });
    });
    error = null;
    log('info', `RETRY 重新排队 ${list.length} 片`);
    setState(UPLOAD_STATE.uploading);
    await run();
    if (state !== UPLOAD_STATE.uploading) return;
    if (failures.size > 0) {
      error = new Error(`有 ${failures.size} 个分片重试耗尽`);
      setState(UPLOAD_STATE.error);
      return;
    }
    await complete();
  }

  function on(type, handler) {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(handler);
    return () => listeners.get(type).delete(handler);
  }

  return {
    selectSource,
    ensureFingerprint,
    configure,
    start,
    pause,
    resume,
    cancel,
    retryFailed,
    getState: () => state,
    getSnapshot: snapshot,
    on,
  };
}
