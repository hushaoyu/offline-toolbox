# 大文件上传实验室（upload-lab）设计文档

- 日期：2026-12-07
- 状态：设计已确认，待实现（v1）
- 后续：v2 计划加入 Web Worker 主线程/Worker 双模式对比，见 14.1
- 工具 id：`upload-lab`
- 工具名称：大文件上传实验室
- 目标：用一个可交互的纯前端工具，把大文件上传的核心机制讲清楚：切片、并发、暂停/继续、取消、失败重试、刷新后断点续传、合并下载。

## 1. 已确认决策

1. **模拟服务端形态**：页面内模拟 + IndexedDB。假接口以 JS 函数实现，分片数据和会话元数据落在 IndexedDB；不发真实网络请求。
2. **断点续传范围**：刷新/重开页面后仍能续传。重新打开工具时扫描未完成会话，用户恢复同一文件后，先查询服务端已收分片，再只补缺失部分。
3. **实现形态**：沿用项目现有的纯静态、零构建方式。使用原生 ES Module + JSDoc 类型注释，不引入 TypeScript/Vite，避免破坏壳的静态托管和 Service Worker 缓存约定。

## 2. 范围

### v1 包含

- 真实文件与确定性虚拟文件两种文件源
- 可调分片大小、并发数、模拟带宽、故障率
- 分片上传、并发池、按块重试
- 暂停、继续、取消（清理）三种手动控制
- 刷新页面后的断点续传
- 合并分片、下载合并结果、总大小校验
- 分片矩阵、进度/速度/ETA、事件日志、服务端视角
- 暗/亮主题、响应式布局、减少动效支持

### v1 不做

- 真实后端服务、真实网络请求
- Service Worker 拦截 fetch 的假 HTTP 层
- 秒传/全量哈希去重
- 多文件上传队列
- 跨标签页协调与分布式锁
- File System Access API 的文件句柄持久化

## 3. 总体架构

```text
┌──────────────┐      ┌───────────────┐      ┌───────────────┐      ┌────────────┐
│    文件源     │ ───> │   上传引擎     │ ───> │   模拟服务端    │ ───> │ IndexedDB  │
│ 真实 / 虚拟   │      │ 切片/并发/重试 │      │ 延迟/故障/合并  │      │ 分片/会话  │
└──────────────┘      └───────────────┘      └───────────────┘      └────────────┘
                              │
                              ▼
                      ┌───────────────┐
                      │   UI 控制台    │
                      │ 订阅事件/渲染  │
                      └───────────────┘
```

关键边界：

- `uploader.js` 只负责客户端行为：切片、排队、并发、暂停/继续、重试、进度事件。
- `mock-server.js` 只负责“服务端”行为：模拟延迟、故障注入、分片落库、状态查询、合并。
- `app.js` 只订阅上传引擎事件并渲染 UI，不直接操作 IndexedDB。
- `virtual-file.js` 把“真实文件”和“虚拟文件”统一成同一个 `FileSource` 接口，上传引擎不关心文件来自哪里。

## 4. 模块与文件

```text
tools/upload-lab/
├── index.html      # 页面结构、主题入口、脚本加载
├── styles.css      # 布局、组件、分片矩阵、响应式
├── mock-server.js  # 假服务端 + IndexedDB 封装
├── uploader.js     # 上传引擎（切片、并发池、暂停、重试）
├── virtual-file.js # 虚拟文件生成 + 真实文件适配
└── app.js          # UI 绑定、状态渲染、事件日志
```

| 文件 | 主要职责 | 对外接口 |
|---|---|---|
| `mock-server.js` | 模拟延迟/故障、分片落库、会话查询、合并 | `initSession` / `getSession` / `putChunk` / `completeSession` / `cancelSession` / `estimateStorage` / `listIncompleteSessions` |
| `uploader.js` | 切片、并发池、暂停/继续、重试、完成校验 | `selectSource` / `start` / `pause` / `resume` / `cancel` / `retryFailed` / `on` |
| `virtual-file.js` | 真实文件适配、确定性虚拟文件 | `fromFile` / `fromVirtual(size, seed)` / `fingerprint` |
| `app.js` | DOM 渲染、按钮状态、分片矩阵、日志 | 无 |

## 5. 模拟服务端

### 5.1 假接口

接口按 HTTP 语义命名，事件日志也按请求展示，方便映射到真实后端；底层是函数调用，不产生网络请求。

| 方法 | 路径 | 函数 | 作用 |
|---|---|---|---|
| POST | `/upload/init` | `initSession` | 创建或复用会话，返回会话与已收分片 |
| GET | `/upload/status` | `getSession` | 查询会话、`received`、`receivedBytes` |
| PUT | `/upload/chunk` | `putChunk` | 上传单个分片，幂等 |
| POST | `/upload/complete` | `completeSession` | 校验完整性并按序合并 Blob |
| DELETE | `/upload/session` | `cancelSession` | 删除会话与全部分片 |
| GET | `/upload/sessions` | `listIncompleteSessions` | 列出未完成会话，用于启动恢复 |
| GET | `/upload/storage` | `estimateStorage` | 返回配额与占用 |

`initSession(fileMeta, chunkSize)`：同一 `fileKey` 且 `chunkSize` 一致时复用未完成会话；`chunkSize` 不一致时返回冲突，客户端提示重新开始。

### 5.2 模拟行为

- **延迟**：`基础延迟 + 分片大小 / 模拟带宽 + 抖动`。基础延迟默认 60ms，抖动 0–80ms。
- **故障注入**：按失败率返回 `500` 风格错误；客户端只负责重试，服务端不自动重试。
- **中止**：`putChunk` 接收 `AbortSignal`；中止后不落库，已完成分片保留。若中止发生在落库之后，则以服务端记录为准。
- **幂等**：同一 `[sessionId, index]` 已存在时直接返回成功，不重复写入。
- **合并**：`completeSession` 校验 `received.length === totalChunks`，按 index 升序取出所有分片，`new Blob(blobs)` 合并；校验合并后总大小。
- **配额**：开始前通过 `navigator.storage.estimate()` 展示占用与配额；空间不足时给出可操作提示。

### 5.3 IndexedDB 数据模型

数据库名：`toolbox-upload-lab`，版本 1。

```text
sessions  (keyPath: id)
  id              string     会话 id，crypto.randomUUID()
  fileKey         string     文件指纹，索引
  name            string
  size            number
  type            string
  lastModified    number
  source          'real' | 'virtual'
  seed            number?    虚拟文件的确定性种子
  chunkSize       number
  totalChunks     number
  received        number[]   已收分片索引（升序）
  receivedBytes   number     已收字节数，用于准确进度
  status          'uploading' | 'completed'
  createdAt       number
  updatedAt       number
  completedAt     number?

chunks    (keyPath: [sessionId, index])
  sessionId       string
  index           number
  blob            Blob
  size            number
  receivedAt      number
```

`putChunk` 在同一个 `readwrite` 事务里写 `chunks` 并更新 `sessions.received` / `receivedBytes` / `updatedAt`，保证分片与元数据一致。取消会直接删除会话与分片，不保留 `canceled` 记录。暂停只在客户端生效，不写服务端状态；服务端记录保持 `uploading`，刷新后按 `received` 对账。

所有写操作都在单个事务内完成“读取 → 校验 → 写入”，事务内每次等待的都是已发请求的微任务续体，因此并发分片请求不会出现读-改-写丢失；`completeSession` 的校验、合并与落库也在同一事务内完成，与 `cancelSession` 在重叠 scope 上天然串行。该用法已在 Chromium（Chrome / Edge）与 Firefox 现代版本验证通过；Safari 未验证，不在 v1 支持范围。

## 6. 客户端上传引擎

### 6.1 状态机

```text
空闲 ──> 准备中 ──> 上传中 ──> 已完成
                    │  ↑
                 暂停│  │继续
                    ↓  │
                  已暂停

上传中 / 已暂停 ──取消──> 已取消
```

补充状态：

- `pausing`：已发出暂停，等待在途分片中止
- `completing`：所有分片已收，正在合并
- `error`：重试耗尽、配额不足、会话丢失等

### 6.2 切片

```text
totalChunks = Math.ceil(size / chunkSize)
chunk(i)    = source.slice(i * chunkSize, Math.min((i + 1) * chunkSize, size))
```

- 使用 `Blob` 而不是 `ArrayBuffer`，避免大文件复制。
- 最后一片可能小于 `chunkSize`。
- 进度按 `receivedBytes / size` 计算，不按分片数量，避免最后一片造成进度跳变。

### 6.3 并发池

- 并发数可选 1 / 2 / 4 / 8，默认 4。
- 队列只放缺失分片；N 个 worker 循环取任务。
- 每个分片有独立的重试计数和退避计时。
- 暂停时中止所有在途请求并停止取新任务；继续时重建缺失队列。

### 6.4 重试

- 每个分片最多尝试 3 次。
- 退避：`300ms * 2^attempt + 0–100ms 抖动`。
- 重复分片（服务端返回已存在）视为成功。
- 会话不存在（404）不重试，直接进入错误态。
- 重试耗尽的分片标记为失败，其他分片继续；支持「重试失败分片」。

### 6.5 暂停 / 继续 / 取消

| 操作 | 在途分片 | 已完成分片 | 服务端会话 | UI 文案 |
|---|---|---|---|---|
| 暂停 | 中止，不计入完成 | 保留 | 保留 | 「已暂停，点击继续」 |
| 继续 | 不适用 | 保留 | 先查询再补传 | 「正在继续」 |
| 取消 | 中止 | 删除 | 删除 | 「已取消并清理」 |

暂停不是失败：`AbortError` 不进入失败集合，也不触发重试。

继续前必须调用 `GET /upload/status` 对账，不能用本地 `received` 直接续传，以服务端记录为准。

### 6.6 完成与合并

1. 队列清空后再次查询服务端状态。
2. 确认 `received.length === totalChunks`。
3. 调用 `completeSession`，服务端按 index 合并。
4. 校验合并后总大小等于文件大小。
5. 生成 `URL.createObjectURL(blob)`，提供下载链接；重新开始或清理时 revoke 旧 URL。

## 7. 断点续传

### 7.1 文件指纹

```text
fileKey = SHA-256(
  name | size | lastModified | SHA-256(头 64KB) | SHA-256(尾 64KB)
)
```

- 头尾采样比全文件哈希便宜，又能避免“同名同大小但内容不同”的误续传。
- 文件小于 128KB 时直接哈希全文件，避免头尾区间重叠。
- `crypto.subtle` 不可用时降级为 `name|size|lastModified`，并在 UI 提示。
- UI 展示 `fileKey` 前 8 位，帮助理解“服务端如何识别同一个文件”。

### 7.2 刷新后的恢复流程

1. 页面加载时调用 `listIncompleteSessions()`。
2. 若存在未完成会话，顶部显示恢复横幅：文件名、大小、已传/总数、更新时间。
3. 虚拟文件：会话中保存 `seed` 与大小，点击「恢复」重新生成完全相同的字节，查询状态后继续。
4. 真实文件：浏览器不会保留 `File` 句柄，必须重新选择原文件；指纹一致才允许续传。
5. 指纹不一致：提示「这不是同一个文件」，提供「作为新上传」或「保留旧会话」。
6. v1 限制同一 `fileKey` 最多一个未完成会话；UI 只展示最近一个未完成会话，其余可在服务端面板清理。开始新上传时提示清理旧会话。

### 7.3 分片大小变更

同一 `fileKey` 但 `chunkSize` 不同，已收分片无法复用。设计上要求重新开始会话，并在 UI 明确提示，避免“看起来在续传、实际分片错位”。

## 8. 文件源与虚拟文件

### 8.1 统一接口

```ts
interface FileSource {
  name: string;
  size: number;
  lastModified: number;
  slice(start: number, end: number): Blob;
  fingerprint(): Promise<string>;
}
```

真实文件包装 `File`；虚拟文件实现同样的接口，因此上传引擎不需要分支判断。

### 8.2 真实文件

- `<input type="file">` 选择。
- 刷新后必须重新选择；这是浏览器安全模型的正常行为，也是教学点。
- 指纹用于判断是否为同一文件。

### 8.3 虚拟文件

- 可选大小：20MB / 50MB / 100MB / 200MB，默认 50MB。
- 使用确定性 PRNG（如 `mulberry32(seed ^ chunkIndex)`）按分片生成字节，不把整个文件放进内存。
- 会话保存 `seed`，刷新后可重新生成完全相同的字节，因此无需重新选文件。
- 指纹同样由生成后的头尾采样计算，保证刷新前后一致。
- 虚拟文件命名为 `demo-<size>MB.bin`，`lastModified` 使用固定值，保证指纹稳定。
- `slice(start, end)` 只生成覆盖该范围的分片并在内存中截取，不会一次性构造整个文件。
- 200MB 主要用于演示配额边界；空间不足时按第 10 节处理。

## 9. UI 设计

沿用壳的暗/亮主题与 teal 强调色；工具页独立加载，需要自带主题变量，并与 `toolbox.theme` 同步。

### 9.1 布局

- 顶部：返回工具集（`../../index.html`，`target="_top"`）、标题、状态徽标、主题切换。
- 主列：
  1. 选择文件：真实文件 / 模拟文件，大小选择，文件元信息
  2. 参数：分片大小、并发数、模拟带宽、失败率
  3. 进度与控制：总进度、百分比、速度、ETA、已传/总分片
  4. 分片矩阵
  5. 原理速览
- 侧列：
  1. 服务端视角：会话 id、fileKey、chunkSize、received/total、IndexedDB 占用
  2. 事件日志
- 窄屏（< 900px）改为单列。

### 9.2 控制按钮

- 开始上传 / 继续
- 暂停
- 取消上传（需确认）
- 重试失败分片
- 下载合并结果
- 清理所有上传数据

按钮根据状态启用/禁用，避免非法操作。

### 9.3 分片矩阵

- 每个分片一个单元格，状态：待传、上传中、已完成、失败、暂停。
- 颜色：待传 `surface-muted`，上传中 `brand` 脉冲，完成 `success`，失败 `danger`，暂停 `warning`。
- 失败单元格可点击重试。
- 每格有 `title` 和 `aria-label`，例如「分片 12，已完成」。
- 矩阵使用 CSS Grid 自动填充；50MB/1MB 为 50 格，200MB/256KB 为 800 格，均可渲染。
- 更新时只改 class，不重建 DOM。

### 9.4 事件日志

格式：

```text
14:02:11  POST /upload/init      200   12ms
14:02:11  PUT  /upload/chunk/0   200  180ms
14:02:12  PUT  /upload/chunk/1   500  200ms  注入失败
14:02:12  PUT  /upload/chunk/1   200  180ms  重试 1
14:02:15  PAUSE                  —      —    中止 4 个在途分片
14:02:20  GET  /upload/status    200    8ms  已传 12/50
```

- 最多保留 200 条，避免内存增长。
- 级别：info / success / warn / error。
- 自动滚动可开关。

### 9.5 教学卡片

「原理速览」用 6 张短卡片解释：

1. 切片：`File.slice` 与最后一片
2. 并发：worker pool 与队列
3. 暂停：中止在途请求，已完成分片保留
4. 断点续传：服务端记录 + 刷新后对账
5. 取消：与暂停的区别，删除服务端数据
6. 重试与幂等：指数退避、重复分片不重复写入

### 9.6 恢复横幅

页面加载时若发现未完成会话，在顶部显示：

```text
发现未完成上传：demo-50MB.bin（已传 12/50，约 12MB）
[恢复上传] [删除会话]
```

## 10. 错误处理与边界

| 场景 | 处理 |
|---|---|
| IndexedDB 配额不足 | 捕获 `QuotaExceededError`，停止上传，提示减小文件/分片或清理数据 |
| IndexedDB 不可用 | 显示明确错误，不做内存降级，避免“能传但刷新丢”的误导 |
| 上传中刷新 | 在途分片丢失；恢复时按服务端记录重传 |
| 重复分片 | 服务端幂等，客户端视为成功 |
| 会话不存在 | 不重试，进入错误态，提示重新开始 |
| 合并时缺片 | 返回 409 风格错误，客户端重新对账 |
| 多标签页同时操作 | v1 只提示不要同时操作，不做跨页锁 |
| 上传中关闭页面 | `beforeunload` 提醒 |
| `crypto.subtle` 不可用 | 指纹降级，UI 提示 |
| 减少动效 | `prefers-reduced-motion` 下关闭脉冲动画 |

## 11. 验收标准

1. 50MB 虚拟文件、1MB 分片、并发 4、0% 失败：完成，下载大小正确。
2. 上传到约 40% 时暂停：在途中止，已完成分片保留；继续后日志只出现缺失分片，最终完成。
3. 上传中刷新页面：重开工具出现恢复横幅；恢复虚拟文件后从已收分片继续。
4. 真实文件刷新后重新选择同一文件可续传；同名不同内容被指纹拦截。
5. 20% 失败率：失败分片可见，自动重试；「重试失败分片」可恢复；无重复分片。
6. 取消上传：会话与分片删除，IndexedDB 占用下降，UI 复位。
7. 配额不足：给出可操作提示；清理后恢复。
8. 离线可用、主题切换正常、窄屏不溢出、减少动效生效。
9. 暂停/继续多次操作后，最终分片数与总大小正确。
10. 日志中的请求顺序、状态码、耗时与操作一致。

## 12. 接入仓库

### 12.1 registry.json

在 [registry.json](../../../registry.json) 增加条目：

```json
{
  "id": "upload-lab",
  "name": "大文件上传实验室",
  "desc": "纯前端模拟大文件分片上传：切片、并发、暂停继续、刷新续传、失败重试与合并下载。",
  "icon": "UP",
  "entry": "./tools/upload-lab/index.html",
  "version": "1.0.0",
  "size": "约 65 KB",
  "tags": ["上传", "断点续传", "IndexedDB", "并发"],
  "recommended": true,
  "assets": [
    "./tools/upload-lab/index.html",
    "./tools/upload-lab/styles.css",
    "./tools/upload-lab/mock-server.js",
    "./tools/upload-lab/uploader.js",
    "./tools/upload-lab/virtual-file.js",
    "./tools/upload-lab/app.js"
  ]
}
```

### 12.2 Service Worker

- [sw.js](../../../sw.js) 的 `VERSION` 从 `v1.3.6` 升到 `v1.4.0`（新增工具，minor +1）。
- 工具资源通过 `registry.json` 的 `assets` 按需缓存；无需改 `PRECACHE`。

### 12.3 README

- 工具表增加一行「大文件上传实验室」。
- 更新工具数量、版本徽标和变更日志。

## 13. 默认参数与预设

| 参数 | 默认值 | 可选值 |
|---|---|---|
| 文件源 | 虚拟文件 50MB | 真实文件 / 20MB / 50MB / 100MB / 200MB |
| 分片大小 | 1MB | 256KB / 1MB / 2MB / 4MB |
| 并发数 | 4 | 1 / 2 / 4 / 8 |
| 模拟带宽 | 10MB/s | 1MB/s / 5MB/s / 10MB/s / 不限速 |
| 失败率 | 0% | 0% / 5% / 20% |

预设：

- **正常**：10MB/s，0% 失败
- **弱网**：1MB/s，5% 失败
- **故障演练**：5MB/s，20% 失败

## 14. 非目标与后续

后续可选，不进入 v1：

- Service Worker 拦截 fetch 的假 HTTP 层，展示真实请求/响应与状态码
- 秒传与全量哈希去重
- 多文件上传队列
- 跨标签页协调（Web Locks / BroadcastChannel）
- 分片级校验和与断点续传的完整性校验
- 页面内自动化自检模式
- Web Worker 生成虚拟分片 + 主线程/Worker 双模式对比（见 14.1）

### 14.1 v2 待办：Web Worker 双模式对比

v1 全部在主线程执行。逐项看，真正占 JS 主线程的只有虚拟文件按片生成字节（PRNG 填充 `Uint8Array`）：`File.slice` 是零拷贝的 Blob 引用，`crypto.subtle.digest` 由浏览器原生异步执行，IndexedDB 写入也不在主线程。默认参数（1MB 分片、10MB/s、并发 4）下主线程占用很低，所以 v1 不引入 Worker。

v2 在 v1 验收通过后再实施：

- 新增 `generator.worker.js`，把虚拟文件分片生成搬进 Worker，用 `postMessage` + Transferable 或零拷贝 `Blob` 取回分片。
- 同一套 UI 增加「v1 主线程 / v2 Worker」模式切换，其余参数共享，便于同条件对比。
- 对比口径：同 `seed`、同文件大小、同分片大小、同并发、同带宽与失败率，各跑一轮，记录：
  - 生成分片总耗时
  - `PerformanceObserver` 的 long task 数量与总时长
  - 上传期间主线程帧率与掉帧（`requestAnimationFrame` 采样）
  - 整体吞吐与完成时间
- 约束：v1 必须保持 `virtual-file.js` 对外为 async 接口，v2 只替换实现，不改 `uploader.js` 与 `app.js` 的事件契约。
- 边界：Worker 只解决 CPU 生成，解决不了「刷新后没有 `File` 句柄」；续传仍走 seed 重新生成 + 服务端对账。
- 风险：4MB Blob 在 `postMessage` 上的传输开销可能抵消生成收益，需要用实测数据判断哪些参数区间值得启用 Worker。

## 15. 实现顺序建议

1. `mock-server.js` + IndexedDB + 顺序上传 + 合并下载
2. `uploader.js` 并发池 + 暂停/继续 + 失败重试
3. 刷新续传 + 文件指纹 + 恢复横幅
4. UI 打磨：分片矩阵、日志、参数、教学卡片、主题与响应式
5. registry / SW / README 接入与验收
