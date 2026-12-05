/* face-note 旧版 Vite PWA Service Worker 的替代品（自杀式空 SW）。
 *
 * 背景：旧构建的 workbox SW 注册在 /tools/face-note/ scope，用 precacheAndRoute
 * 把构建时的旧 index.html 缓存优先返回，导致壳的更新机制和亮色主题始终不生效。
 * 无法修改已压缩的应用入口去移除注册逻辑，因此保留同名 sw.js 但清空逻辑：
 *   1. 不再拦截任何 fetch（请求全部回落到壳 SW）
 *   2. 安装即接管，激活时删除旧 workbox precache 缓存
 * 应用入口启动时仍会调用 new Workbox('./sw.js')，浏览器检测到字节变化即触发本次更新。
 */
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
