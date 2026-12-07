/* 小工具集 Service Worker
 * 壳：预缓存，导航网络优先、离线回退
 * 工具：按需缓存到 toolbox-tool-<id>，卸载时整体删除
 *
 * 版本规范（semver：v主.次.修）：
 *   - 修复 bug / 调整文案        → v1.0.1（patch +1）
 *   - 新增工具 / 新增功能        → v1.1.0（minor +1，patch 归零）
 *   - 缓存结构变更 / 不兼容升级  → v2.0.0（major +1）
 * 每次发布必须 bump VERSION，否则用户端不会提示更新。
 */
const VERSION = 'v1.4.1';
const SHELL_CACHE = 'toolbox-shell-' + VERSION;
const TOOL_PREFIX = 'toolbox-tool-';
const FACE_NOTE_ID = 'face-note';
const FACE_NOTE_CACHE = TOOL_PREFIX + FACE_NOTE_ID + '-v14';

const PRECACHE = [
  './',
  './index.html',
  './registry.json',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

function toolCacheName(id) {
  return id === FACE_NOTE_ID ? FACE_NOTE_CACHE : TOOL_PREFIX + id + '-' + VERSION;
}

/* 从请求路径中解析工具 id：/tools/<id>/... */
function toolIdFromUrl(url) {
  const match = new URL(url).pathname.match(/\/tools\/([^/]+)\//);
  return match ? match[1] : null;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => (
            (key.startsWith('toolbox-shell-') && key !== SHELL_CACHE) ||
            (/^toolbox-tool-face-note-v[\d.]+$/.test(key) && key !== FACE_NOTE_CACHE)
          ))
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  const reply = (payload) => {
    if (event.ports && event.ports[0]) event.ports[0].postMessage(payload);
  };

  if (data.type === 'GET_VERSION') {
    reply({ ok: true, version: VERSION });
    return;
  }

  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    reply({ ok: true });
    return;
  }

  if (data.type === 'CACHE_TOOL' && data.id) {
    event.waitUntil(
      caches.open(toolCacheName(data.id)).then((cache) => {
        const assets = data.assets || [];
        const options = data.id === FACE_NOTE_ID ? { cache: 'reload' } : undefined;
        return Promise.all(assets.map((url) => fetch(url, options).then((response) => {
          if (response.ok) return cache.put(url, response);
          return null;
        })));
      }).then(() => reply({ ok: true })).catch((error) => reply({ ok: false, error: String(error) }))
    );
    return;
  }

  if (data.type === 'CLEAR_TOOL' && data.id) {
    event.waitUntil(
      caches.keys()
        .then((keys) => Promise.all(
          keys
            .filter((key) => data.id === FACE_NOTE_ID
              ? /^toolbox-tool-face-note-v\d+$/.test(key)
              : key.startsWith(TOOL_PREFIX + data.id + '-'))
            .map((key) => caches.delete(key))
        ))
        .then(() => reply({ ok: true }))
    );
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const toolId = toolIdFromUrl(request.url);
  const cacheName = toolId ? toolCacheName(toolId) : SHELL_CACHE;
  const isFaceNote = toolId === FACE_NOTE_ID;
  // face-note 的同名入口已更新，不从旧 Cache Storage 或 HTTP 缓存读取。
  // 工具入口带版本 query 时，离线回退仍允许命中无 query 的已缓存入口。
  // registry.json 网络优先（在线时始终拿最新清单），失败或离线回退缓存。
  const isRegistry = url.pathname.endsWith('/registry.json');
  const matchRequest = () => {
    const options = (isFaceNote || isRegistry) ? { cacheName } : undefined;
    return caches.match(request, options).then((hit) => {
      if (hit || !toolId || !url.search) return hit;
      return caches.match(url.origin + url.pathname, options);
    });
  };
  const fetchRequest = () => fetch(request, (isFaceNote || isRegistry) ? { cache: 'reload' } : undefined);

  if (request.mode === 'navigate') {
    event.respondWith(
      fetchRequest()
        .then((response) => {
          const copy = response.clone();
          caches.open(cacheName).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(() => matchRequest().then((hit) => hit || caches.match('./index.html')))
    );
    return;
  }

  if (isRegistry) {
    event.respondWith(
      fetchRequest()
        .then((response) => {
          if (!response.ok) throw new Error('HTTP ' + response.status);
          const copy = response.clone();
          caches.open(cacheName).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(() => matchRequest())
    );
    return;
  }

  event.respondWith(
    matchRequest().then((hit) => hit || fetchRequest().then((response) => {
      if (!response.ok) return response;
      const copy = response.clone();
      caches.open(cacheName).then((cache) => cache.put(request, copy));
      return response;
    }))
  );
});
