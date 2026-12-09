# 系统设计：机器人可视化控制台

这类题目考的不是某个 API，而是「把 3D 渲染、实时通信、海量数据、权限和降级串成一个可落地方案」。回答时先拆需求，再定架构，最后讲清楚每个技术点的取舍。

## 一、需求拆解

| 需求 | 关键点 | 风险 |
| --- | --- | --- |
| 3D 模型渲染 | 场景、相机、光照、模型加载 | 模型体积大、低端设备掉帧 |
| 实时指令下发 | 低延迟、可靠、可追溯 | 丢指令、重复执行、网络抖动 |
| 状态推送 | 机器人姿态、传感器、告警 | 高频数据压垮渲染 |
| 海量点云 | 百万级点、实时更新 | 内存、解析、GPU 压力 |
| 权限隔离 | 租户、设备、操作级 | 越权控制、误操作 |
| 低性能降级 | 帧率自适应 | 直接卡死 |
| 离线缓存 | 断网可查看、可补发 | 命令冲突、数据过期 |

## 二、整体架构

```text
┌─────────────────────────────────────────────┐
│ 控制台 UI                                    │
│  3D 场景 / 状态面板 / 指令面板 / 告警中心      │
├─────────────────────────────────────────────┤
│ 应用层                                       │
│  指令队列 / 状态机 / 权限校验 / 离线缓存        │
├─────────────────────────────────────────────┤
│ 通信层                                       │
│  WebSocket（状态、告警、指令 ACK）             │
│  HTTP（历史查询、文件、配置）                  │
├─────────────────────────────────────────────┤
│ 数据层                                       │
│  IndexedDB（离线缓存）/ 内存环形缓冲           │
└─────────────────────────────────────────────┘
```

## 三、3D 渲染

### 3.1 技术选型

- Three.js：生态成熟，适合大多数机器人可视化。
- Babylon.js：内置能力多，适合复杂场景。
- 原生 WebGL / WebGPU：性能最好，开发成本高。

### 3.2 渲染优化

- **按需渲染**：只有相机、数据变化时才 `requestAnimationFrame`。
- **实例化**：重复零件用 `InstancedMesh`，减少 draw call。
- **LOD**：远距离用低模，近距离换高模。
- **纹理压缩**：KTX2/Basis，减少显存和加载时间。
- **模型分块**：大模型拆成多个 glTF，按需加载。
- **离屏渲染**：复杂静态场景用 `OffscreenCanvas` + Worker。

```js
function renderLoop() {
  if (dirty) {
    renderer.render(scene, camera);
    dirty = false;
  }
  requestAnimationFrame(renderLoop);
}
```

## 四、海量点云

百万级点云不要一次性塞进主线程：

1. **分块**：按空间八叉树或网格切块，只加载视野内块。
2. **LOD**：远距离用低精度点，近距离加载高精度块。
3. **Worker 解析**：二进制解析、坐标转换放 Worker。
4. **Transferable**：用 `ArrayBuffer` 转移所有权，避免拷贝。
5. **GPU 渲染**：`Points` + `BufferGeometry`，必要时用 WebGPU 计算。

```js
// 主线程
worker.postMessage({ buffer }, [buffer]);

// Worker
self.onmessage = ({ data }) => {
  const points = parsePointCloud(data.buffer);
  self.postMessage(points, [points.buffer]);
};
```

渲染端控制每帧处理量，不要在一次 `requestAnimationFrame` 里解析几十 MB 数据。

## 五、实时通信

### 5.1 WebSocket 连接管理

- 心跳：客户端定时 ping，服务端 pong；超时断开重连。
- 指数退避：1s、2s、4s… 加随机抖动，避免惊群。
- 断线重连后重新订阅设备状态。
- 页面隐藏时降低心跳频率，回到前台立即校验连接。

```js
class SocketClient {
  constructor(url) {
    this.url = url;
    this.retry = 0;
    this.connect();
  }
  connect() {
    this.ws = new WebSocket(this.url);
    this.ws.onopen = () => {
      this.retry = 0;
      this.startHeartbeat();
      this.resubscribe();
    };
    this.ws.onclose = () => {
      this.stopHeartbeat();
      const delay = Math.min(30000, 1000 * 2 ** this.retry++) + Math.random() * 500;
      setTimeout(() => this.connect(), delay);
    };
    this.ws.onmessage = (event) => this.handle(event.data);
  }
}
```

### 5.2 指令可靠性

- 每条指令带唯一 `commandId`，服务端幂等处理。
- 客户端等待 ACK，超时重发；超过次数标记失败。
- 指令状态：`pending → sent → acked → done/failed`。
- 危险操作（急停、复位）加二次确认和权限校验。
- 指令队列串行或按设备分组，避免并发冲突。

### 5.3 高频状态推送

- 服务端合并/降采样，例如 30Hz 姿态只推关键帧。
- 客户端用环形缓冲保存最近 N 帧，渲染层按帧消费。
- 告警与状态分流，告警优先。
- 背压：队列超过阈值时丢弃旧状态，保留最新状态。

## 六、权限隔离

| 层级 | 控制点 |
| --- | --- |
| 租户 | 只能看自己租户的设备 |
| 设备 | 按设备/产线授权 |
| 操作 | 查看、控制、配置、急停分级 |
| 指令 | 服务端校验签名、权限、设备状态 |

前端做菜单和按钮控制，服务端做最终鉴权。高风险指令要求二次确认、操作日志和审计；必要时加指令签名和防重放（时间戳 + nonce）。

## 七、低性能降级

按帧率和设备能力分级：

| 级别 | 策略 |
| --- | --- |
| 高 | 全量模型、点云、阴影、后处理 |
| 中 | 关闭阴影/后处理，降低点云精度 |
| 低 | 2D 平面图替代 3D，只保留关键状态 |
| 极低 | 纯数据面板 + 告警列表 |

```js
let frames = 0;
let last = performance.now();
function checkFPS() {
  frames++;
  const now = performance.now();
  if (now - last >= 1000) {
    const fps = frames * 1000 / (now - last);
    if (fps < 30) downgrade();
    frames = 0;
    last = now;
  }
}
```

降级要可恢复：网络和设备恢复后逐级提升，不要永久锁死在低画质。

## 八、离线缓存

- IndexedDB 缓存设备配置、最近状态、历史指令。
- Service Worker 缓存静态资源，断网可打开控制台。
- 离线时禁止高风险指令，只允许查看和排队。
- 恢复网络后按时间顺序补发，服务端做冲突检测。
- 缓存设置过期时间和版本，避免展示过期状态。

## 九、面试表达框架

1. **需求拆解**：渲染、实时、点云、权限、降级、离线。
2. **架构分层**：UI、应用、通信、数据。
3. **关键技术**：Three.js 按需渲染、点云分块 + Worker、WebSocket 心跳重连、指令 ACK 幂等。
4. **难点与取舍**：高频数据降采样、低端设备降级、离线命令冲突。
5. **安全与可观测**：权限分级、指令审计、错误监控、性能指标。
6. **落地顺序**：先打通单设备闭环，再做多设备、点云、离线和降级。

面试官更看重「你知道哪里会出问题、怎么兜底」，而不是把所有技术都堆上去。先给最小可用方案，再说明扩展路径。
