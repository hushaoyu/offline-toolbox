const n=`---
title: "SSE 与轮询深度解析：实时通信方案对比与实战"
category: "Network"
tags: ["sse", "polling", "long-polling", "websocket", "real-time"]
difficulty: "中等"
---

# SSE 与轮询深度解析：实时通信方案对比与实战

> **本文目标**：深入理解 SSE、短轮询、长轮询的原理、优缺点和适用场景，以及与 WebSocket 的对比。  
> **面试定位**：前端实时通信面试高频考点，考察对网络通信机制的理解和方案选型能力。

---

## 目录

1. [从问题出发：为什么需要实时通信？](#一从问题出发为什么需要实时通信)
2. [轮询机制详解：短轮询与长轮询](#二轮询机制详解短轮询与长轮询)
3. [SSE 原理与实现](#三sse-原理与实现)
4. [WebSocket 对比](#四websocket-对比)
5. [四种方案深度对比](#五四种方案深度对比)
6. [实战案例：实时通知系统](#六实战案例实时通知系统)
7. [性能优化与最佳实践](#七性能优化与最佳实践)
8. [面试视角：常见追问与回答层次](#八面试视角常见追问与回答层次)
9. [总结与知识图谱](#九总结与知识图谱)

---

## 一、从问题出发：为什么需要实时通信？

### 1.1 场景还原

\`\`\`javascript
// 场景：即时通讯应用
// 用户 A 发送消息给用户 B
// 用户 B 需要立即看到消息

// 传统方案：轮询
// 用户 B 每隔 1 秒请求服务器
// 如果有新消息，返回消息
// 如果没有新消息，返回空

// 问题：
// - 延迟：最多延迟 1 秒
// - 资源浪费：大部分请求是无效的（没有新消息）
// - 服务器压力：大量重复请求
\`\`\`

### 1.2 实时通信的需求

\`\`\`javascript
// 实时通信场景：
// 1. 即时通讯：聊天、消息通知
// 2. 实时数据：股票行情、体育比分
// 3. 协作工具：多人编辑、白板
// 4. 监控系统：实时日志、状态监控
// 5. 游戏：多人在线游戏

// 核心需求：
// - 低延迟：消息到达时间 < 100ms
// - 高可靠：消息不丢失
// - 高并发：支持大量用户
// - 低资源消耗：服务器和客户端资源
\`\`\`

---

## 二、轮询机制详解：短轮询与长轮询

### 2.1 短轮询（Short Polling）

\`\`\`javascript
// 短轮询原理：
// 客户端定期发送请求，服务器立即响应

// 客户端实现
function shortPoll() {
  fetch('/api/messages')
    .then(res => res.json())
    .then(data => {
      if (data.length > 0) {
        renderMessages(data);
      }
      // 每隔 1 秒再次请求
      setTimeout(shortPoll, 1000);
    })
    .catch(error => {
      console.error('Polling error:', error);
      setTimeout(shortPoll, 5000); // 出错后延迟重试
    });
}

// 服务器实现（Node.js）
app.get('/api/messages', (req, res) => {
  // 查询未读消息
  const messages = getUnreadMessages(req.user.id);
  res.json(messages);
});

// 时序图：
// 客户端 ──GET──→ 服务器 ──200──→ 客户端（空）
// 等待 1s
// 客户端 ──GET──→ 服务器 ──200──→ 客户端（空）
// 等待 1s
// 客户端 ──GET──→ 服务器 ──200──→ 客户端（有消息）
\`\`\`

### 2.2 长轮询（Long Polling）

\`\`\`javascript
// 长轮询原理：
// 客户端发送请求，服务器保持连接，有新消息时才响应

// 客户端实现
function longPoll() {
  fetch('/api/messages/long')
    .then(res => res.json())
    .then(data => {
      if (data.length > 0) {
        renderMessages(data);
      }
      // 立即发起下一次请求
      longPoll();
    })
    .catch(error => {
      console.error('Long polling error:', error);
      setTimeout(longPoll, 3000); // 出错后延迟重试
    });
}

// 服务器实现（Node.js）
app.get('/api/messages/long', (req, res) => {
  const userId = req.user.id;
  
  // 设置超时时间（30 秒）
  const timeout = setTimeout(() => {
    // 超时返回空数组
    res.json([]);
  }, 30000);
  
  // 监听新消息
  messageEmitter.once(\`new-message-\${userId}\`, (messages) => {
    clearTimeout(timeout);
    res.json(messages);
  });
});

// 时序图：
// 客户端 ──GET──→ 服务器（等待...）
// 服务器收到新消息
// 服务器 ──200──→ 客户端（有消息）
// 客户端 ──GET──→ 服务器（等待...）
// 30 秒超时
// 服务器 ──200──→ 客户端（空）
// 客户端 ──GET──→ 服务器（等待...）
\`\`\`

### 2.3 短轮询 vs 长轮询

| 特性 | 短轮询 | 长轮询 |
|------|--------|--------|
| **连接方式** | 短连接（每次请求建立新连接） | 长连接（保持连接直到有数据或超时） |
| **实时性** | 低（延迟 = 轮询间隔） | 中（延迟 ≈ 消息到达时间） |
| **服务器压力** | 高（频繁建立连接） | 中（较少连接，但保持时间长） |
| **客户端资源** | 高（频繁请求） | 中（较少请求） |
| **网络开销** | 高（每次请求都有完整的 HTTP 头） | 中（连接保持期间无额外开销） |
| **实现复杂度** | 低 | 中（需要事件监听和超时处理） |

---

## 三、SSE 原理与实现

### 3.1 SSE 原理

\`\`\`javascript
// SSE（Server-Sent Events）原理：
// 基于 HTTP 协议的服务器推送技术
// 客户端与服务器建立持久连接，服务器主动推送数据

// 核心特点：
// 1. 基于 HTTP/HTTPS，无需额外协议
// 2. 服务器单向推送，客户端接收
// 3. 自动重连机制
// 4. 支持自定义事件类型
// 5. 文本数据传输

// SSE 与长轮询的区别：
// - 长轮询：每次请求只返回一次数据，需要重新建立连接
// - SSE：一次连接可以持续接收多次数据推送
\`\`\`

### 3.2 SSE 数据格式

\`\`\`javascript
// SSE 数据格式：
// 每条消息由一个或多个字段组成，字段名和值用冒号分隔
// 字段包括：event, data, id, retry

// 示例：
// event: message
// data: {"id": 1, "content": "Hello"}
// id: 1
//
// event: notification
// data: {"type": "system", "message": "New user joined"}
//
// data: {"id": 2, "content": "Hi there"}
//
// 注意：
// - data 字段可以多行，以空行结束
// - event 字段指定事件类型，可选
// - id 字段用于断点续传，可选
// - retry 字段指定重连间隔（毫秒），可选
\`\`\`

### 3.3 SSE 客户端实现

\`\`\`javascript
// SSE 客户端实现

// 基础用法
const eventSource = new EventSource('/api/stream');

// 监听所有消息
eventSource.onmessage = (event) => {
  const data = JSON.parse(event.data);
  console.log('Received:', data);
};

// 监听特定事件
eventSource.addEventListener('message', (event) => {
  const data = JSON.parse(event.data);
  renderMessage(data);
});

eventSource.addEventListener('notification', (event) => {
  const data = JSON.parse(event.data);
  showNotification(data);
});

// 监听连接状态
eventSource.onopen = () => {
  console.log('SSE connection opened');
};

eventSource.onerror = (error) => {
  console.error('SSE error:', error);
  // 浏览器会自动重连
};

// 关闭连接
// eventSource.close();

// 配置重连间隔（由服务器指定）
// eventSource.retry = 3000;
\`\`\`

### 3.4 SSE 服务端实现

\`\`\`javascript
// SSE 服务端实现（Node.js）

app.get('/api/stream', (req, res) => {
  // 设置响应头
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('Access-Control-Allow-Origin', '*');
  
  // 设置重连间隔（毫秒）
  res.write('retry: 3000\\n\\n');
  
  const userId = req.user.id;
  
  // 发送欢迎消息
  res.write(\`event: welcome\\n\`);
  res.write(\`data: {"message": "Welcome, \${userId}"}\`);
  res.write('\\n\\n');
  
  // 定期发送心跳（防止连接断开）
  const heartbeatInterval = setInterval(() => {
    res.write('data: {"type": "heartbeat"}\\n\\n');
  }, 25000);
  
  // 监听新消息
  const messageHandler = (messages) => {
    res.write(\`event: message\\n\`);
    res.write(\`data: \${JSON.stringify(messages)}\`);
    res.write('\\n\\n');
  };
  
  messageEmitter.on(\`new-message-\${userId}\`, messageHandler);
  
  // 监听客户端断开
  req.on('close', () => {
    clearInterval(heartbeatInterval);
    messageEmitter.off(\`new-message-\${userId}\`, messageHandler);
    console.log('SSE connection closed');
  });
});

// 发送消息给特定用户
function sendMessageToUser(userId, message) {
  messageEmitter.emit(\`new-message-\${userId}\`, [message]);
}
\`\`\`

### 3.5 SSE 的高级特性

\`\`\`javascript
// SSE 高级特性：

// 1. 断点续传（Last-Event-ID）
// 客户端会在重连时发送 Last-Event-ID 请求头
// 服务器根据 ID 发送未发送的消息

// 客户端
eventSource.onmessage = (event) => {
  console.log('Event ID:', event.lastEventId);
};

// 服务器
app.get('/api/stream', (req, res) => {
  const lastEventId = req.headers['last-event-id'];
  // 发送上次中断后的消息
});

// 2. 自定义事件类型
// 服务器发送不同类型的事件
res.write('event: message\\n');
res.write('data: {"content": "Hello"}\\n\\n');

res.write('event: notification\\n');
res.write('data: {"type": "system"}\\n\\n');

// 客户端监听特定事件
eventSource.addEventListener('message', handleMessage);
eventSource.addEventListener('notification', handleNotification);

// 3. 错误处理与重连
// 浏览器自动重连，可配置重连间隔
// 服务器可以通过 retry 字段指定
res.write('retry: 5000\\n\\n');

// 4. CORS 支持
// 服务器需要设置 Access-Control-Allow-Origin
res.setHeader('Access-Control-Allow-Origin', '*');
\`\`\`

---

## 四、WebSocket 对比

### 4.1 WebSocket 原理

\`\`\`javascript
// WebSocket 原理：
// 基于 TCP 的全双工通信协议
// 客户端与服务器建立持久连接，双方可以随时发送数据

// 握手过程：
// 客户端发送 HTTP 请求（升级协议）
// GET /ws HTTP/1.1
// Host: api.example.com
// Upgrade: websocket
// Connection: Upgrade
// Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==
// Sec-WebSocket-Version: 13

// 服务器响应（协议升级）
// HTTP/1.1 101 Switching Protocols
// Upgrade: websocket
// Connection: Upgrade
// Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=

// 之后使用 WebSocket 协议通信
\`\`\`

### 4.2 WebSocket 实现

\`\`\`javascript
// WebSocket 客户端实现
const ws = new WebSocket('ws://api.example.com/ws');

ws.onopen = () => {
  console.log('WebSocket connected');
  ws.send(JSON.stringify({ type: 'subscribe', channel: 'messages' }));
};

ws.onmessage = (event) => {
  const data = JSON.parse(event.data);
  console.log('Received:', data);
};

ws.onerror = (error) => {
  console.error('WebSocket error:', error);
};

ws.onclose = (event) => {
  console.log('WebSocket closed:', event.code, event.reason);
  // 手动重连
  setTimeout(() => connectWebSocket(), 3000);
};

// WebSocket 服务端实现（Node.js / ws 库）
const WebSocket = require('ws');
const wss = new WebSocket.Server({ port: 8080 });

wss.on('connection', (ws) => {
  console.log('New client connected');
  
  ws.on('message', (message) => {
    const data = JSON.parse(message.toString());
    
    if (data.type === 'subscribe') {
      // 订阅频道
      subscribeToChannel(ws, data.channel);
    }
  });
  
  ws.send(JSON.stringify({ type: 'welcome', message: 'Connected' }));
  
  ws.on('close', () => {
    console.log('Client disconnected');
  });
});
\`\`\`

---

## 五、四种方案深度对比

### 5.1 特性对比

| 特性 | 短轮询 | 长轮询 | SSE | WebSocket |
|------|--------|--------|-----|-----------|
| **协议** | HTTP | HTTP | HTTP | WebSocket (TCP) |
| **连接方式** | 短连接 | 长连接 | 长连接 | 长连接 |
| **通信方向** | 客户端 → 服务器 | 客户端 → 服务器 | 服务器 → 客户端 | 双向 |
| **实时性** | 低 | 中 | 高 | 高 |
| **服务器压力** | 高 | 中 | 低 | 低 |
| **客户端资源** | 高 | 中 | 低 | 低 |
| **网络开销** | 高 | 中 | 低 | 低 |
| **自动重连** | 否 | 否 | 是 | 否（需手动） |
| **自定义事件** | 否 | 否 | 是 | 是（需自己实现） |
| **数据格式** | 任意 | 任意 | 文本 | 文本/二进制 |
| **浏览器支持** | 所有 | 所有 | IE10+ | IE10+ |
| **实现复杂度** | 低 | 中 | 低 | 高 |

### 5.2 适用场景

\`\`\`javascript
// 方案选型：

// 短轮询：
// - 实时性要求低（延迟 1-5 秒可接受）
// - 服务器资源充足
// - 简单场景，快速实现
// 示例：新闻更新、天气数据

// 长轮询：
// - 实时性要求中等（延迟 < 1 秒）
// - 不支持 SSE/WebSocket 的环境
// - 需要双向通信但无法使用 WebSocket
// 示例：聊天室、实时通知

// SSE：
// - 实时性要求高（延迟 < 100ms）
// - 主要是服务器推送数据
// - 需要自动重连机制
// - 不支持二进制数据
// 示例：实时日志、股票行情、通知系统

// WebSocket：
// - 实时性要求高（延迟 < 50ms）
// - 需要双向通信
// - 需要发送二进制数据
// - 需要自定义协议
// 示例：多人协作、在线游戏、实时聊天
\`\`\`

---

## 六、实战案例：实时通知系统

### 6.1 需求分析

\`\`\`javascript
// 需求：
// 1. 用户登录后，实时接收系统通知
// 2. 通知类型包括：消息、系统公告、@提醒
// 3. 通知需要实时推送，延迟 < 100ms
// 4. 支持断点续传（重连后接收未读通知）
// 5. 支持大量用户同时在线（1000+）
\`\`\`

### 6.2 SSE 实现方案

\`\`\`javascript
// SSE 服务端实现（优化版）

const express = require('express');
const app = express();

// 用户连接映射
const userConnections = new Map();

// SSE 端点
app.get('/api/notifications', (req, res) => {
  const userId = req.user.id;
  const lastEventId = req.headers['last-event-id'];
  
  // 设置响应头
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('X-Accel-Buffering', 'no'); // 禁用 Nginx 缓冲
  
  // 设置重连间隔
  res.write('retry: 5000\\n\\n');
  
  // 存储连接
  const connection = { res, createdAt: Date.now() };
  userConnections.set(userId, connection);
  
  // 发送未读通知（断点续传）
  if (lastEventId) {
    const unreadNotifications = getNotificationsSince(userId, lastEventId);
    unreadNotifications.forEach(notify => {
      res.write(\`event: notification\\n\`);
      res.write(\`id: \${notify.id}\\n\`);
      res.write(\`data: \${JSON.stringify(notify)}\\n\\n\`);
    });
  }
  
  // 心跳
  const heartbeat = setInterval(() => {
    res.write('data: {"type": "heartbeat"}\\n\\n');
  }, 25000);
  
  // 清理
  req.on('close', () => {
    clearInterval(heartbeat);
    userConnections.delete(userId);
  });
});

// 发送通知给用户
function sendNotification(userId, notification) {
  const connection = userConnections.get(userId);
  if (connection) {
    connection.res.write(\`event: notification\\n\`);
    connection.res.write(\`id: \${notification.id}\\n\`);
    connection.res.write(\`data: \${JSON.stringify(notification)}\\n\\n\`);
  }
}

// 发送广播通知
function broadcastNotification(notification) {
  userConnections.forEach((connection, userId) => {
    connection.res.write(\`event: notification\\n\`);
    connection.res.write(\`id: \${notification.id}\\n\`);
    connection.res.write(\`data: \${JSON.stringify(notification)}\\n\\n\`);
  });
}
\`\`\`

\`\`\`javascript
// SSE 客户端实现（优化版）

class NotificationClient {
  constructor(url) {
    this.url = url;
    this.eventSource = null;
    this.lastEventId = null;
    this.retryCount = 0;
    this.maxRetry = 10;
  }
  
  connect() {
    const url = this.lastEventId 
      ? \`\${this.url}?lastEventId=\${this.lastEventId}\`
      : this.url;
    
    this.eventSource = new EventSource(url);
    
    this.eventSource.addEventListener('notification', (event) => {
      this.lastEventId = event.lastEventId;
      const data = JSON.parse(event.data);
      this.handleNotification(data);
    });
    
    this.eventSource.onerror = (error) => {
      console.error('SSE error:', error);
      this.retryCount++;
      if (this.retryCount <= this.maxRetry) {
        const delay = Math.pow(2, this.retryCount) * 1000;
        setTimeout(() => this.connect(), delay);
      }
    };
  }
  
  handleNotification(notification) {
    console.log('New notification:', notification);
    // 更新 UI
  }
  
  disconnect() {
    if (this.eventSource) {
      this.eventSource.close();
    }
  }
}

// 使用
const client = new NotificationClient('/api/notifications');
client.connect();
\`\`\`

---

## 七、性能优化与最佳实践

### 7.1 SSE 优化策略

\`\`\`javascript
// SSE 性能优化：

// 1. 禁用缓冲
// Nginx 配置
// proxy_buffering off;
// X-Accel-Buffering: no

// 2. 心跳机制
// 定期发送心跳，防止连接被中间代理断开
setInterval(() => {
  res.write('data: {"type": "heartbeat"}\\n\\n');
}, 25000);

// 3. 连接管理
// 定期清理长时间无活动的连接
setInterval(() => {
  const now = Date.now();
  userConnections.forEach((conn, userId) => {
    if (now - conn.createdAt > 3600000) { // 1 小时
      conn.res.end();
      userConnections.delete(userId);
    }
  });
}, 60000);

// 4. 资源限制
// 限制单个用户的并发连接数
// 限制消息频率
\`\`\`

### 7.2 客户端优化

\`\`\`javascript
// 客户端优化：

// 1. 指数退避重连
// 失败后延迟时间递增
let retryDelay = 1000;
eventSource.onerror = () => {
  setTimeout(() => {
    eventSource = new EventSource(url);
    retryDelay = Math.min(retryDelay * 2, 30000);
  }, retryDelay);
};

// 2. 批量处理
// 如果消息频率高，批量处理后再更新 UI
let messageQueue = [];
let processing = false;

eventSource.onmessage = (event) => {
  messageQueue.push(JSON.parse(event.data));
  if (!processing) {
    processing = true;
    requestAnimationFrame(() => {
      processMessages(messageQueue);
      messageQueue = [];
      processing = false;
    });
  }
};

// 3. 断线重连时的状态同步
// 重连后请求最新状态，避免消息丢失
\`\`\`

---

## 八、面试视角：常见追问与回答层次

### 8.1 关键词速查

| 关键词 | 说明 | 面试指向 |
|--------|------|---------|
| **短轮询** | 定期发送请求，立即响应 | 基础概念 |
| **长轮询** | 保持连接，有数据时响应 | 核心概念 |
| **SSE** | 服务器推送，基于 HTTP | 核心概念 |
| **WebSocket** | 双向通信，基于 TCP | 核心概念 |
| **实时性** | 消息延迟时间 | 性能指标 |
| **自动重连** | SSE 内置重连机制 | 深入理解 |
| **断点续传** | 重连后获取未接收数据 | 深入理解 |
| **心跳机制** | 保持连接活跃 | 工程实践 |

### 8.2 分层次回答范例

#### Q：SSE 和 WebSocket 有什么区别？

**合格回答（P5）**：
> SSE 是服务器单向推送，基于 HTTP 协议；WebSocket 是双向通信，基于 TCP 协议。

**良好回答（P6）**：
> SSE 和 WebSocket 的主要区别：1）**通信方向**：SSE 是服务器单向推送，WebSocket 是双向通信；2）**协议基础**：SSE 基于 HTTP/HTTPS，WebSocket 基于 TCP 协议（需要握手升级）；3）**数据格式**：SSE 只支持文本，WebSocket 支持文本和二进制；4）**自动重连**：SSE 内置自动重连机制，WebSocket 需要手动实现；5）**实现复杂度**：SSE 简单，WebSocket 复杂；6）**适用场景**：SSE 适合服务器推送，WebSocket 适合双向通信。

**优秀回答（P6+/P7）**：
> SSE 和 WebSocket 的区别需要从多个维度分析：

> 从**协议层面**，SSE 基于 HTTP/1.1 或 HTTP/2，复用现有 HTTP 基础设施，无需额外端口和代理配置；WebSocket 需要通过 HTTP 握手升级到 WebSocket 协议，需要专门的服务器支持。

> 从**通信模型**，SSE 是单向的（服务器 → 客户端），适合实时数据推送场景；WebSocket 是全双工的，适合需要客户端主动发送数据的场景如聊天、游戏。

> 从**特性层面**，SSE 内置了自动重连、断点续传、自定义事件等功能；WebSocket 需要开发者自己实现这些功能。SSE 只支持 UTF-8 文本数据，WebSocket 支持文本和二进制数据。

> 从**工程实践**，SSE 实现简单，客户端使用 \`EventSource\` API，服务端只需设置正确的响应头；WebSocket 需要处理握手、帧解析、心跳等复杂逻辑。

> 选择时，单向数据推送用 SSE，双向通信用 WebSocket。

#### Q：短轮询、长轮询、SSE 各有什么优缺点？

**优秀回答**：
> 三种方案的优缺点：

> **短轮询**的优点是实现简单，兼容性好；缺点是实时性差（延迟等于轮询间隔），服务器压力大，网络开销高。适合实时性要求低的场景如新闻更新。

> **长轮询**的优点是实时性中等，比短轮询减少了请求次数；缺点是服务器需要保持连接，实现复杂度较高，连接超时需要处理。适合不支持 SSE/WebSocket 的环境。

> **SSE**的优点是实时性高，服务器压力低，内置自动重连和断点续传，实现简单；缺点是只支持单向通信，不支持二进制数据。适合服务器推送场景如实时日志、通知系统。

> 在实际项目中，如果只需要服务器推送数据，优先选择 SSE；如果需要双向通信，选择 WebSocket；如果环境受限，使用长轮询作为备选。

#### Q：如何实现 SSE 的断点续传？

**优秀回答**：
> SSE 的断点续传通过 \`lastEventId\` 机制实现：

> 1）服务器在发送消息时，通过 \`id\` 字段指定消息 ID；2）客户端接收消息后，会记录 \`lastEventId\`；3）当连接断开重连时，客户端会在请求头中携带 \`Last-Event-ID\`；4）服务器根据这个 ID，发送上次中断后未发送的消息。

> 实现时需要注意：消息 ID 必须唯一且有序；服务器需要保存消息历史，支持按 ID 查询；客户端需要正确处理 \`lastEventId\`，避免重复消息。

---

## 九、总结与知识图谱

### 9.1 实时通信方案架构图

\`\`\`
实时通信方案体系
    │
    ├── 轮询方式
    │     ├── 短轮询（定期请求，立即响应）
    │     └── 长轮询（保持连接，有数据时响应）
    │
    ├── 推送方式
    │     ├── SSE（服务器推送，基于 HTTP）
    │     │     ├── 自动重连
    │     │     ├── 断点续传
    │     │     └── 自定义事件
    │     └── WebSocket（双向通信，基于 TCP）
    │           ├── 全双工通信
    │           ├── 二进制支持
    │           └── 自定义协议
    │
    └── 方案选型
          ├── 单向推送 → SSE
          ├── 双向通信 → WebSocket
          ├── 环境受限 → 长轮询
          └── 简单场景 → 短轮询
\`\`\`

### 9.2 方案选型决策树

\`\`\`
方案选型决策流程：

1. 是否需要双向通信？
   ├── 是 → WebSocket
   └── 否 → 继续

2. 是否需要二进制数据？
   ├── 是 → WebSocket
   └── 否 → 继续

3. 实时性要求？
   ├── 低（延迟 > 1s） → 短轮询
   ├── 中（延迟 < 1s） → 长轮询
   └── 高（延迟 < 100ms） → SSE

4. 浏览器兼容性要求？
   ├── 需要 IE < 10 → 短轮询/长轮询
   └── IE 10+ → SSE/WebSocket
\`\`\`

---

> **更新日志**
> - 2026-07-01: 从基础版升级为深度解析版本，增加原理分析、高级特性、实战案例、性能优化和面试问答
`;export{n as default};
