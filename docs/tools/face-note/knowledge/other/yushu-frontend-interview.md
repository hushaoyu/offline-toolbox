# 宇树科技前端面经索引：两轮技术面 + 编码 + 设计题

> 来源：粉丝投稿的宇树科技前端岗面经（河北，11 月 4 日）。本文不是逐字答案，而是把题目拆成知识点，标注已有文档和本次新增文档，方便按缺口复习。

## 一、一轮技术面：JS 底层 + 浏览器原理 + CSS + 网络

| # | 题目 | 对应文档 | 状态 |
| --- | --- | --- | --- |
| 1 | 事件循环完整流程、宏微任务优先级、`requestIdleCallback` 与 `queueMicrotask` 差异 | [事件循环与异步机制](../javascript/event-loop.md) | 已覆盖 |
| 2 | 原型链、`this` 绑定规则、闭包内存泄漏场景与排查 | [原型与继承](../javascript/prototype-inheritance.md) · [this 绑定](../javascript/this-binding.md) · [闭包](../javascript/closure.md) | 已覆盖 |
| 3 | Promise/A+ 规范、`async/await` 异常穿透、手写要点 | [Promise 与 async/await](../javascript/promise-async-await.md) | 已覆盖 |
| 4 | 从输入 URL 到渲染完成、渲染流水线、重排重绘、合成层优化 | [URL 到渲染](../browser/url-lifecycle.md) · [重排重绘](../browser/css-reflow-repaint.md) | 已覆盖 |
| 5 | 跨域方案对比：CORS 预检、JSONP、代理、`postMessage` 适用边界 | [跨域与 CORS](../network/cors.md) | 已覆盖 |
| 6 | 缓存策略：强缓存/协商缓存、Service Worker 离线能力 | [HTTP 缓存](../network/http-cache.md) · [打包优化](../build/build-optimization.md) | 已覆盖 |
| 7 | 大列表卡顿、虚拟列表原理、分片渲染、Web Worker 拆长任务 | [虚拟列表](../javascript/virtual-list.md) · [单线程与 Worker](../browser/javascript-single-thread.md) | 已覆盖 |
| 8 | 内存泄漏常见场景：定时器、事件监听、闭包、全局引用、DevTools 排查 | [内存管理](../javascript/memory-heap-stack.md) · [闭包](../javascript/closure.md) | 已覆盖 |
| 9 | 同源策略、XSS/CSRF 攻击类型和前端防御手段 | [XSS 防护](../network/xss-attack.md) · [CSRF 防护](../network/csrf-defense.md) | XSS 已覆盖，CSRF 本次新增 |

### 一轮复习重点

- 事件循环不要只背「宏任务先于微任务」，要能画出「执行栈 → 微任务清空 → 渲染 → 下一个宏任务」的完整流程，并解释 `requestIdleCallback` 在渲染空闲时执行、`queueMicrotask` 插入微任务队列的差异。
- 闭包和内存泄漏要能结合 DevTools 的 Memory 面板说排查步骤：堆快照对比、Allocation instrumentation、Detached DOM 搜索。
- 跨域要能说清「CORS 是服务端授权，代理是绕过浏览器同源限制，JSONP 只支持 GET，postMessage 用于窗口间通信」。
- 缓存要能区分 `Cache-Control`、`ETag`、`Last-Modified` 的优先级和刷新行为。

## 二、二轮技术面：框架源码 + 工程化 + 微前端 + 项目实战

| # | 题目 | 对应文档 | 状态 |
| --- | --- | --- | --- |
| 1 | React Fiber 架构、Diff 协调算法、`key` 为什么不能用 index | [React 核心源码](../react/react-core-source.md) | 已覆盖 |
| 2 | Hooks 规则、`useEffect` 依赖、`useMemo/useCallback` 误区、自定义 Hook 设计 | [Hooks 基础](../react/hooks-essentials.md) · [Hooks 进阶](../react/hooks-advanced.md) | 已覆盖 |
| 3 | Vue2 `Object.defineProperty` 与 Vue3 `Proxy` 差异、依赖收集触发更新 | [Vue2 vs Vue3](../vue/vue2-vs-vue3.md) · [响应式原理](../vue/reactivity-principle.md) | 已覆盖 |
| 4 | Vite/Webpack 构建原理、esbuild/Rollup 分工、分包策略、Tree-Shaking | [打包优化](../build/build-optimization.md) · [Webpack 分包](../build/webpack-chunk.md) | 已覆盖 |
| 5 | 微前端样式隔离、JS 沙箱、应用通信、qiankun/Module Federation 取舍 | [微前端架构](../architecture/micro-frontend.md) | 本次新增 |
| 6 | 前端监控体系：PV/FP/FCP/LCP、JS 错误、接口异常、上报防抖采样 | [前端监控](../architecture/frontend-monitoring.md) | 本次新增 |
| 7 | 权限方案：路由权限、按钮权限、动态菜单、Token 无感续期 | [权限设计](../architecture/permission-design.md) | 本次新增 |
| 8 | SSE 流式渲染、WebSocket 断线重连、心跳保活 | [SSE 与轮询](../network/sse-polling.md) | 已覆盖 |
| 9 | 组件库设计：受控/非受控、Props 透传、插槽、边界兼容、无障碍 | [组件模式](../react/component-patterns.md) · [Vue 插槽](../vue/slots.md) | 已覆盖 |

### 二轮复习重点

- Fiber 要能讲清「可中断的链表遍历 + 双缓存 + 优先级调度」，Diff 要能解释同层比较、类型不同直接替换、`key` 用于复用节点。用 index 做 key 在列表插入/删除时会导致状态错位和多余更新。
- Hooks 要能说出为什么不能在条件语句里调用，`useEffect` 依赖数组的闭包陷阱，以及 `useMemo/useCallback` 不是免费的性能优化。
- Vue 响应式要能对比 `defineProperty` 无法监听新增属性/数组索引，`Proxy` 能拦截更多操作，以及依赖收集的 `track/trigger` 流程。
- 构建要能区分 Vite 开发态（esbuild 预构建 + 原生 ESM）和生产态（Rollup 打包），Webpack 的 `SplitChunks`、`Tree-Shaking` 条件。
- 微前端、监控、权限是本次补齐的三个重点，面试时按「问题 → 方案 → 取舍 → 落地」回答。

## 三、编码题

| # | 题目 | 对应文档 | 状态 |
| --- | --- | --- | --- |
| 1 | 手写 Promise：状态流转、then 链式调用、异常捕获 | [Promise 与 async/await](../javascript/promise-async-await.md) | 已覆盖 |
| 2 | 手写防抖节流，区分立即执行与延迟执行场景 | [防抖与节流](../javascript/debounce-throttle.md) | 已覆盖 |
| 3 | 手写简易发布订阅，支持一次性订阅、取消订阅 | [手写发布订阅](../javascript/pub-sub.md) | 本次新增 |

### 编码题练习建议

- 手写 Promise 至少实现 `then`、链式调用、`resolvePromise` 递归处理、异常捕获和 `Promise.all`。
- 防抖节流要能写出 `immediate`/`leading`/`trailing` 参数，并说明搜索框、滚动、按钮防重复提交分别用哪种。
- 发布订阅要处理 `once` 与 `off` 的对应关系、`emit` 时复制监听器列表、单个监听器报错隔离。

## 四、设计题：机器人可视化控制台

| 需求 | 关键方案 | 对应文档 |
| --- | --- | --- |
| 3D 模型渲染 | Three.js 按需渲染、实例化、LOD、纹理压缩 | [实时控制台设计](../architecture/realtime-console-design.md) |
| 实时指令下发 | WebSocket、指令 ACK、幂等、超时重发 | 同上 |
| WebSocket 状态推送 | 心跳重连、降采样、背压、告警分流 | 同上 |
| 海量点云 | 分块、LOD、Worker 解析、Transferable、GPU 渲染 | 同上 |
| 权限隔离 | 租户/设备/操作分级、服务端鉴权、审计 | [权限设计](../architecture/permission-design.md) |
| 低性能设备降级 | 帧率检测、分级降级、2D 替代 | [实时控制台设计](../architecture/realtime-console-design.md) |
| 离线缓存 | IndexedDB、Service Worker、命令补发与冲突处理 | 同上 |

设计题回答顺序：需求拆解 → 架构分层 → 关键技术 → 难点与取舍 → 安全与可观测 → 落地顺序。不要一上来就堆技术名词。

## 五、按缺口复习的顺序

1. **微前端**：样式隔离、JS 沙箱、qiankun 与 Module Federation 的取舍。
2. **前端监控**：指标口径、错误采集、`sendBeacon` 上报、采样与聚合。
3. **权限设计**：动态路由、按钮权限、Token 无感续期与并发 401。
4. **CSRF**：SameSite、Token、双重 Cookie、Origin 校验。
5. **发布订阅**：`once`、`off`、错误隔离、内存泄漏。
6. **系统设计**：3D/点云/实时通信/降级/离线的组合表达。

已有文档覆盖的题目不要重复背，重点练习「用自己的话讲清楚取舍」。面经只是题目清单，真正拉开差距的是项目里的落地细节和排错经历。
