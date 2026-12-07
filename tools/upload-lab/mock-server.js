/**
 * 假服务端：用函数调用模拟 HTTP 接口，数据落 IndexedDB。
 * 不依赖 DOM，可单独在控制台里调用验证。
 */

const DB_NAME = 'toolbox-upload-lab';
const DB_VERSION = 1;
const SESSIONS = 'sessions';
const CHUNKS = 'chunks';

/**
 * @typedef {Object} SessionView
 * @property {string} id
 * @property {string} fileKey
 * @property {string} name
 * @property {number} size
 * @property {string} type
 * @property {number} lastModified
 * @property {'real'|'virtual'} source
 * @property {number} [seed]
 * @property {number} chunkSize
 * @property {number} totalChunks
 * @property {number[]} received
 * @property {number} receivedBytes
 * @property {'uploading'|'completed'} status
 * @property {number} createdAt
 * @property {number} updatedAt
 * @property {number} [completedAt]
 */

export class MockHttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'MockHttpError';
    this.status = status;
    this.code = code;
  }
}

function abortError() {
  return new DOMException('上传已中止', 'AbortError');
}

function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      reject(abortError());
      return;
    }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, Math.max(0, ms));
    function onAbort() {
      clearTimeout(timer);
      reject(abortError());
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

function promisify(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function done(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || abortError());
  });
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SESSIONS)) {
        const store = db.createObjectStore(SESSIONS, { keyPath: 'id' });
        store.createIndex('fileKey', 'fileKey', { unique: false });
      }
      if (!db.objectStoreNames.contains(CHUNKS)) {
        db.createObjectStore(CHUNKS, { keyPath: ['sessionId', 'index'] });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function toView(record) {
  return {
    id: record.id,
    fileKey: record.fileKey,
    name: record.name,
    size: record.size,
    type: record.type || '',
    lastModified: record.lastModified,
    source: record.source,
    seed: record.seed,
    chunkSize: record.chunkSize,
    totalChunks: record.totalChunks,
    received: [...record.received],
    receivedBytes: record.receivedBytes,
    status: record.status,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    completedAt: record.completedAt,
  };
}

/**
 * 创建假服务端实例（接口函数 + IndexedDB 落库）。
 * @param {Object} [initial] 覆盖默认模拟参数（延迟、带宽、失败率）
 * @returns {Object} 含全部模拟接口方法的服务端实例
 */
export function createMockServer(initial = {}) {
  const config = {
    baseLatency: 60,
    jitter: 80,
    bandwidth: 10 * 1024 * 1024,
    failureRate: 0,
    ...initial,
  };
  let dbPromise = null;

  const db = () => {
    if (!dbPromise) dbPromise = openDatabase();
    return dbPromise;
  };

  /**
   * 更新模拟参数。
   * @param {Object} partial 要覆盖的延迟/带宽/失败率字段
   * @returns {void}
   */
  function configure(partial) {
    Object.assign(config, partial || {});
  }

  async function findOpenSession(database, fileKey) {
    const tx = database.transaction(SESSIONS, 'readonly');
    const index = tx.objectStore(SESSIONS).index('fileKey');
    const list = await promisify(index.getAll(fileKey));
    const open = list.filter((item) => item.status !== 'completed');
    open.sort((a, b) => b.updatedAt - a.updatedAt);
    return open[0] || null;
  }

  /**
   * 创建或复用上传会话。
   * @param {Object} meta 文件元信息（fileKey/size/name 等）
   * @param {number} chunkSize 分片字节数
   * @returns {Promise<SessionView>} 会话视图
   */
  async function initSession(meta, chunkSize) {
    if (!Number.isFinite(chunkSize) || chunkSize <= 0) {
      throw new MockHttpError(400, 'BAD_CHUNK_SIZE', '分片大小无效');
    }
    if (!meta || !meta.fileKey || !Number.isFinite(meta.size) || meta.size <= 0) {
      throw new MockHttpError(400, 'BAD_META', '文件信息不完整');
    }
    const database = await db();
    const existing = await findOpenSession(database, meta.fileKey);
    if (existing) {
      if (existing.chunkSize !== chunkSize) {
        throw new MockHttpError(
          409,
          'CHUNK_SIZE_MISMATCH',
          `会话 ${existing.id.slice(0, 8)} 使用 ${existing.chunkSize} 字节分片，请改回该值`,
        );
      }
      const record = { ...existing, updatedAt: Date.now(), status: 'uploading' };
      const tx = database.transaction(SESSIONS, 'readwrite');
      tx.objectStore(SESSIONS).put(record);
      await done(tx);
      return toView(record);
    }
    const totalChunks = Math.ceil(meta.size / chunkSize);
    const record = {
      id: crypto.randomUUID(),
      fileKey: meta.fileKey,
      name: meta.name,
      size: meta.size,
      type: meta.type || '',
      lastModified: meta.lastModified || 0,
      source: meta.source || 'real',
      seed: meta.seed,
      chunkSize,
      totalChunks,
      received: [],
      receivedBytes: 0,
      status: 'uploading',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const tx = database.transaction(SESSIONS, 'readwrite');
    tx.objectStore(SESSIONS).add(record);
    await done(tx);
    return toView(record);
  }

  /**
   * 查询会话状态。
   * @param {string} sessionId 会话 id
   * @returns {Promise<SessionView>} 会话视图
   */
  async function getSession(sessionId) {
    const database = await db();
    const tx = database.transaction(SESSIONS, 'readonly');
    const record = await promisify(tx.objectStore(SESSIONS).get(sessionId));
    if (!record) throw new MockHttpError(404, 'SESSION_NOT_FOUND', '会话不存在');
    return toView(record);
  }

  /**
   * 上传单个分片，重复分片幂等返回。
   * @param {{sessionId: string, index: number, blob: Blob, signal?: AbortSignal}} params 分片参数
   * @returns {Promise<SessionView>} 更新后的会话视图
   */
  async function putChunk({ sessionId, index, blob, signal }) {
    const byteLength = blob ? blob.size : 0;
    const latency = config.baseLatency + byteLength / config.bandwidth + Math.random() * config.jitter;
    await delay(latency, signal);
    if (Math.random() < config.failureRate) {
      throw new MockHttpError(500, 'INJECTED_FAULT', '服务端注入失败');
    }
    const database = await db();
    const tx = database.transaction([SESSIONS, CHUNKS], 'readwrite');
    const sessionStore = tx.objectStore(SESSIONS);
    const chunkStore = tx.objectStore(CHUNKS);
    const record = await promisify(sessionStore.get(sessionId));
    if (!record) {
      tx.abort();
      throw new MockHttpError(404, 'SESSION_NOT_FOUND', '会话不存在');
    }
    if (!Number.isInteger(index) || index < 0 || index >= record.totalChunks) {
      tx.abort();
      throw new MockHttpError(400, 'BAD_INDEX', '分片序号越界');
    }
    const exists = await promisify(chunkStore.getKey([sessionId, index]));
    if (exists !== undefined) {
      await done(tx);
      return toView(record);
    }
    chunkStore.put({ sessionId, index, blob, size: byteLength, receivedAt: Date.now() });
    record.received = [...record.received, index].sort((a, b) => a - b);
    record.receivedBytes += byteLength;
    record.updatedAt = Date.now();
    record.status = 'uploading';
    sessionStore.put(record);
    await done(tx);
    return toView(record);
  }

  /**
   * 校验完整性并按序合并分片。
   * @param {string} sessionId 会话 id
   * @returns {Promise<{blob: Blob, session: Object}>} 合并结果与会话视图
   */
  async function completeSession(sessionId) {
    const database = await db();
    const tx = database.transaction([SESSIONS, CHUNKS], 'readwrite');
    const sessionStore = tx.objectStore(SESSIONS);
    const chunkStore = tx.objectStore(CHUNKS);
    const record = await promisify(sessionStore.get(sessionId));
    if (!record) {
      tx.abort();
      throw new MockHttpError(404, 'SESSION_NOT_FOUND', '会话不存在');
    }
    if (record.received.length !== record.totalChunks) {
      tx.abort();
      throw new MockHttpError(
        409,
        'INCOMPLETE',
        `还缺 ${record.totalChunks - record.received.length} 个分片`,
      );
    }
    const range = IDBKeyRange.bound([sessionId, 0], [sessionId, record.totalChunks - 1]);
    const chunks = await promisify(chunkStore.getAll(range));
    chunks.sort((a, b) => a.index - b.index);
    const blob = new Blob(chunks.map((item) => item.blob), { type: record.type || '' });
    if (blob.size !== record.size) {
      tx.abort();
      throw new MockHttpError(500, 'MERGE_SIZE_MISMATCH', '合并后大小与文件不一致');
    }
    const updated = { ...record, status: 'completed', completedAt: Date.now(), updatedAt: Date.now() };
    sessionStore.put(updated);
    await done(tx);
    return { blob, session: toView(updated) };
  }

  /**
   * 删除会话及其全部分片。
   * @param {string} sessionId 会话 id
   * @returns {Promise<{freedBytes: number}>} 释放的字节数
   */
  async function cancelSession(sessionId) {
    const database = await db();
    const tx = database.transaction([SESSIONS, CHUNKS], 'readwrite');
    const sessionStore = tx.objectStore(SESSIONS);
    const chunkStore = tx.objectStore(CHUNKS);
    const record = await promisify(sessionStore.get(sessionId));
    if (!record) {
      tx.abort();
      throw new MockHttpError(404, 'SESSION_NOT_FOUND', '会话不存在');
    }
    const range = IDBKeyRange.bound([sessionId, 0], [sessionId, Number.MAX_SAFE_INTEGER]);
    chunkStore.delete(range);
    sessionStore.delete(sessionId);
    await done(tx);
    return { freedBytes: record.receivedBytes };
  }

  /**
   * 列出未完成会话，按更新时间倒序。
   * @returns {Promise<SessionView[]>} 会话视图数组
   */
  async function listIncompleteSessions() {
    const database = await db();
    const tx = database.transaction(SESSIONS, 'readonly');
    const list = await promisify(tx.objectStore(SESSIONS).getAll());
    return list
      .filter((item) => item.status !== 'completed')
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(toView);
  }

  /**
   * 读取浏览器存储配额与占用。
   * @returns {Promise<{supported: boolean, usage: number, quota: number}>} 配额信息
   */
  async function estimateStorage() {
    if (!navigator.storage || typeof navigator.storage.estimate !== 'function') {
      return { supported: false, usage: 0, quota: 0 };
    }
    try {
      const info = await navigator.storage.estimate();
      return { supported: true, usage: info.usage || 0, quota: info.quota || 0 };
    } catch {
      return { supported: false, usage: 0, quota: 0 };
    }
  }

  /**
   * 清空全部会话与分片。
   * @returns {Promise<{cleared: boolean}>} 清理结果
   */
  async function clearAll() {
    const database = await db();
    const tx = database.transaction([SESSIONS, CHUNKS], 'readwrite');
    tx.objectStore(CHUNKS).clear();
    tx.objectStore(SESSIONS).clear();
    await done(tx);
    return { cleared: true };
  }

  return {
    configure,
    initSession,
    getSession,
    putChunk,
    completeSession,
    cancelSession,
    listIncompleteSessions,
    estimateStorage,
    clearAll,
  };
}
