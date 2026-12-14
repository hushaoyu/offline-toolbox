# 跨域问题与 CORS 解决方案深度解析

> **本文目标**：深入理解浏览器同源策略、CORS 机制、预检请求流程，以及各种跨域方案的原理和适用场景。  
> **面试定位**：前端面试高频考点，考察对浏览器安全机制和跨域方案的理解深度。

---

## 一、从问题出发：为什么会有跨域问题？

### 1.1 场景还原

```javascript
// 假设场景：
// 前端页面：http://localhost:3000
// API 接口：http://localhost:8080

// 前端代码
fetch('http://localhost:8080/api/users')
  .then(res => res.json())
  .then(data => console.log(data));

// 浏览器报错：
// Access to fetch at 'http://localhost:8080/api/users' 
// from origin 'http://localhost:3000' has been blocked by CORS policy:
// No 'Access-Control-Allow-Origin' header is present on the requested resource.
```

### 1.2 安全风险分析

```javascript
// 如果没有同源策略，会发生什么？

// 场景 1：CSRF 攻击
// 用户登录银行网站（已认证）
// 恶意网站发送请求到银行 API
// 浏览器自动携带 Cookie，请求被执行

// 场景 2：数据窃取
// 恶意网站通过 iframe 嵌入银行页面
// 通过 JavaScript 读取敏感数据

// 场景 3：DOM 篡改
// 恶意网站修改其他网站的 DOM
```

### 1.3 同源策略的必要性

```
同源策略的防护目标：
    ├── 防止 CSRF 攻击（跨站请求伪造）
    ├── 防止数据泄露（读取其他域的敏感数据）
    ├── 防止 DOM 操作（修改其他域的页面）
    └── 保护用户隐私和安全
```

---

## 二、同源策略：浏览器的安全防线

### 2.1 同源定义

```javascript
// 同源的三个条件（必须全部满足）：
// 1. 协议相同（http/https）
// 2. 域名相同
// 3. 端口相同

// 示例：
const origin = 'http://example.com:8080';

// 同源：
// http://example.com:8080 ✅
// http://example.com       ✅（默认端口 80）

// 不同源：
// https://example.com:8080 ❌（协议不同）
// http://api.example.com:8080 ❌（域名不同）
// http://example.com:3000 ❌（端口不同）
```

### 2.2 同源策略的限制范围

```javascript
// 同源策略限制的操作：
// 1. XMLHttpRequest 和 fetch 请求
// 2. WebSocket 连接
// 3. 读取其他域的 Cookie、LocalStorage、SessionStorage
// 4. 操作其他域的 DOM（iframe 跨域）
// 5. 读取其他域的 Canvas 像素数据

// 不受限制的操作：
// 1. <script>、<link>、<img>、<video> 等标签的资源加载
// 2. <a> 标签的跳转
// 3. <form> 表单提交（GET/POST）
```

### 2.3 跨域场景分类

```javascript
// 跨域场景：
// 1. 简单跨域：GET/HEAD/POST 请求，Content-Type 为简单类型
// 2. 复杂跨域：PUT/DELETE/PATCH 等方法，或自定义头部
// 3. 凭证跨域：需要携带 Cookie、HTTP 认证信息
```

---

## 三、CORS 核心机制详解

### 3.1 CORS 的工作原理

```javascript
// CORS（Cross-Origin Resource Sharing）
// 浏览器与服务器协作，允许跨域请求

// 工作流程：
// 1. 浏览器发送请求
// 2. 服务器检查 Origin 头部
// 3. 服务器返回 CORS 响应头
// 4. 浏览器验证响应头，决定是否允许访问
```

### 3.2 CORS 响应头详解

```javascript
// 核心响应头：

// 1. Access-Control-Allow-Origin
// 指定允许的源，可以是具体域名或 *
res.setHeader('Access-Control-Allow-Origin', 'http://localhost:3000');
// 或
res.setHeader('Access-Control-Allow-Origin', '*');

// 2. Access-Control-Allow-Methods
// 指定允许的 HTTP 方法
res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');

// 3. Access-Control-Allow-Headers
// 指定允许的请求头
res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Custom-Header');

// 4. Access-Control-Allow-Credentials
// 是否允许携带凭证（Cookie）
res.setHeader('Access-Control-Allow-Credentials', 'true');

// 5. Access-Control-Max-Age
// 预检请求的缓存时间（秒）
res.setHeader('Access-Control-Max-Age', '86400');

// 6. Access-Control-Expose-Headers
// 指定客户端可以访问的响应头
res.setHeader('Access-Control-Expose-Headers', 'X-Total-Count, X-Request-Id');
```

### 3.3 简单请求与复杂请求

```javascript
// 简单请求条件（全部满足）：
// 1. 方法是 GET、HEAD 或 POST
// 2. Content-Type 是以下之一：
//    - application/x-www-form-urlencoded
//    - multipart/form-data
//    - text/plain
// 3. 没有自定义头部

// 示例：简单请求
fetch('http://api.example.com/data', {
  method: 'GET',
  headers: {
    'Accept': 'application/json'
  }
});

// 示例：复杂请求（触发预检）
fetch('http://api.example.com/data', {
  method: 'PUT',  // 非简单方法
  headers: {
    'Content-Type': 'application/json',  // 非简单类型
    'X-Custom-Header': 'value'  // 自定义头部
  }
});
```

---

## 四、预检请求：OPTIONS 的作用

### 4.1 预检请求流程

```javascript
// 预检请求（Preflight Request）流程：

// 步骤 1：浏览器发送 OPTIONS 请求
// 请求头：
// OPTIONS /api/data HTTP/1.1
// Host: api.example.com
// Origin: http://localhost:3000
// Access-Control-Request-Method: PUT
// Access-Control-Request-Headers: Content-Type, X-Custom-Header

// 步骤 2：服务器响应预检请求
// 响应头：
// HTTP/1.1 200 OK
// Access-Control-Allow-Origin: http://localhost:3000
// Access-Control-Allow-Methods: GET, POST, PUT, DELETE
// Access-Control-Allow-Headers: Content-Type, X-Custom-Header
// Access-Control-Max-Age: 86400

// 步骤 3：浏览器验证响应
// 如果验证通过，发送实际请求

// 步骤 4：发送实际请求
// PUT /api/data HTTP/1.1
// Host: api.example.com
// Origin: http://localhost:3000
// Content-Type: application/json
// {"name": "Alice"}

// 步骤 5：服务器响应实际请求
// HTTP/1.1 200 OK
// Access-Control-Allow-Origin: http://localhost:3000
// {"success": true}
```

<svg viewBox="0 0 720 480" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="CORS 请求决策与预检流程图" style="width:100%;max-width:720px;height:auto;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">
  <defs>
    <marker id="coGray" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#666"/></marker>
  </defs>
  <rect x="270" y="20" width="180" height="36" rx="8" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="360" y="43" text-anchor="middle" font-size="13" font-weight="bold" fill="#34495e">浏览器发起跨域请求</text>
  <path d="M360 56 V78 H175 V100" fill="none" stroke="#666" stroke-width="1.5" marker-end="url(#coGray)"/>
  <path d="M360 56 V78 H525 V196" fill="none" stroke="#666" stroke-width="1.5" marker-end="url(#coGray)"/>
  <text x="267" y="70" text-anchor="middle" font-size="12" fill="#555">是</text>
  <text x="445" y="70" text-anchor="middle" font-size="12" fill="#555">否</text>
  <rect x="90" y="100" width="170" height="48" rx="10" fill="#f0f3f8" stroke="#7a8ba6"/>
  <text x="175" y="129" text-anchor="middle" font-size="13" fill="#3a4a63">满足简单请求三条件？</text>
  <line x1="175" y1="148" x2="175" y2="196" stroke="#666" stroke-width="1.5" marker-end="url(#coGray)"/>
  <text x="187" y="176" font-size="12" fill="#555">是</text>
  <rect x="90" y="196" width="170" height="52" rx="8" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="175" y="219" text-anchor="middle" font-size="13" font-weight="bold" fill="#34495e">直接发送实际请求</text>
  <text x="175" y="238" text-anchor="middle" font-size="11" fill="#5a7fb5">自动携带 Origin 头</text>
  <line x1="175" y1="248" x2="175" y2="292" stroke="#666" stroke-width="1.5" marker-end="url(#coGray)"/>
  <rect x="440" y="196" width="170" height="52" rx="8" fill="#fff4e5" stroke="#f0ad4e"/>
  <text x="525" y="219" text-anchor="middle" font-size="13" font-weight="bold" fill="#c77c11">发送 OPTIONS 预检</text>
  <text x="525" y="238" text-anchor="middle" font-size="11" fill="#8a6d3b">询问允许的方法/头/来源</text>
  <line x1="525" y1="248" x2="525" y2="292" stroke="#666" stroke-width="1.5" marker-end="url(#coGray)"/>
  <rect x="440" y="292" width="170" height="56" rx="10" fill="#f0f3f8" stroke="#7a8ba6"/>
  <text x="525" y="315" text-anchor="middle" font-size="13" fill="#3a4a63">预检通过？</text>
  <text x="525" y="336" text-anchor="middle" font-size="11" fill="#5a7fb5">校验允许的方法与头部</text>
  <rect x="303" y="302" width="104" height="36" rx="8" fill="#eef2f7" stroke="#8a9bb0"/>
  <text x="355" y="324" text-anchor="middle" font-size="12" fill="#3a4a63">发送实际请求</text>
  <path d="M440 320 H407" fill="none" stroke="#666" stroke-width="1.5" marker-end="url(#coGray)"/>
  <path d="M303 320 H270" fill="none" stroke="#666" stroke-width="1.5" marker-end="url(#coGray)"/>
  <text x="421" y="310" text-anchor="middle" font-size="12" fill="#555">是</text>
  <rect x="80" y="292" width="190" height="56" rx="10" fill="#f0f3f8" stroke="#7a8ba6"/>
  <text x="175" y="315" text-anchor="middle" font-size="13" fill="#3a4a63">响应头匹配校验？</text>
  <text x="175" y="336" text-anchor="middle" font-size="11" fill="#5a7fb5">Access-Control-Allow-Origin</text>
  <path d="M130 348 V400" fill="none" stroke="#666" stroke-width="1.5" marker-end="url(#coGray)"/>
  <path d="M215 348 V376 H266 V400" fill="none" stroke="#666" stroke-width="1.5" marker-end="url(#coGray)"/>
  <text x="142" y="368" font-size="12" fill="#555">是</text>
  <text x="234" y="368" font-size="12" fill="#555">否</text>
  <line x1="525" y1="348" x2="525" y2="400" stroke="#666" stroke-width="1.5" marker-end="url(#coGray)"/>
  <text x="537" y="368" font-size="12" fill="#555">否</text>
  <rect x="84" y="400" width="92" height="36" rx="16" fill="#e9f7ec" stroke="#4caf50"/>
  <text x="130" y="423" text-anchor="middle" font-size="12" font-weight="bold" fill="#2e7d32">放行响应</text>
  <rect x="206" y="400" width="120" height="36" rx="16" fill="#fdecec" stroke="#d9534f"/>
  <text x="266" y="423" text-anchor="middle" font-size="12" font-weight="bold" fill="#c9302c">拦截响应并报错</text>
  <rect x="443" y="400" width="164" height="36" rx="16" fill="#fdecec" stroke="#d9534f"/>
  <text x="525" y="423" text-anchor="middle" font-size="12" font-weight="bold" fill="#c9302c">预检失败 · 控制台报错</text>
  <text x="360" y="464" text-anchor="middle" font-size="12" fill="#555">核心规则：预检不过则实际请求不会发出；无论哪条路径，最终都由 Allow-Origin 校验决定放行或拦截</text>
</svg>

**看图要点**：判断链只有两层——先判断请求是否「简单」（方法、请求头、Content-Type 三条件须全部满足），再由服务器的 `Access-Control-Allow-Origin` 决定放行或拦截。复杂请求多出的关键是 OPTIONS 预检：预检不通过时实际请求根本不会发出，这正是 Network 面板里「只看到一条 OPTIONS 请求、控制台却报 CORS 错误」的原因；预检结果可用 `Access-Control-Max-Age` 缓存来减少重复探路。

### 4.2 预检请求的缓存

```javascript
// Access-Control-Max-Age 控制预检请求的缓存时间
// 在缓存时间内，相同的请求不会再次发送预检

// 示例：缓存 24 小时
res.setHeader('Access-Control-Max-Age', '86400');

// 注意：
// - Chrome 最大缓存时间为 10 分钟（600 秒）
// - Firefox 最大缓存时间为 24 小时
// - 不同浏览器可能有不同限制
```

### 4.3 预检请求的优化

```javascript
// 优化策略：

// 1. 设置合理的 Max-Age
// 减少预检请求次数
res.setHeader('Access-Control-Max-Age', '600');

// 2. 使用简单请求
// 避免触发预检（如果业务允许）
// GET 请求代替 PUT
// application/x-www-form-urlencoded 代替 application/json

// 3. CDN 配置 CORS
// 在 CDN 层面配置，减少服务器压力
```

---

## 五、凭证请求：携带 Cookie 的跨域

### 5.1 凭证请求的条件

```javascript
// 凭证请求需要满足：

// 客户端：
fetch('http://api.example.com/data', {
  credentials: 'include'  // 必须设置
});

// 服务器：
res.setHeader('Access-Control-Allow-Origin', 'http://localhost:3000');
res.setHeader('Access-Control-Allow-Credentials', 'true');

// 注意：使用凭证时，Access-Control-Allow-Origin 不能是 *
// 必须指定具体的域名
```

### 5.2 Cookie 的安全配置

```javascript
// Cookie 的安全标志：

// 1. HttpOnly：防止 JavaScript 读取
res.setHeader('Set-Cookie', 'session=abc123; HttpOnly');

// 2. Secure：只在 HTTPS 下传输
res.setHeader('Set-Cookie', 'session=abc123; Secure');

// 3. SameSite：控制跨站发送
// Strict：完全禁止跨站发送
// Lax：允许部分跨站发送（如链接跳转）
// None：允许跨站发送（需要配合 Secure）
res.setHeader('Set-Cookie', 'session=abc123; SameSite=Strict');

// 4. Path：限制 Cookie 的路径
res.setHeader('Set-Cookie', 'session=abc123; Path=/api');
```

### 5.3 凭证请求的常见问题

```javascript
// 常见问题：

// 问题 1：Access-Control-Allow-Origin 为 *
// 错误：当 credentials 为 include 时，不能使用 *
// 解决方案：指定具体域名

// 问题 2：Cookie 没有设置 Secure
// 错误：在 HTTPS 页面中，Cookie 必须设置 Secure 才能发送
// 解决方案：设置 Secure 标志

// 问题 3：SameSite 设置为 Strict
// 错误：跨域请求不会携带 Cookie
// 解决方案：根据业务需求设置为 Lax 或 None

// 问题 4：Cookie 的域不匹配
// 错误：Cookie 的 domain 属性与请求域名不一致
// 解决方案：设置正确的 domain
```

---

## 六、常见跨域方案对比与实践

### 6.1 CORS（跨域资源共享）

```javascript
// Node.js / Express 完整配置
const express = require('express');
const app = express();

// 白名单
const allowedOrigins = ['http://localhost:3000', 'https://example.com'];

app.use((req, res, next) => {
  const origin = req.headers.origin;
  
  // 检查是否在白名单中
  if (allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  
  // 允许的方法
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  
  // 允许的请求头
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Custom-Header');
  
  // 允许携带凭证
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  
  // 预检请求缓存时间
  res.setHeader('Access-Control-Max-Age', '86400');
  
  // 预检请求直接返回
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  
  next();
});

app.get('/api/users', (req, res) => {
  res.json({ users: [{ id: 1, name: 'Alice' }] });
});

app.listen(8080);
```

### 6.2 代理服务器

```javascript
// 开发环境：webpack devServer
module.exports = {
  devServer: {
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true,  // 修改请求头的 Origin
        secure: false,  // 允许非 HTTPS
        pathRewrite: { '^/api': '' }  // 重写路径
      }
    }
  }
};

// Vite 代理配置
export default defineConfig({
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:8080',
        changeOrigin: true
      }
    }
  }
});
```

```nginx
# 生产环境：Nginx 反向代理
server {
  listen 80;
  server_name example.com;
  
  location / {
    root /path/to/frontend;
    index index.html;
  }
  
  location /api/ {
    proxy_pass http://localhost:8080/;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

### 6.3 JSONP

```javascript
// JSONP 原理：利用 script 标签不受同源策略限制

// 客户端
function handleResponse(data) {
  console.log('Received:', data);
}

function jsonpRequest(url, callbackName) {
  const script = document.createElement('script');
  script.src = `${url}?callback=${callbackName}`;
  script.onload = () => script.remove();
  document.body.appendChild(script);
}

jsonpRequest('http://api.example.com/data', 'handleResponse');

// 服务端（Node.js）
app.get('/data', (req, res) => {
  const callback = req.query.callback;
  const data = { users: [{ id: 1, name: 'Alice' }] };
  
  // 返回 JSONP 格式
  res.send(`${callback}(${JSON.stringify(data)})`);
});

// 响应：
// handleResponse({"users":[{"id":1,"name":"Alice"}]})

// 局限性：
// - 只支持 GET 请求
// - 存在 XSS 风险（如果 callback 名称被注入）
// - 无法处理错误
```

### 6.4 WebSocket

```javascript
// WebSocket 不受同源策略限制（需要服务器配置）

// 客户端
const ws = new WebSocket('ws://api.example.com/ws');

ws.onopen = () => {
  ws.send(JSON.stringify({ type: 'message', content: 'Hello' }));
};

ws.onmessage = (event) => {
  const data = JSON.parse(event.data);
  console.log('Received:', data);
};

ws.onerror = (error) => {
  console.error('WebSocket error:', error);
};

ws.onclose = () => {
  console.log('WebSocket closed');
};

// 服务端（Node.js / ws 库）
const WebSocket = require('ws');
const wss = new WebSocket.Server({ port: 8080 });

wss.on('connection', (ws) => {
  ws.on('message', (message) => {
    console.log('Received:', message.toString());
    ws.send(JSON.stringify({ status: 'success' }));
  });
  
  ws.send(JSON.stringify({ type: 'welcome', message: 'Connected' }));
});

// 注意：WebSocket 连接时会发送 Origin 头部
// 服务器需要验证 Origin
```

### 6.5 postMessage

```javascript
// postMessage：页面间通信

// 主页面（http://example.com）
const iframe = document.getElementById('my-iframe');

iframe.addEventListener('load', () => {
  // 发送消息到 iframe
  iframe.contentWindow.postMessage(
    { type: 'data', content: 'Hello' },
    'http://api.example.com'  // 目标域
  );
});

// 接收 iframe 消息
window.addEventListener('message', (event) => {
  // 验证来源
  if (event.origin !== 'http://api.example.com') {
    return;
  }
  
  console.log('Received:', event.data);
});

// iframe 页面（http://api.example.com）
window.addEventListener('message', (event) => {
  // 验证来源
  if (event.origin !== 'http://example.com') {
    return;
  }
  
  console.log('Received:', event.data);
  
  // 发送响应
  event.source.postMessage(
    { type: 'response', content: 'Hi there!' },
    event.origin
  );
});
```

### 6.6 跨域方案对比

| 方案 | 适用场景 | 复杂度 | 安全性 | 是否支持 POST | 是否支持凭证 |
|------|----------|--------|--------|---------------|--------------|
| **CORS** | 前后端分离 | 低 | 高 | ✅ | ✅ |
| **代理服务器** | 开发环境 | 低 | 高 | ✅ | ✅ |
| **JSONP** | 旧浏览器兼容 | 中 | 中 | ❌ | ❌ |
| **WebSocket** | 实时通信 | 高 | 高 | ✅ | ✅ |
| **postMessage** | 页面间通信 | 中 | 高 | ✅ | ❌ |
| **Nginx 反向代理** | 生产环境 | 低 | 高 | ✅ | ✅ |

---

## 七、CORS 配置最佳实践

### 7.1 安全配置原则

```javascript
// ✅ 推荐：使用白名单
const allowedOrigins = ['http://localhost:3000', 'https://example.com'];

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }
  next();
});

// ❌ 不推荐：使用 *
// res.setHeader('Access-Control-Allow-Origin', '*');
// 生产环境中应避免，可能导致 CSRF 攻击
```

### 7.2 开发环境配置

```javascript
// 开发环境可以宽松一些
if (process.env.NODE_ENV === 'development') {
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(200);
    }
    next();
  });
}
```

### 7.3 CDN 配置示例

```nginx
# Nginx CDN 配置
server {
  listen 80;
  server_name cdn.example.com;
  
  location / {
    root /path/to/cdn;
    
    # CORS 配置
    add_header Access-Control-Allow-Origin "*";
    add_header Access-Control-Allow-Methods "GET, HEAD";
    add_header Access-Control-Allow-Headers "Content-Type";
    
    # 预检请求
    if ($request_method = OPTIONS) {
      return 200;
    }
  }
}
```

---

## 八、面试视角：常见追问与回答层次

### 8.1 关键词速查

| 关键词 | 说明 | 面试指向 |
|--------|------|---------|
| **同源策略** | 浏览器安全机制，限制跨域访问 | 基础概念 |
| **CORS** | 跨域资源共享，浏览器与服务器协作 | 核心概念 |
| **预检请求** | OPTIONS 请求，检查服务器支持 | 深入理解 |
| **Access-Control-Allow-Origin** | CORS 响应头，指定允许的源 | 核心概念 |
| **凭证请求** | 携带 Cookie 的跨域请求 | 深入理解 |
| **代理服务器** | 开发环境跨域方案 | 工程实践 |
| **JSONP** | 利用 script 标签跨域 | 历史方案 |

### 8.2 分层次回答范例

#### Q：什么是同源策略？为什么需要它？

**合格回答（P5）**：
> 同源策略是浏览器的安全机制，要求协议、域名、端口都相同才能访问资源。它可以防止恶意网站窃取用户数据。

**良好回答（P6）**：
> 同源策略是浏览器的核心安全机制，规定只有协议、域名、端口都相同的页面才能相互访问资源。它的主要作用是防止 CSRF 攻击、数据泄露和 DOM 篡改。如果没有同源策略，恶意网站可以通过 iframe 嵌入银行页面并读取用户的敏感信息，或者发送伪造的请求到银行 API。

**优秀回答（P6+/P7）**：
> 同源策略是浏览器实现的安全机制，其核心思想是"同域信任，异域隔离"。它要求两个页面必须满足协议相同、域名相同、端口相同三个条件才能相互访问资源。同源策略主要限制了以下操作：1）XMLHttpRequest 和 fetch 请求；2）读取其他域的 Cookie、LocalStorage；3）操作其他域的 DOM；4）读取其他域的 Canvas 像素数据。但 `<script>`、`<img>` 等标签的资源加载不受限制。同源策略的设计目的是保护用户隐私和安全，防止跨站请求伪造（CSRF）、数据窃取和 DOM 篡改等攻击。在实际开发中，我们通过 CORS、代理服务器等方式绕过同源策略，实现合法的跨域通信。

#### Q：CORS 的工作原理是什么？预检请求是什么？

**优秀回答**：
> CORS 的工作原理是浏览器和服务器协作，通过 HTTP 头部来控制跨域访问。当浏览器发送跨域请求时，会自动添加 `Origin` 头部，服务器根据这个头部决定是否允许访问。服务器通过返回 `Access-Control-Allow-Origin`、`Access-Control-Allow-Methods`、`Access-Control-Allow-Headers` 等响应头来告知浏览器允许的源、方法和头部。

> 预检请求（Preflight Request）是浏览器在发送复杂跨域请求前，先发送一个 OPTIONS 请求到服务器，检查服务器是否支持该请求。复杂请求包括：使用 PUT、DELETE、PATCH 等方法，或设置自定义请求头，或 Content-Type 不是简单类型。预检请求携带 `Access-Control-Request-Method` 和 `Access-Control-Request-Headers` 头部，服务器验证后返回相应的 CORS 响应头。如果验证通过，浏览器才会发送实际的请求。预检请求可以通过 `Access-Control-Max-Age` 头部缓存，减少重复请求。

#### Q：跨域方案有哪些？各自的适用场景是什么？

**优秀回答**：
> 常见的跨域方案包括：

> 1）**CORS**：最常用的方案，通过服务器配置响应头实现，支持所有 HTTP 方法和凭证，适用于前后端分离的项目。

> 2）**代理服务器**：开发环境使用 webpack devServer 或 Vite 代理，生产环境使用 Nginx 反向代理，将跨域请求转为同域请求，适用于开发和生产环境。

> 3）**JSONP**：利用 script 标签不受同源策略限制，只支持 GET 请求，适用于旧浏览器兼容或无法修改服务器配置的场景。

> 4）**WebSocket**：不受同源策略限制，支持双向通信，适用于实时通信场景如聊天、通知。

> 5）**postMessage**：页面间通信，适用于主页面和 iframe 或多个窗口之间的通信。

> 选择方案时，优先使用 CORS（生产环境）或代理服务器（开发环境），WebSocket 用于实时通信，JSONP 仅作为兼容性方案。

---

## 九、总结与知识图谱

### 9.1 跨域方案架构图

```
跨域解决方案体系
    │
    ├── 浏览器层面
    │     ├── 同源策略（安全基础）
    │     └── CORS 机制（浏览器与服务器协作）
    │
    ├── 服务器层面
    │     ├── CORS 配置（响应头）
    │     ├── 反向代理（Nginx）
    │     └── WebSocket 服务器
    │
    ├── 开发层面
    │     ├── webpack/Vite 代理
    │     ├── JSONP（历史方案）
    │     └── postMessage（页面间通信）
    │
    └── 安全层面
          ├── 白名单验证
          ├── 凭证管理（Cookie 安全标志）
          └── 预检请求防护
```

### 9.2 CORS 完整流程

```
CORS 请求完整流程：

1. 浏览器检查请求类型
   ├── 简单请求 → 直接发送
   └── 复杂请求 → 发送预检请求

2. 发送请求
   ├── Origin: 当前页面域名
   ├── 简单请求：直接携带数据
   └── 复杂请求：先发送 OPTIONS

3. 服务器验证
   ├── 检查 Origin 是否在白名单
   ├── 检查方法是否允许
   └── 检查头部是否允许

4. 返回响应
   ├── Access-Control-Allow-Origin
   ├── Access-Control-Allow-Methods
   ├── Access-Control-Allow-Headers
   └── Access-Control-Allow-Credentials（可选）

5. 浏览器验证响应
   ├── 验证成功 → 允许访问响应数据
   └── 验证失败 → 抛出 CORS 错误
```

---

> **更新日志**
> - 2026-07-01: 从基础版升级为深度解析版本，增加同源策略原理、预检请求流程、凭证请求、多方案对比和面试问答

