# HTTP 缓存机制：强缓存与协商缓存的完整解析

> **本文目标**：从 HTTP 缓存的核心原理出发，深入讲解强缓存与协商缓存的实现机制、缓存控制策略、实际应用场景，以及在前端性能优化中的最佳实践。  
> **面试定位**：前端面试高频考点，考察对网络协议和性能优化的理解深度。

---

## 一、从问题出发：为什么需要 HTTP 缓存？

### 1.1 无缓存的问题

```javascript
// 每次请求都从服务器获取资源
fetch('/api/data')
  .then(res => res.json())
  .then(data => render(data));

// 问题：
// - 重复请求相同资源，浪费带宽
// - 服务器负载增加
// - 用户等待时间长（网络延迟）
// - 页面加载慢，用户体验差
```

### 1.2 缓存的解决方案

```javascript
// 使用缓存后
// 第一次请求：从服务器获取，存入本地缓存
// 后续请求：直接使用本地缓存

// 效果：
// - 减少网络请求次数
// - 降低服务器负载
// - 加快页面加载速度
// - 减少带宽消耗
```

### 1.3 缓存的核心指标

```javascript
// 缓存命中率 = 命中缓存的请求数 / 总请求数
// 目标：> 90%

// 缓存效率 = 缓存节省的带宽 / 总带宽
// 目标：> 80%

// 首屏加载时间优化
// 无缓存：2-5s
// 有缓存：0.5-1s
```

---

## 二、缓存类型概览：强缓存 vs 协商缓存

### 2.1 核心区别

| 特性 | 强缓存 | 协商缓存 |
|------|--------|----------|
| **触发方式** | 客户端直接判断 | 需要向服务器验证 |
| **请求次数** | 0 次（直接使用本地缓存） | 1 次（验证请求） |
| **响应状态码** | 200 (from disk cache/memory cache) | 304 Not Modified |
| **判断依据** | Cache-Control / Expires | ETag / Last-Modified |
| **优先级** | 高于协商缓存 | 低于强缓存 |
| **适用场景** | 静态资源、不常变化的资源 | API 接口、变化频繁的资源 |

### 2.2 缓存类型选择策略

```javascript
// 选择缓存类型的决策树
function chooseCacheStrategy(resourceType) {
  if (resourceType === 'static') {
    // 静态资源：强缓存 + 版本号
    return 'Cache-Control: max-age=31536000, immutable';
  } else if (resourceType === 'api') {
    // API 接口：协商缓存
    return 'Cache-Control: no-cache';
  } else if (resourceType === 'user-specific') {
    // 用户特定数据：私有缓存
    return 'Cache-Control: max-age=3600, private';
  } else {
    // 默认：协商缓存
    return 'Cache-Control: no-cache';
  }
}
```

<svg viewBox="0 0 720 420" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="强缓存与协商缓存决策树" style="width:100%;max-width:720px;height:auto;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">
  <defs>
    <marker id="hcGray" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#666"/></marker>
  </defs>
  <rect x="285" y="16" width="150" height="32" rx="16" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="360" y="37" text-anchor="middle" font-size="13" font-weight="bold" fill="#34495e">浏览器请求资源</text>
  <line x1="360" y1="48" x2="360" y2="76" stroke="#666" stroke-width="1.5" marker-end="url(#hcGray)"/>
  <rect x="260" y="76" width="200" height="52" rx="10" fill="#f0f3f8" stroke="#7a8ba6"/>
  <text x="360" y="97" text-anchor="middle" font-size="13" fill="#3a4a63">本地缓存存在且未过期？</text>
  <text x="360" y="116" text-anchor="middle" font-size="11" fill="#5a7fb5">Cache-Control / Expires</text>
  <text x="147" y="165" font-size="12" fill="#555">是</text>
  <path d="M360 128 V146 H135 V176" fill="none" stroke="#666" stroke-width="1.5" marker-end="url(#hcGray)"/>
  <rect x="30" y="176" width="210" height="56" rx="8" fill="#e9f7ec" stroke="#4caf50" stroke-width="2"/>
  <text x="135" y="199" text-anchor="middle" font-size="13" font-weight="bold" fill="#2e7d32">使用本地缓存</text>
  <text x="135" y="219" text-anchor="middle" font-size="11" fill="#33691e">200 (disk / memory cache)</text>
  <text x="582" y="124" font-size="12" fill="#555">否</text>
  <path d="M460 102 H570 V140" fill="none" stroke="#666" stroke-width="1.5" marker-end="url(#hcGray)"/>
  <rect x="455" y="140" width="230" height="52" rx="8" fill="#eef2f7" stroke="#8a9bb0"/>
  <text x="570" y="161" text-anchor="middle" font-size="13" fill="#3a4a63">发起协商缓存请求</text>
  <text x="570" y="180" text-anchor="middle" font-size="11" fill="#5a7fb5">If-None-Match / If-Modified-Since</text>
  <line x1="570" y1="192" x2="570" y2="224" stroke="#666" stroke-width="1.5" marker-end="url(#hcGray)"/>
  <rect x="470" y="224" width="200" height="44" rx="10" fill="#f0f3f8" stroke="#7a8ba6"/>
  <text x="570" y="251" text-anchor="middle" font-size="13" fill="#3a4a63">资源未变化？</text>
  <text x="465" y="282" font-size="12" fill="#555">是</text>
  <path d="M570 268 V288 H340 V310" fill="none" stroke="#666" stroke-width="1.5" marker-end="url(#hcGray)"/>
  <rect x="240" y="310" width="200" height="56" rx="8" fill="#e9f7ec" stroke="#4caf50" stroke-width="2"/>
  <text x="340" y="333" text-anchor="middle" font-size="13" font-weight="bold" fill="#2e7d32">304 Not Modified</text>
  <text x="340" y="353" text-anchor="middle" font-size="11" fill="#33691e">无响应体，使用本地缓存</text>
  <text x="578" y="292" font-size="12" fill="#555">否</text>
  <line x1="570" y1="268" x2="570" y2="310" stroke="#666" stroke-width="1.5" marker-end="url(#hcGray)"/>
  <rect x="470" y="310" width="200" height="56" rx="8" fill="#fdecec" stroke="#d9534f" stroke-width="2"/>
  <text x="570" y="333" text-anchor="middle" font-size="13" font-weight="bold" fill="#c9302c">200 + 新资源</text>
  <text x="570" y="353" text-anchor="middle" font-size="11" fill="#a94442">新缓存策略，更新本地缓存</text>
  <text x="360" y="398" text-anchor="middle" font-size="12" fill="#555">判断顺序：先查强缓存，未命中再走协商缓存——强缓存优先级高于协商缓存</text>
</svg>

**看图要点**：这是浏览器请求资源时的完整决策链——强缓存命中（`Cache-Control: max-age` / `Expires` 未过期）时**零请求**直接使用本地缓存；未命中才发起协商请求，服务器对比 `ETag` / `Last-Modified` 后返回 304（沿用本地缓存）或 200 + 新资源（更新本地缓存与缓存策略）。面试口诀：**强缓存优先，协商缓存兜底**。

---

## 三、强缓存：Cache-Control 与 Expires

### 3.1 Cache-Control（HTTP/1.1）

#### 常用指令详解

```javascript
// Cache-Control 指令详解

// max-age: 缓存有效期（秒）
// 示例：max-age=3600 → 缓存 1 小时
Cache-Control: max-age=3600

// public: 可被中间缓存代理（如 CDN）缓存
// 适用于公共资源
Cache-Control: public, max-age=3600

// private: 仅客户端缓存，不可被中间代理缓存
// 适用于用户特定数据
Cache-Control: private, max-age=3600

// no-cache: 强制验证缓存（不使用强缓存，直接进入协商缓存）
// 注意：不是"不缓存"，而是"不使用缓存而不验证"
Cache-Control: no-cache

// no-store: 完全不缓存，每次都从服务器获取
// 适用于敏感数据
Cache-Control: no-store

// must-revalidate: 过期后必须向服务器验证
// 与 no-cache 类似，但更严格
Cache-Control: must-revalidate, max-age=3600

// proxy-revalidate: 仅要求中间代理验证，客户端可以使用过期缓存
Cache-Control: proxy-revalidate, max-age=3600

// immutable: 资源不可变（配合 max-age 使用）
// 浏览器不会在资源过期前发送验证请求
// 适用于带哈希版本号的静态资源
Cache-Control: max-age=31536000, public, immutable

// s-maxage: 覆盖 max-age，仅适用于共享缓存（CDN）
// 客户端使用 max-age，CDN 使用 s-maxage
Cache-Control: max-age=3600, s-maxage=86400
```

#### 指令组合示例

```javascript
// 组合 1：静态资源长缓存
Cache-Control: max-age=31536000, public, immutable

// 组合 2：需要验证的公共资源
Cache-Control: public, max-age=0, must-revalidate

// 组合 3：用户特定数据
Cache-Control: private, max-age=3600

// 组合 4：敏感数据（不缓存）
Cache-Control: no-store

// 组合 5：CDN 缓存
Cache-Control: max-age=3600, s-maxage=86400, public
```

### 3.2 Expires（HTTP/1.0）

```javascript
// Expires: 指定绝对过期时间
// 格式：HTTP 日期时间（GMT）
Expires: Wed, 24 Jun 2026 12:00:00 GMT

// 缺点：
// 1. 受客户端系统时间影响
//    如果客户端时间错误，缓存可能提前过期或永不失效
// 2. 精度问题：只能精确到秒

// 示例：
// 服务器时间：2026-06-24 10:00:00 GMT
// Expires: 2026-06-24 12:00:00 GMT
// 客户端时间：2026-06-24 08:00:00 GMT（错误）
// 结果：缓存被认为已过期，每次都请求服务器
```

### 3.3 Cache-Control vs Expires

```javascript
// Cache-Control 优先级高于 Expires
// HTTP/1.1 客户端优先使用 Cache-Control

// 如果同时设置：
Cache-Control: max-age=3600
Expires: Wed, 24 Jun 2026 12:00:00 GMT

// 客户端使用 max-age=3600（1 小时）
// 忽略 Expires

// 兼容性考虑：
// - 现代浏览器：使用 Cache-Control
// - 旧浏览器（HTTP/1.0）：使用 Expires
// - 建议同时设置以兼容旧浏览器
```

---

## 四、协商缓存：ETag 与 Last-Modified

### 4.1 Last-Modified / If-Modified-Since

#### 工作原理

```javascript
// 第一次请求：服务器返回最后修改时间
// 请求：
GET /static/style.css HTTP/1.1

// 响应：
HTTP/1.1 200 OK
Content-Type: text/css
Last-Modified: Wed, 24 Jun 2026 10:00:00 GMT
Content-Length: 1000

/* CSS 内容 */

// 第二次请求：客户端携带时间戳
// 请求：
GET /static/style.css HTTP/1.1
If-Modified-Since: Wed, 24 Jun 2026 10:00:00 GMT

// 服务器检查：
// 如果资源未修改 → 返回 304 Not Modified
// 如果资源已修改 → 返回 200 OK + 新资源

// 响应（未修改）：
HTTP/1.1 304 Not Modified
Last-Modified: Wed, 24 Jun 2026 10:00:00 GMT
// (无响应体，使用本地缓存)
```

#### 优缺点

```javascript
// Last-Modified 优点：
// 1. 实现简单，服务器只需记录文件修改时间
// 2. 兼容性好，所有浏览器都支持

// Last-Modified 缺点：
// 1. 精度为秒，无法检测秒内的修改
//    如果文件在 1 秒内被修改多次，服务器无法区分
// 2. 时间戳可能不准确
//    服务器时间错误、文件复制等会导致时间戳变化
// 3. 无法检测内容未变但时间戳变的情况
//    重新部署但内容相同，仍会返回新资源
```

### 4.2 ETag / If-None-Match

#### 工作原理

```javascript
// 第一次请求：服务器返回内容哈希
// 请求：
GET /static/style.css HTTP/1.1

// 响应：
HTTP/1.1 200 OK
Content-Type: text/css
ETag: "abc123def456"
Content-Length: 1000

/* CSS 内容 */

// 第二次请求：客户端携带 ETag
// 请求：
GET /static/style.css HTTP/1.1
If-None-Match: "abc123def456"

// 服务器检查：
// 如果 ETag 相同 → 返回 304 Not Modified
// 如果 ETag 不同 → 返回 200 OK + 新资源

// 响应（未修改）：
HTTP/1.1 304 Not Modified
ETag: "abc123def456"
// (无响应体，使用本地缓存)
```

#### ETag 类型

```javascript
// 强 ETag：精确匹配，内容必须完全相同
ETag: "abc123def456"

// 弱 ETag：前缀 W/，内容语义相同即可（如空白字符变化）
ETag: W/"abc123def456"

// 强 ETag 场景：
// - API 响应，内容必须精确匹配
// - 二进制文件，内容不能有任何变化

// 弱 ETag 场景：
// - HTML 页面，空白字符变化不影响渲染
// - CSS 文件，格式化变化不影响样式

// 服务器返回弱 ETag，客户端请求时也使用弱 ETag
// 服务器可以将强 ETag 匹配弱 ETag
```

#### ETag 生成算法

```javascript
// 常用 ETag 生成算法

// 算法 1：基于文件内容的 MD5/SHA 哈希
const etag = md5(fileContent);

// 算法 2：基于文件大小和修改时间
const etag = `${fileSize}-${lastModified}`;

// 算法 3：基于文件 inode 和修改时间（Nginx 默认）
const etag = `${inode}-${size}-${mtime}`;

// 算法选择原则：
// - 强一致性要求：使用内容哈希
// - 性能优先：使用文件大小 + 修改时间
// - 平衡方案：使用版本号或内容摘要
```

#### 优缺点

```javascript
// ETag 优点：
// 1. 精度高，基于内容哈希，能检测任何内容变化
// 2. 不受时间影响，避免时间戳问题
// 3. 支持语义匹配（弱 ETag）

// ETag 缺点：
// 1. 服务器计算开销
//    每次请求都需要计算内容哈希
// 2. 分布式环境问题
//    多台服务器生成的 ETag 可能不一致
// 3. 缓存代理问题
//    CDN 可能修改 ETag，导致验证失败
```

### 4.3 ETag 与 Last-Modified 的配合使用

```javascript
// 最佳实践：同时使用 ETag 和 Last-Modified

// 第一次请求响应：
HTTP/1.1 200 OK
ETag: "abc123def456"
Last-Modified: Wed, 24 Jun 2026 10:00:00 GMT

// 第二次请求：
GET /static/style.css HTTP/1.1
If-None-Match: "abc123def456"
If-Modified-Since: Wed, 24 Jun 2026 10:00:00 GMT

// 服务器检查逻辑：
// 1. 先检查 ETag（精度更高）
// 2. 如果 ETag 匹配，再检查 Last-Modified（作为补充）
// 3. 如果都匹配，返回 304

// 优点：
// - 提高缓存命中率
// - 兼容性更好
// - 容错性更强
```

---

## 五、缓存优先级与完整流程

### 5.1 缓存优先级顺序

```javascript
// 缓存优先级（从高到低）
// 1. Memory Cache（内存缓存）
//    - 最快，存储在内存中
//    - 页面关闭后失效
//    - 适用于常用资源

// 2. Service Worker Cache（Service Worker 缓存）
//    - 可编程缓存
//    - 可拦截请求，自定义缓存策略
//    - 需要注册 Service Worker

// 3. HTTP Cache（HTTP 协议缓存）
//    - 基于 Cache-Control / ETag 等
//    - 存储在磁盘中
//    - 页面关闭后仍有效

// 4. Push Cache（推送缓存）
//    - HTTP/2 服务器推送的资源
//    - 会话级缓存，页面关闭后失效
```

### 5.2 完整缓存流程

```javascript
// 完整缓存流程伪代码
function fetchResource(url) {
  // 1. 检查 Memory Cache
  const memoryCache = checkMemoryCache(url);
  if (memoryCache) {
    return memoryCache;
  }
  
  // 2. 检查 Service Worker Cache
  const swCache = checkServiceWorkerCache(url);
  if (swCache) {
    return swCache;
  }
  
  // 3. 检查 HTTP Cache（强缓存）
  const httpCache = checkHttpCache(url);
  const cacheControl = httpCache?.headers['cache-control'];
  const expires = httpCache?.headers['expires'];
  
  if (httpCache && !isExpired(cacheControl, expires)) {
    return httpCache; // 强缓存命中
  }
  
  // 4. 发送请求（携带协商缓存头）
  const requestHeaders = {};
  if (httpCache) {
    const etag = httpCache.headers['etag'];
    const lastModified = httpCache.headers['last-modified'];
    if (etag) requestHeaders['If-None-Match'] = etag;
    if (lastModified) requestHeaders['If-Modified-Since'] = lastModified;
  }
  
  const response = sendRequest(url, { headers: requestHeaders });
  
  // 5. 处理响应
  if (response.status === 304) {
    // 协商缓存命中，更新缓存时间
    updateCacheExpiry(url, response);
    return httpCache;
  } else if (response.status === 200) {
    // 新资源，更新缓存
    updateCache(url, response);
    return response;
  }
}
```

### 5.3 流程图

```
请求资源
    │
    ├── 检查 Memory Cache
    │     ├── [命中] → 返回缓存
    │     └── [未命中] → 继续
    │
    ├── 检查 Service Worker Cache
    │     ├── [命中] → 返回缓存
    │     └── [未命中] → 继续
    │
    ├── 检查 HTTP Cache（强缓存）
    │     ├── [命中] → 返回缓存（200 from cache）
    │     └── [未命中] → 继续
    │
    ├── 发送请求（携带协商缓存头）
    │     ├── If-None-Match: ETag
    │     └── If-Modified-Since: 时间戳
    │
    ├── 服务器检查
    │     ├── [未修改] → 返回 304，使用本地缓存
    │     └── [已修改] → 返回 200，更新缓存
    │
    └── 返回资源
```

---

## 六、浏览器缓存行为：刷新机制

### 6.1 不同刷新方式的缓存行为

| 操作 | 强缓存 | 协商缓存 | 说明 |
|------|--------|----------|------|
| **正常访问** | ✅ 使用 | ✅ 使用 | 按缓存规则处理 |
| **F5 刷新** | ❌ 跳过 | ✅ 使用 | 跳过强缓存，检查协商缓存 |
| **Ctrl+F5 强制刷新** | ❌ 跳过 | ❌ 跳过 | 跳过所有缓存，重新请求 |
| **地址栏回车** | ✅ 使用 | ✅ 使用 | 按缓存规则处理 |
| **点击链接** | ✅ 使用 | ✅ 使用 | 按缓存规则处理 |

### 6.2 刷新时的请求头变化

```javascript
// 正常访问：
GET /static/style.css HTTP/1.1

// F5 刷新：添加 Cache-Control: max-age=0
GET /static/style.css HTTP/1.1
Cache-Control: max-age=0
If-Modified-Since: Wed, 24 Jun 2026 10:00:00 GMT
If-None-Match: "abc123def456"

// Ctrl+F5 强制刷新：添加 Cache-Control: no-cache 和 Pragma: no-cache
GET /static/style.css HTTP/1.1
Cache-Control: no-cache
Pragma: no-cache
// 不携带协商缓存头，强制重新请求
```

### 6.3 编程式控制缓存

```javascript
// 使用 fetch API 控制缓存
fetch('/api/data', {
  cache: 'default'    // 按浏览器默认策略
  cache: 'no-store'   // 完全不缓存
  cache: 'reload'     // 强制重新请求（类似 Ctrl+F5）
  cache: 'no-cache'   // 验证缓存（类似 F5）
  cache: 'force-cache' // 强制使用缓存，即使过期
});

// 使用 XMLHttpRequest 控制缓存
const xhr = new XMLHttpRequest();
xhr.open('GET', '/api/data');
xhr.setRequestHeader('Cache-Control', 'no-cache');
xhr.send();
```

---

## 七、缓存策略实践：不同资源的缓存配置

### 7.1 静态资源（CSS、JS、图片、字体）

```javascript
// 策略：长期缓存 + 版本号
// 文件名包含内容哈希，更新时哈希变化
// 缓存时间设为一年（31536000 秒）

// 服务器配置：
// Cache-Control: max-age=31536000, public, immutable

// 文件名示例：
// app.abc123.js
// style.def456.css
// logo.ghi789.png

// 更新流程：
// 1. 代码修改 → 构建生成新哈希
// 2. HTML 引用新文件名
// 3. 浏览器请求新资源（旧资源仍在缓存中，不影响）

// 优点：
// - 首次加载后，后续访问无需请求服务器
// - 更新时通过文件名变化触发新请求
// - 最大化缓存命中率
```

### 7.2 API 接口

```javascript
// 策略：协商缓存
// 需要验证数据是否最新，但避免每次都返回完整数据

// 服务器配置：
// Cache-Control: no-cache
// ETag: "abc123def456"
// Last-Modified: Wed, 24 Jun 2026 10:00:00 GMT

// 示例：
// GET /api/users
// 如果数据未变 → 返回 304（约 50-100 bytes）
// 如果数据已变 → 返回 200（完整数据）

// 优点：
// - 减少不必要的数据传输
// - 保证数据新鲜度
// - 降低服务器负载
```

### 7.3 用户特定数据（个人信息、购物车）

```javascript
// 策略：私有缓存 + 较短有效期
// 只在客户端缓存，不可被 CDN 缓存
// 有效期较短，避免数据过期

// 服务器配置：
// Cache-Control: max-age=3600, private

// 示例：
// GET /api/user/profile
// 缓存 1 小时，仅当前用户可见

// 优点：
// - 减少重复请求
// - 保护用户隐私（不被中间代理缓存）
// - 数据相对新鲜
```

### 7.4 HTML 页面

```javascript
// 策略：协商缓存或短有效期缓存
// HTML 是入口文件，需要最新版本
// 但也可以使用协商缓存减少请求体积

// 方案 1：协商缓存（推荐）
// Cache-Control: no-cache
// ETag: "abc123"

// 方案 2：短有效期 + 协商缓存
// Cache-Control: max-age=60, must-revalidate

// 方案 3：不缓存（不推荐，影响性能）
// Cache-Control: no-store

// 优点：
// - 保证入口文件最新
// - 减少不必要的数据传输
```

### 7.5 变化频繁的资源（实时数据）

```javascript
// 策略：不缓存或极短有效期
// 数据变化频繁，缓存没有意义

// 服务器配置：
// Cache-Control: no-cache（推荐，仍可验证）
// 或
// Cache-Control: no-store（完全不缓存）

// 示例：
// GET /api/real-time-data
// Cache-Control: no-cache

// 优点：
// - 保证数据实时性
// - 避免返回过期数据
```

---

## 八、缓存优化：版本管理与失效策略

### 8.1 版本管理策略

```javascript
// 策略 1：文件名哈希（推荐）
// 构建工具自动生成内容哈希
// app.js → app.abc123.js
// 适用于 Webpack/Vite/Rollup

// 策略 2：查询参数版本号
// app.js?v=1.0.0
// 缺点：部分缓存代理可能忽略查询参数

// 策略 3：目录版本号
// /v1/app.js → /v2/app.js
// 适用于 API 版本控制

// 策略 4：CDN 缓存刷新
// 通过 CDN API 主动刷新缓存
// 适用于紧急更新

// 推荐组合：
// - 静态资源：文件名哈希 + 长缓存
// - API：协商缓存
// - HTML：协商缓存
```

### 8.2 缓存失效策略

```javascript
// 失效策略 1：文件名变化（最常用）
// app.abc123.js → app.def456.js
// 自动失效，无需手动操作

// 失效策略 2：缓存时间过期
// max-age=3600 → 1 小时后自动失效
// 适用于短期缓存

// 失效策略 3：主动刷新（CDN）
// 通过 CDN 管理界面或 API 刷新缓存
// 适用于紧急修复

// 失效策略 4：查询参数变化
// app.js?v=1.0.0 → app.js?v=1.0.1
// 适用于需要手动控制版本的场景

// 失效策略 5：Cache-Control: must-revalidate
// 过期后必须向服务器验证，不能使用过期缓存
// 适用于需要保证新鲜度的场景
```

### 8.3 缓存优化实践

```javascript
// ✅ 推荐：使用构建工具生成哈希文件名
// webpack.config.js
module.exports = {
  output: {
    filename: '[name].[contenthash].js',
    chunkFilename: '[name].[contenthash].chunk.js'
  }
};

// ✅ 推荐：配置 CDN 缓存
// Nginx 配置
location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg)$ {
  expires 1y;
  add_header Cache-Control "public, immutable";
}

// ✅ 推荐：API 使用协商缓存
// Express 中间件
app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-cache');
  }
  next();
});

// ✅ 推荐：HTML 使用协商缓存
// ETag 生成
const crypto = require('crypto');
app.get('/', (req, res) => {
  const html = generateHtml();
  const etag = crypto.createHash('md5').update(html).digest('hex');
  res.setHeader('ETag', `"${etag}"`);
  res.setHeader('Cache-Control', 'no-cache');
  res.send(html);
});
```

---

## 九、面试视角：常见追问与回答层次

### 9.1 关键词速查

| 关键词 | 说明 | 面试指向 |
|--------|------|---------|
| **强缓存** | 客户端直接使用本地缓存 | 核心概念 |
| **协商缓存** | 向服务器验证缓存有效性 | 核心概念 |
| **Cache-Control** | 缓存控制指令 | 深入理解 |
| **ETag** | 实体标签，基于内容哈希 | 深入理解 |
| **Last-Modified** | 最后修改时间 | 基础概念 |
| **304** | Not Modified，协商缓存命中 | 核心概念 |
| **immutable** | 资源不可变 | 进阶概念 |
| **Memory Cache** | 内存缓存 | 进阶概念 |

### 9.2 分层次回答范例

#### Q：HTTP 缓存机制是怎样的？

**合格回答（P5）**：
> HTTP 缓存分为强缓存和协商缓存。强缓存通过 Cache-Control 或 Expires 控制，客户端直接使用本地缓存。协商缓存通过 ETag 或 Last-Modified 实现，客户端向服务器验证缓存有效性。

**良好回答（P6）**：
> HTTP 缓存机制包括强缓存和协商缓存。强缓存优先，通过 `Cache-Control` 的 `max-age` 指令设置缓存有效期，客户端在有效期内直接使用本地缓存，无需请求服务器。协商缓存通过 `ETag`（内容哈希）和 `Last-Modified`（修改时间）实现，客户端发送请求时携带这些信息，服务器验证后如果资源未修改返回 304，客户端使用本地缓存；如果已修改返回 200，客户端更新缓存。完整流程是：先检查强缓存，如果命中直接返回；如果未命中，发送请求携带协商缓存头；服务器验证后返回 304 或 200。

**优秀回答（P6+/P7）**：
> HTTP 缓存分为强缓存和协商缓存，强缓存优先级更高。强缓存通过 `Cache-Control` 头部控制，常用指令包括 `max-age`（缓存有效期）、`public`（允许中间代理缓存）、`private`（仅客户端缓存）、`no-cache`（强制验证）、`no-store`（不缓存）、`immutable`（资源不可变）。`Expires` 是 HTTP/1.0 的方案，指定绝对过期时间，优先级低于 `Cache-Control`。协商缓存通过 `ETag` 和 `Last-Modified` 实现，`ETag` 基于内容哈希（精度高），`Last-Modified` 基于修改时间（精度为秒）。客户端首次请求时，服务器返回这些头部；后续请求时，客户端携带 `If-None-Match` 和 `If-Modified-Since`，服务器验证后返回 304（未修改）或 200（已修改）。浏览器缓存优先级从高到低依次是 Memory Cache、Service Worker Cache、HTTP Cache、Push Cache。实际应用中，静态资源使用 `max-age=31536000, immutable` + 文件名哈希，API 使用 `no-cache` + ETag，HTML 使用协商缓存。

#### Q：Cache-Control 中的 no-cache 和 no-store 有什么区别？

**优秀回答**：
> `no-cache` 和 `no-store` 的核心区别在于是否使用缓存。`no-cache` 的含义是"不使用缓存而不验证"，即每次请求都需要向服务器验证缓存有效性，服务器返回 304 后才能使用本地缓存，返回 200 则更新缓存。`no-store` 的含义是"完全不缓存"，即每次请求都从服务器获取新资源，不存储任何缓存。简单来说：`no-cache` 是"验证后可以用缓存"，`no-store` 是"完全不用缓存"。`no-cache` 适用于需要保证数据新鲜度但又希望减少数据传输的场景（如 API 接口），`no-store` 适用于敏感数据（如登录信息、支付数据）。

#### Q：为什么静态资源适合使用长缓存 + 文件名哈希？

**优秀回答**：
> 静态资源适合长缓存 + 文件名哈希的原因有以下几点：1）**静态资源变化不频繁**，通常只在版本更新时变化；2）**长缓存可以减少请求次数**，提升页面加载速度；3）**文件名哈希保证了版本更新时能获取新资源**，当内容变化时，哈希值变化，浏览器会请求新文件；4）**immutable 指令进一步优化**，浏览器不会在缓存过期前发送验证请求，减少不必要的网络开销。具体实践是：构建工具（如 Webpack、Vite）在打包时自动为文件添加内容哈希（如 `app.abc123.js`），服务器配置 `Cache-Control: max-age=31536000, public, immutable`，当代码更新时，HTML 引用新的哈希文件名，浏览器自动请求新资源，旧资源仍在缓存中不影响访问。

---

## 十、最佳实践：Do's and Don'ts

### 10.1 缓存使用原则

```
✅ DOs                                      ❌ DON'Ts
────────────────────────────────────────────────────────────
✅ 静态资源使用长缓存 + 文件名哈希              ❌ 静态资源不设置缓存或缓存时间过短
✅ API 使用协商缓存（no-cache + ETag）         ❌ API 使用长缓存导致数据过期
✅ HTML 使用协商缓存                          ❌ HTML 使用长缓存导致入口文件过期
✅ 用户特定数据使用 private 缓存               ❌ 用户数据使用 public 缓存（泄露隐私）
✅ 使用 immutable 指令优化静态资源             ❌ 忽略 immutable 导致不必要的验证请求
✅ 同时设置 ETag 和 Last-Modified             ❌ 只使用 Last-Modified（精度不足）
✅ 合理使用 CDN 缓存                          ❌ CDN 缓存时间过长导致更新延迟
✅ 主动刷新 CDN 缓存（紧急修复）                ❌ 依赖 CDN 自然过期（更新不及时）
```

### 10.2 工程实践

```javascript
// ✅ 推荐：构建工具配置哈希文件名
// vite.config.js
export default {
  build: {
    rollupOptions: {
      output: {
        assetFileNames: '[name].[hash][extname]',
        chunkFileNames: '[name].[hash].js',
        entryFileNames: '[name].[hash].js'
      }
    }
  }
};

// ✅ 推荐：服务器缓存配置
// Nginx
server {
  # 静态资源：长缓存
  location ~* \.(js|css|png|jpg|webp|svg|woff2)$ {
    expires 1y;
    add_header Cache-Control "public, immutable";
  }
  
  # API：协商缓存
  location /api/ {
    add_header Cache-Control "no-cache";
    proxy_pass http://backend;
  }
  
  # HTML：协商缓存
  location / {
    add_header Cache-Control "no-cache";
    try_files $uri $uri/ /index.html;
  }
}

// ✅ 推荐：API ETag 生成
// Express
const generateEtag = (data) => {
  return `"${crypto.createHash('md5').update(JSON.stringify(data)).digest('hex')}"`;
};

app.get('/api/data', (req, res) => {
  const data = getData();
  const etag = generateEtag(data);
  
  if (req.headers['if-none-match'] === etag) {
    return res.status(304).send();
  }
  
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'no-cache');
  res.json(data);
});
```

---

## 十一、总结与知识图谱

### 11.1 缓存机制架构图

```
HTTP 缓存体系
    │
    ├── 强缓存（本地判断）
    │     ├── Cache-Control（HTTP/1.1）
    │     │     ├── max-age（缓存有效期）
    │     │     ├── public/private（缓存范围）
    │     │     ├── no-cache（强制验证）
    │     │     ├── no-store（不缓存）
    │     │     └── immutable（资源不可变）
    │     │
    │     └── Expires（HTTP/1.0）
    │           └── 绝对过期时间
    │
    ├── 协商缓存（服务器验证）
    │     ├── ETag（内容哈希）
    │     │     ├── 强 ETag（精确匹配）
    │     │     └── 弱 ETag（语义匹配）
    │     │
    │     └── Last-Modified（修改时间）
    │           └── If-Modified-Since
    │
    └── 缓存策略
          ├── 静态资源：max-age=31536000, immutable + 文件名哈希
          ├── API：no-cache + ETag
          ├── HTML：no-cache + ETag
          └── 用户数据：private + 短有效期
```

### 11.2 核心流程

```
缓存决策流程：

1. 请求资源
   ↓
2. 检查强缓存（Cache-Control / Expires）
   ├── [命中] → 返回本地缓存（200 from cache）
   └── [未命中] → 继续
   ↓
3. 发送请求，携带协商缓存头
   ├── If-None-Match: ETag
   └── If-Modified-Since: 时间戳
   ↓
4. 服务器验证
   ├── [未修改] → 返回 304，使用本地缓存
   └── [已修改] → 返回 200，更新缓存
   ↓
5. 返回资源
```

---

> **更新日志**
> - 2026-07-01: 从基础版升级为深度解析版本，增加强缓存/协商缓存详解、缓存流程、刷新机制、策略实践和面试问答
