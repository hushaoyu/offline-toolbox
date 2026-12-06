/* face-note 旧版 Vite PWA Service Worker 的替代品（壳缓存代理 SW）。
 *
 * 背景：旧构建的 workbox SW 注册在 /tools/face-note/ scope，用 precacheAndRoute
 * 把构建时的旧 index.html 缓存优先返回，导致壳的更新机制和亮色主题始终不生效。
 * 无法修改已压缩的应用入口去移除注册逻辑，因此保留同名 sw.js，改为代理壳的缓存：
 *   1. 删除旧 workbox precache 缓存
 *   2. 导航请求：网络优先（cache: 'reload' 绕过 HTTP 缓存，保证「更新」立即生效），
 *      离线回退壳缓存的工具入口
 *   3. 静态资源：壳缓存（cache-first），未命中回网络并回填（兼顾 codes.json 等运行时请求）
 *
 * 注意：SHELL_TOOL_CACHE 必须与壳 sw.js 中 FACE_NOTE_CACHE 保持一致——
 * 壳的「更新」按钮会把最新资源写进该缓存，本 SW 读取同一份缓存。
 */
const SHELL_TOOL_CACHE = 'toolbox-tool-face-note-v14';

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.indexOf('workbox-precache') === 0)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const pathnameUrl = url.origin + url.pathname;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'reload' })
        .then((response) => {
          const copy = response.clone();
          // 统一存到不带 query 的入口 URL，便于离线回退命中。
          caches.open(SHELL_TOOL_CACHE).then((cache) => cache.put(pathnameUrl, copy));
          return response;
        })
        .catch(() => caches.match(pathnameUrl, { cacheName: SHELL_TOOL_CACHE }))
    );
    return;
  }

  event.respondWith(
    caches.match(pathnameUrl, { cacheName: SHELL_TOOL_CACHE }).then((hit) => {
      if (hit) return hit;
      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(SHELL_TOOL_CACHE).then((cache) => cache.put(pathnameUrl, copy));
        }
        return response;
      });
    })
  );
});
