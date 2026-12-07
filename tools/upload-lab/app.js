/**
 * 页面接线：把 DOM 控件、文件源、上传引擎与假服务端连起来。
 * 只负责订阅事件并渲染 UI，不直接操作 IndexedDB。
 */

import { createMockServer } from './mock-server.js';
import { fromFile, fromVirtual } from './virtual-file.js';
import { createUploader, UPLOAD_STATE } from './uploader.js';

const $ = (id) => document.getElementById(id);
const MB = 1024 * 1024;
const MAX_LOGS = 200;

const PRESETS = {
  normal: { bandwidth: 10 * MB, failureRate: 0 },
  weak: { bandwidth: 1 * MB, failureRate: 0.05 },
  chaos: { bandwidth: 5 * MB, failureRate: 0.2 },
};

const STATE_LABEL = {
  idle: '空闲',
  preparing: '准备中',
  uploading: '上传中',
  pausing: '暂停中',
  paused: '已暂停',
  completing: '合并中',
  done: '已完成',
  canceled: '已取消',
  error: '出错',
};

const CHUNK_LABEL = {
  pending: '待上传',
  active: '上传中',
  done: '已完成',
  failed: '失败',
  paused: '已暂停',
};

const el = {
  backLink: $('backLink'),
  themeToggle: $('themeToggle'),
  stateBadge: $('stateBadge'),
  virtualSize: $('virtualSize'),
  btnUseVirtual: $('btnUseVirtual'),
  btnPickReal: $('btnPickReal'),
  realFileInput: $('realFileInput'),
  metaName: $('metaName'),
  metaSize: $('metaSize'),
  metaSource: $('metaSource'),
  metaKey: $('metaKey'),
  preset: $('preset'),
  chunkSize: $('chunkSize'),
  concurrency: $('concurrency'),
  bandwidth: $('bandwidth'),
  failureRate: $('failureRate'),
  progressBar: $('progressBar'),
  progressText: $('progressText'),
  speedText: $('speedText'),
  etaText: $('etaText'),
  chunkCount: $('chunkCount'),
  btnStart: $('btnStart'),
  btnPause: $('btnPause'),
  btnCancel: $('btnCancel'),
  btnRetry: $('btnRetry'),
  btnDownload: $('btnDownload'),
  btnClear: $('btnClear'),
  chunkMatrix: $('chunkMatrix'),
  matrixHint: $('matrixHint'),
  srvId: $('srvId'),
  srvKey: $('srvKey'),
  srvChunk: $('srvChunk'),
  srvProgress: $('srvProgress'),
  srvStatus: $('srvStatus'),
  srvSessions: $('srvSessions'),
  srvUsage: $('srvUsage'),
  btnCleanupOthers: $('btnCleanupOthers'),
  logAuto: $('logAuto'),
  logList: $('logList'),
};

const server = createMockServer();
const uploader = createUploader(server);

let currentSource = null;
let currentFileKey = '';
let incompleteSessions = [];
let lastLoggedSessionId = '';
let matrixCells = [];
let speedSample = { time: 0, bytes: 0, speed: 0 };
// 换源令牌：用于丢弃已完成但已过期的指纹计算回调，避免旧文件覆盖新文件元信息。
let sourceToken = 0;

const SWITCHABLE_STATES = ['idle', 'canceled', 'done', 'error'];

function fmtBytes(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  return `${value.toFixed(digits)} ${units[unit]}`;
}

function log(level, text) {
  const item = document.createElement('li');
  item.dataset.level = level;
  const time = document.createElement('span');
  time.className = 'log-time';
  time.textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  const body = document.createElement('span');
  body.className = 'log-text';
  body.textContent = text;
  item.append(time, body);
  el.logList.append(item);
  while (el.logList.children.length > MAX_LOGS) el.logList.firstElementChild.remove();
  if (el.logAuto.checked) el.logList.scrollTop = el.logList.scrollHeight;
}

function applyConfig() {
  const bandwidth = Number(el.bandwidth.value);
  server.configure({
    bandwidth: bandwidth > 0 ? bandwidth : Infinity,
    failureRate: Number(el.failureRate.value),
  });
  uploader.configure({
    chunkSize: Number(el.chunkSize.value),
    concurrency: Number(el.concurrency.value),
  });
}

function sampleSpeed(receivedBytes) {
  const now = performance.now();
  if (!speedSample.time) {
    speedSample = { time: now, bytes: receivedBytes, speed: 0 };
    return 0;
  }
  const seconds = (now - speedSample.time) / 1000;
  if (seconds < 0.4) return speedSample.speed;
  const delta = Math.max(0, receivedBytes - speedSample.bytes);
  speedSample = { time: now, bytes: receivedBytes, speed: delta / seconds };
  return speedSample.speed;
}

function renderProgress(snapshot) {
  const percent = snapshot.totalBytes ? (snapshot.receivedBytes / snapshot.totalBytes) * 100 : 0;
  el.progressBar.style.width = `${Math.min(100, percent).toFixed(2)}%`;
  el.progressText.textContent = `${percent.toFixed(1)}%`;
  const speed = snapshot.state === UPLOAD_STATE.uploading ? sampleSpeed(snapshot.receivedBytes) : 0;
  el.speedText.textContent = speed > 0 ? `${(speed / MB).toFixed(2)} MB/s` : '0 MB/s';
  const remaining = Math.max(0, snapshot.totalBytes - snapshot.receivedBytes);
  if (remaining === 0 && snapshot.totalBytes > 0) {
    el.etaText.textContent = '已完成';
  } else if (speed > 0) {
    el.etaText.textContent = `剩余约 ${Math.ceil(remaining / speed)}s`;
  } else {
    el.etaText.textContent = '—';
  }
  el.chunkCount.textContent = `${snapshot.doneChunks} / ${snapshot.totalChunks} 片`;
}

function renderState(snapshot) {
  el.stateBadge.dataset.state = snapshot.state;
  el.stateBadge.textContent = STATE_LABEL[snapshot.state] || snapshot.state;
  const busy = ['preparing', 'uploading', 'pausing', 'completing'].includes(snapshot.state);
  const canStart = !!currentSource && ['idle', 'canceled', 'done', 'error', 'paused'].includes(snapshot.state);
  el.btnStart.disabled = !canStart;
  el.btnStart.textContent = snapshot.state === 'paused' ? '继续上传' : '开始上传';
  el.btnPause.disabled = snapshot.state !== 'uploading';
  el.btnCancel.disabled = !(busy || snapshot.state === 'paused');
  el.btnRetry.disabled = busy || snapshot.state === 'paused' || snapshot.failures.length === 0;
  el.btnClear.disabled = busy;
  const canSwitchSource = SWITCHABLE_STATES.includes(snapshot.state);
  el.btnUseVirtual.disabled = !canSwitchSource;
  el.btnPickReal.disabled = !canSwitchSource;
  if (snapshot.state === 'preparing') {
    el.btnDownload.hidden = true;
    el.btnDownload.removeAttribute('href');
  }
  if (snapshot.state === UPLOAD_STATE.canceled) {
    resetMatrix(0);
    el.btnDownload.hidden = true;
    el.btnDownload.removeAttribute('href');
  }
  renderProgress(snapshot);
}

function renderFileMeta(source) {
  el.metaName.textContent = source.name;
  el.metaSize.textContent = fmtBytes(source.size);
  el.metaSource.textContent = source.source === 'virtual' ? `虚拟文件 seed=${source.seed}` : '真实文件';
  el.metaKey.textContent = '计算中…';
}

function resetMatrix(totalChunks) {
  matrixCells = [];
  el.chunkMatrix.replaceChildren();
  if (!totalChunks) {
    el.matrixHint.hidden = false;
    return;
  }
  const fragment = document.createDocumentFragment();
  for (let index = 0; index < totalChunks; index += 1) {
    const cell = document.createElement('div');
    cell.className = 'chunk';
    cell.dataset.status = 'pending';
    cell.setAttribute('role', 'listitem');
    cell.setAttribute('aria-label', `分片 ${index}，待上传`);
    cell.title = `分片 ${index}，待上传`;
    cell.addEventListener('click', () => {
      if (cell.dataset.status === 'failed') {
        uploader.retryFailed();
        return;
      }
      log('info', `分片 ${index}：${CHUNK_LABEL[cell.dataset.status] || cell.dataset.status}`);
    });
    fragment.append(cell);
    matrixCells.push(cell);
  }
  el.chunkMatrix.append(fragment);
  el.matrixHint.hidden = true;
}

function setChunkStatus(index, next) {
  const cell = matrixCells[index];
  if (!cell) return;
  cell.dataset.status = next;
  cell.title = `分片 ${index}，${CHUNK_LABEL[next] || next}`;
  cell.setAttribute('aria-label', cell.title);
}

async function useSource(source) {
  if (!SWITCHABLE_STATES.includes(uploader.getState())) {
    log('warn', '请先完成或取消当前上传，再更换文件');
    return false;
  }
  const token = ++sourceToken;
  try {
    await uploader.selectSource(source);
  } catch (error) {
    if (token === sourceToken) log('error', error.message);
    return false;
  }
  if (token !== sourceToken) return false;
  currentSource = source;
  currentFileKey = '';
  hideRecovery();
  speedSample = { time: 0, bytes: 0, speed: 0 };
  renderFileMeta(source);
  resetMatrix(0);
  el.btnDownload.hidden = true;
  el.btnDownload.removeAttribute('href');
  el.progressBar.style.width = '0%';
  el.progressText.textContent = '0%';
  el.speedText.textContent = '0 MB/s';
  el.etaText.textContent = '—';
  el.chunkCount.textContent = '0 / 0 片';
  renderState(uploader.getSnapshot());
  let key = '';
  try {
    key = await uploader.ensureFingerprint();
  } catch (error) {
    if (token !== sourceToken) return false;
    log('error', `指纹计算失败：${error.message}`);
    el.metaKey.textContent = '指纹计算失败';
    return false;
  }
  if (token !== sourceToken) return false;
  currentFileKey = key;
  // 指纹就绪后立即刷新面板：清理按钮的禁用态与未完成会话计数都依赖 currentFileKey。
  renderServer(uploader.getSnapshot());
  if (key.startsWith('fallback:')) {
    log('warn', '当前浏览器不支持 crypto.subtle，已降级为弱指纹');
    el.metaKey.textContent = 'fallback（弱指纹）';
  } else {
    el.metaKey.textContent = key.slice(0, 8);
  }
  log('info', `已选择 ${source.name}（${fmtBytes(source.size)}）`);
  return true;
}

async function startUpload() {
  if (!currentSource) return;
  applyConfig();
  speedSample = { time: 0, bytes: 0, speed: 0 };
  await refreshIncompleteSessions();
  const others = incompleteSessions.filter((item) => item.fileKey !== currentFileKey);
  if (others.length > 0) {
    log('warn', `还有 ${others.length} 个未完成会话，可在服务端面板清理`);
  }
  try {
    await uploader.start();
  } catch (error) {
    log('error', `启动失败：${error.message}`);
    renderState(uploader.getSnapshot());
  }
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem('toolbox.theme', theme);
  } catch (error) {
    /* 隐私模式下写入失败可以忽略 */
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#f3f5f8' : '#0f1115');
  el.themeToggle.textContent = theme === 'light' ? '🌙' : '☀️';
}

el.themeToggle.addEventListener('click', () => {
  applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
});
applyTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

el.btnUseVirtual.addEventListener('click', async () => {
  const size = Number(el.virtualSize.value);
  const seed = (Math.random() * 0x100000000) >>> 0;
  await useSource(fromVirtual(size, seed));
});

el.btnPickReal.addEventListener('click', () => {
  pendingRealRecovery = null;
  el.realFileInput.click();
});

el.realFileInput.addEventListener('change', async () => {
  const file = el.realFileInput.files && el.realFileInput.files[0];
  el.realFileInput.value = '';
  if (!file) return;
  const source = fromFile(file);
  if (pendingRealRecovery) {
    const expected = pendingRealRecovery;
    pendingRealRecovery = null;
    let key = '';
    try {
      key = await source.fingerprint();
    } catch (error) {
      log('error', `指纹计算失败，已放弃恢复：${error.message}`);
      return;
    }
    if (key !== expected.fileKey) {
      el.metaKey.textContent = '指纹不一致，已放弃恢复';
      log('error', '文件指纹不一致，不是同一个文件，已放弃恢复');
      return;
    }
    const ok = await useSource(source);
    if (!ok) return;
    el.chunkSize.value = String(expected.chunkSize);
    await startUpload();
    return;
  }
  await useSource(source);
});

el.realFileInput.addEventListener('cancel', () => {
  pendingRealRecovery = null;
});

el.preset.addEventListener('change', () => {
  const preset = PRESETS[el.preset.value] || PRESETS.normal;
  el.bandwidth.value = String(preset.bandwidth);
  el.failureRate.value = String(preset.failureRate);
  applyConfig();
});

el.btnStart.addEventListener('click', async () => {
  if (!currentSource) return;
  if (uploader.getState() === UPLOAD_STATE.paused) {
    try {
      await uploader.resume();
    } catch (error) {
      log('error', `继续失败：${error.message}`);
      renderState(uploader.getSnapshot());
    }
    return;
  }
  await startUpload();
});

el.btnPause.addEventListener('click', () => uploader.pause());
el.btnCancel.addEventListener('click', async () => {
  if (!window.confirm('将删除服务端已上传的分片，确定取消？')) return;
  await uploader.cancel();
  await refreshIncompleteSessions();
  refreshStorage();
});
el.btnRetry.addEventListener('click', () => uploader.retryFailed());

uploader.on('state', (snapshot) => {
  renderState(snapshot);
  renderServer(snapshot);
});
uploader.on('progress', (snapshot) => {
  renderState(snapshot);
  renderServer(snapshot);
});
uploader.on('log', ({ level, text }) => log(level, text));
uploader.on('chunk', ({ index, status }) => setChunkStatus(index, status));
uploader.on('session', (snapshot) => {
  resetMatrix(snapshot.totalChunks);
  if (snapshot.session) {
    snapshot.session.received.forEach((index) => setChunkStatus(index, 'done'));
  }
  renderServer(snapshot);
  refreshStorage();
  refreshIncompleteSessions();
  if (snapshot.session && snapshot.session.id !== lastLoggedSessionId) {
    lastLoggedSessionId = snapshot.session.id;
    log('info', `服务端会话 ${snapshot.session.id.slice(0, 8)}，chunkSize=${snapshot.session.chunkSize}`);
  }
});
uploader.on('done', ({ url, size, name }) => {
  el.btnDownload.href = url;
  el.btnDownload.download = name;
  el.btnDownload.hidden = false;
  log('success', `可下载 ${name}（${fmtBytes(size)}）`);
  refreshStorage();
  refreshIncompleteSessions();
});

let recoverySession = null;
let pendingRealRecovery = null;
let recoveryToken = 0;

function renderServer(snapshot) {
  const session = snapshot.session;
  el.srvId.textContent = session ? session.id.slice(0, 8) : '—';
  el.srvKey.textContent = session && session.fileKey ? session.fileKey.slice(0, 8) : '—';
  el.srvChunk.textContent = session ? `${session.chunkSize} B` : '—';
  el.srvProgress.textContent = session
    ? `${session.received.length} / ${session.totalChunks}（${fmtBytes(session.receivedBytes)}）`
    : '—';
  el.srvStatus.textContent = session ? session.status : '无会话';
  el.srvSessions.textContent = `${incompleteSessions.length} 个`;
  el.btnCleanupOthers.disabled = !incompleteSessions.some(
    (item) => item.fileKey !== currentFileKey,
  );
}

/** 重新扫描服务端未完成会话，更新面板并返回最新列表。 */
async function refreshIncompleteSessions() {
  try {
    incompleteSessions = await server.listIncompleteSessions();
  } catch (error) {
    log('warn', `读取未完成会话失败：${error.message}`);
    return incompleteSessions;
  }
  renderServer(uploader.getSnapshot());
  return incompleteSessions;
}

async function refreshStorage() {
  const cell = el.srvUsage;
  try {
    const info = await server.estimateStorage();
    if (!info.supported) {
      cell.textContent = '不可用';
      return;
    }
    cell.textContent = `${fmtBytes(info.usage)} / ${fmtBytes(info.quota)}`;
  } catch (error) {
    log('warn', `读取存储用量失败：${error.message}`);
  }
}

function hideRecovery() {
  recoverySession = null;
  recoveryToken += 1;
  $('recoveryBanner').hidden = true;
}

async function checkRecovery() {
  const token = ++recoveryToken;
  let sessions = [];
  try {
    sessions = await server.listIncompleteSessions();
  } catch (error) {
    if (token !== recoveryToken) return;
    log('error', `IndexedDB 不可用：${error.message}`);
    return;
  }
  if (token !== recoveryToken) return;
  incompleteSessions = sessions;
  renderServer(uploader.getSnapshot());
  const latest = sessions[0];
  if (!latest) {
    hideRecovery();
    return;
  }
  recoverySession = latest;
  $('recoveryBanner').hidden = false;
  $('recoveryText').textContent =
    `发现未完成上传：${latest.name}（${fmtBytes(latest.size)}），` +
    `已传 ${latest.received.length}/${latest.totalChunks} 片（${fmtBytes(latest.receivedBytes)}），` +
    `更新于 ${new Date(latest.updatedAt).toLocaleString('zh-CN', { hour12: false })}，` +
    `共 ${sessions.length} 个未完成会话`;
}

async function resumeRecovery() {
  const target = recoverySession;
  if (!target) return;
  if (target.source === 'virtual') {
    const ok = await useSource(fromVirtual(target.size, target.seed));
    if (!ok) return;
    el.chunkSize.value = String(target.chunkSize);
    await startUpload();
    return;
  }
  pendingRealRecovery = target;
  el.realFileInput.click();
}

$('btnRecoveryResume').addEventListener('click', resumeRecovery);

$('btnRecoveryDiscard').addEventListener('click', async () => {
  if (!recoverySession) return;
  try {
    await server.cancelSession(recoverySession.id);
    log('warn', '已删除未完成会话');
  } catch (error) {
    log('warn', `会话已不存在：${error.message}`);
  }
  hideRecovery();
  await checkRecovery();
  renderServer(uploader.getSnapshot());
  refreshStorage();
});

$('btnCleanupOthers').addEventListener('click', async () => {
  const targets = incompleteSessions.filter((item) => item.fileKey !== currentFileKey);
  if (targets.length === 0) return;
  const hasCurrent = Boolean(currentFileKey);
  const hint = hasCurrent
    ? `将删除 ${targets.length} 个其它未完成会话（保留当前文件），确定？`
    : `将删除全部 ${targets.length} 个未完成会话，确定？`;
  if (!window.confirm(hint)) return;
  const keepRecovery = Boolean(recoverySession) && !targets.some((item) => item.id === recoverySession.id);
  let removed = 0;
  for (const item of targets) {
    try {
      await server.cancelSession(item.id);
      removed += 1;
    } catch (error) {
      log('warn', `清理会话 ${item.id.slice(0, 8)} 失败：${error.message}`);
    }
  }
  if (!keepRecovery) hideRecovery();
  await refreshIncompleteSessions();
  refreshStorage();
  if (removed > 0) log('success', `已清理 ${removed} 个未完成会话`);
});

el.btnClear.addEventListener('click', async () => {
  if (!window.confirm('将删除本工具在 IndexedDB 中的全部上传数据，继续？')) return;
  const state = uploader.getState();
  if (['uploading', 'preparing', 'pausing', 'completing'].includes(state)) return;
  if (state === UPLOAD_STATE.paused) await uploader.cancel();
  try {
    await server.clearAll();
  } catch (error) {
    log('error', `清理失败：${error.message}`);
    return;
  }
  incompleteSessions = [];
  el.logList.replaceChildren();
  log('success', '已清理全部上传数据');
  hideRecovery();
  if (currentSource) {
    await useSource(currentSource);
  } else {
    resetMatrix(0);
  }
  renderState(uploader.getSnapshot());
  renderServer(uploader.getSnapshot());
  refreshStorage();
});

window.addEventListener('beforeunload', (event) => {
  const state = uploader.getState();
  if (state === 'uploading' || state === 'preparing' || state === 'completing') {
    event.preventDefault();
    event.returnValue = '';
  }
});

applyConfig();
renderState(uploader.getSnapshot());
renderServer(uploader.getSnapshot());
log('info', '就绪：先选择虚拟文件或真实文件');

if (new URLSearchParams(location.search).get('embed') === '1') el.backLink.hidden = true;

checkRecovery();
refreshStorage();
