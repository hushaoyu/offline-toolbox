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
const VERSION = 'v2.2.3';
const SHELL_CACHE = 'toolbox-shell-' + VERSION;
const TOOL_PREFIX = 'toolbox-tool-';

const PRECACHE = [
  './',
  './index.html',
  './registry.json',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

/* 工具缓存名不带 VERSION：壳升级不会让已安装工具的缓存变成孤儿。
 * 工具内容更新由 registry.json 的 version 驱动，安装时先清空该桶再写入。
 */
function toolCacheName(id) {
  return TOOL_PREFIX + id;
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
            // 旧壳缓存
            (key.startsWith('toolbox-shell-') && key !== SHELL_CACHE) ||
            // 旧版「工具名-版本号」缓存桶，一次性回收
            /^toolbox-tool-.+-v[\d.]+$/.test(key)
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
      // 先清空该工具旧缓存：同名入口能拿到新内容，旧 hash 文件也不会残留。
      caches.delete(toolCacheName(data.id))
        .then(() => caches.open(toolCacheName(data.id)))
        .then((cache) => {
          const assets = data.assets || [];
          return Promise.all(assets.map((url) => fetch(url, { cache: 'reload' }).then((response) => {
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
            .filter((key) => (
              key === toolCacheName(data.id) || key.startsWith(TOOL_PREFIX + data.id + '-')
            ))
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
  // 工具缓存一工具一桶且不带版本号，壳升级不会产生孤儿缓存。
  // 工具入口同名（index.html），导航绕过 HTTP 缓存，保证「更新」立即生效。
  // 工具入口带版本 query 时，离线回退仍允许命中无 query 的已缓存入口。
  // registry.json 网络优先（在线时始终拿最新清单），失败或离线回退缓存。
  const isRegistry = url.pathname.endsWith('/registry.json');
  // 文档内容（.md）网络优先：内容更新立即生效，离线回退缓存。
  const isDoc = url.pathname.endsWith('.md');
  const matchRequest = () => {
    const options = isRegistry ? { cacheName } : undefined;
    return caches.match(request, options).then((hit) => {
      if (hit || !toolId || !url.search) return hit;
      return caches.match(url.origin + url.pathname, options);
    });
  };
  const fetchRequest = () => fetch(request, (toolId || isRegistry) ? { cache: 'reload' } : undefined);
  // 工具页离线/资源缺失时，不要回退成壳页面（会在 iframe 里套娃），给出明确提示。
  const offlineToolResponse = () => new Response(
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>工具加载失败</title>' +
    '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;' +
    'font-family:system-ui,-apple-system,"PingFang SC",sans-serif;background:#f3f5f8;color:#3a4350}' +
    '@media (prefers-color-scheme:dark){body{background:#0f1115;color:#d6dae2}}' +
    'p{margin:0 0 8px;font-size:15px}p+p{font-size:13px;opacity:.72;line-height:1.7}</style>' +
    '<div style="text-align:center;padding:24px"><p>该工具资源加载失败</p>' +
    '<p>可能尚未缓存或网络异常。请联网后回到首页安装 / 更新该工具，再重新打开。</p></div></html>',
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );

  if (request.mode === 'navigate') {
    event.respondWith(
      fetchRequest()
        .then((response) => {
          if (toolId && !response.ok) return offlineToolResponse();
          const copy = response.clone();
          caches.open(cacheName).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(() => matchRequest().then((hit) => hit || (toolId ? offlineToolResponse() : caches.match('./index.html'))))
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

  if (isDoc) {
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
