# 面试知识库 · Vue 专题设计

> 一句话定位：把 Vue 分类的 16 篇文章组织成一条「基础 → 原理 → 组件 → 生态 → 进阶」的系列路径，按面试考察频率排定写作优先级。
>
> 配套文档：[React 专题设计](./react-topics.md)。两专题共用一篇「Vue vs React 全景对比」作为收官篇。

---

## 1. 定位与目标读者

- **目标读者**：准备前端面试的开发者。第一轮考基础与使用，第二轮考原理与取舍
- **内容基调**：与现有文章一致——「学习理解 + 面试复述」，每篇都能提炼出可复述的知识点
- **版本基调**：以 Vue 3.x 为主，Vue 2 只作为对比视角出现在已有文章中，不再单开 Vue 2 篇目
- **形态说明**：专题不改变应用分类结构（`category` 仍是 `Vue`），专题 = 分类下的系列文章 + 排序即学习路径

## 2. 现状盘点

专题启动时 Vue 分类 7 篇，覆盖「版本对比、响应式、通信、复用、组合式 API、异步更新、框架对比」：

| 文档 | 难度 | 标签 |
|------|------|------|
| [Vue2 与 Vue3 的区别](../../tools/face-note/index.html#/docs/Vue/vue2-vs-vue3) | 中等 | vue2, vue3, comparison |
| [Vue3 响应式原理](../../tools/face-note/index.html#/docs/Vue/reactivity-principle) | 高 | reactivity, proxy, effect |
| [Vue 组件间通信](../../tools/face-note/index.html#/docs/Vue/component-communication) | 中等 | component, communication, props |
| [Vue Mixins 的使用与替代方案](../../tools/face-note/index.html#/docs/Vue/vue-mixins) | 中等 | mixins, composition, reuse |
| [组合式 API 完全指南](../../tools/face-note/index.html#/docs/Vue/composition-api) | 中等 | vue3, composition-api, ref, reactive, watch |
| [nextTick 与异步更新队列](../../tools/face-note/index.html#/docs/Vue/next-tick) | 中等 | vue3, nexttick, microtask, scheduler |
| [Vue vs React 全景对比](../../tools/face-note/index.html#/docs/Vue/vue-vs-react) | 高 | vue, react, comparison, reactivity, framework |

**缺口（已补齐）**：模板语法高频题、编译优化与 Diff、插槽与 keep-alive、Router / Pinia、性能优化与 SSR 共 9 篇已于 2026-12-09 全部完成，Vue 分类现为 16 篇。

## 3. 专题结构与学习路径

```
Vue 专题（16 篇，已全部完成）
├── 模块一 · 基础必答          面试第一轮，先答对再答深
├── 模块二 · 响应式与渲染原理   深度考点，区分「用过」和「理解」
├── 模块三 · 组件体系           日常开发与场景题的交集
├── 模块四 · 生态与工程化       Router / Pinia，项目经验的支撑
└── 模块五 · 性能与进阶         性能优化、SSR、Vue vs React 收官
```

阅读路径即模块顺序：先过基础必答（能答对），再啃原理（能答深），生态与进阶结合项目讲（能落地）。

## 4. 文章清单与优先级

优先级含义：**P0** 高频必答，建议最先写；**P1** 原理深潜，区分度考点；**P2** 进阶拓展，有余力再写。

### 模块一 · 基础必答

| 编号 | 文档 | 难度 | 优先级 | 状态 |
|------|------|------|--------|------|
| V1 | Vue2 与 Vue3 的区别：从响应式到组件设计的全景对比 | 中等 | — | 已有 |
| V2 | 组合式 API 完全指南：ref/reactive/computed/watch 与生命周期 | 中等 | P0 | 已有 |
| V3 | 模板语法高频考点：v-if/v-show、v-model、key 与列表渲染 | 简单 | P0 | 已有 |

### 模块二 · 响应式与渲染原理

| 编号 | 文档 | 难度 | 优先级 | 状态 |
|------|------|------|--------|------|
| V4 | Vue3 响应式原理：Proxy、effect 与依赖收集 | 高 | — | 已有 |
| V5 | nextTick 与异步更新队列：从批量更新到微任务 | 中等 | P0 | 已有 |
| V6 | Vue3 编译优化：静态提升、PatchFlags 与 Block Tree | 高 | P1 | 已有 |
| V7 | Vue 的 Diff 算法与虚拟 DOM：最长递增子序列的工程取舍 | 高 | P1 | 已有 |

### 模块三 · 组件体系

| 编号 | 文档 | 难度 | 优先级 | 状态 |
|------|------|------|--------|------|
| V8 | Vue 组件间通信：props/emit 到 provide/inject 的选型 | 中等 | — | 已有 |
| V9 | 插槽与内容分发：默认、具名与作用域插槽 | 中等 | P1 | 已有 |
| V10 | keep-alive 与动态组件：缓存原理、激活钩子与应用场景 | 中等 | P1 | 已有 |
| V11 | Vue Mixins 的使用与替代方案：组合式 API 的复用演进 | 中等 | — | 已有 |

### 模块四 · 生态与工程化

| 编号 | 文档 | 难度 | 优先级 | 状态 |
|------|------|------|--------|------|
| V12 | Vue Router 4：路由模式、导航守卫与权限控制实战 | 中等 | P0 | 已有 |
| V13 | Pinia 状态管理：设计思想、与 Vuex 对比、源码浅析 | 中等 | P0 | 已有 |

### 模块五 · 性能与进阶

| 编号 | 文档 | 难度 | 优先级 | 状态 |
|------|------|------|--------|------|
| V14 | Vue 性能优化清单：从响应式开销到打包体积 | 中等 | P1 | 已有 |
| V15 | Vue SSR 原理与 Nuxt：同构渲染与水合策略 | 高 | P2 | 已有 |
| V16 | Vue vs React 全景对比：响应式模型、更新粒度与工程哲学 | 高 | P1 | 已有（含 3 张 ASCII 流程图）|

## 5. 写作大纲

每篇按「要回答的面试题 → 章节大纲 → 面试可讲点」组织，写作时展开为正文。

### V2 组合式 API 完全指南：ref/reactive/computed/watch 与生命周期

- **要回答的面试题**：ref 和 reactive 怎么选？为什么 ref 要 `.value`？computed 和 watch 的区别？watchEffect 什么时候用？组合式 API 生命周期怎么写？
- **章节大纲**：
  1. Options API vs Composition API：为什么 Vue 3 要换组织方式（逻辑聚合、复用、TS 友好）
  2. 响应式基础：ref / reactive / shallowRef / toRef / toRefs 的语义与选型
  3. 派生与侦听：computed（缓存）vs watch（副作用）vs watchEffect（立即执行自动收集）
  4. 生命周期对照表：Vue2 / Vue3 钩子映射，setup 的执行时机（beforeCreate 之前）
  5. 逻辑复用实战：把一个 mixin 重构成 composable（与 V11 呼应）
- **面试可讲点**：ref 装箱的必要性——基本类型值无法被 Proxy 代理；watch 与 watchEffect 的依赖收集方式差异

### V3 模板语法高频考点：v-if/v-show、v-model、key 与列表渲染

- **要回答的面试题**：v-if 和 v-show 的区别与场景？v-model 的原理（Vue2 vs Vue3）？key 为什么不能用 index？v-for 为什么避免和 v-if 同标签？
- **章节大纲**：
  1. 条件渲染：v-if（真实增删）vs v-show（display 切换），编译产物对比
  2. v-model 原理：编译成 `value + @input`（Vue2）/ `modelValue + update:modelValue`（Vue3），组件上多 v-model
  3. 列表渲染与 key：key 在 diff 中的角色，index 作 key 的复用陷阱
  4. 修饰符速查：.lazy / .number / .trim、事件修饰符（.stop/.prevent/.self/.once）
- **面试可讲点**：v-model 是语法糖，本质是 props + emit 的约定；key 的「就地复用」是性能优化也是状态残留的来源

### V5 nextTick 与异步更新队列：从批量更新到微任务

- **要回答的面试题**：为什么修改数据后 DOM 不会立即更新？nextTick 的实现原理？Vue 是怎么合并多次赋值的？
- **章节大纲**：
  1. 异步更新队列的动机：同一 tick 内多次修改只渲染一次（去重 + 批量）
  2. 调度器实现：watcher queue + 去重 flag + 按 id 排序（保证父先于子）
  3. nextTick 与微任务：Promise.then 为主，降级链路回顾（Vue2: Promise → MutationObserver → setImmediate → setTimeout）
  4. 使用场景：DOM 更新后读尺寸、配合 transition、测试断言
- **面试可讲点**：nextTick 本质是「把回调排进微任务队列，排在渲染 flush 之后」；Vue3 里就是一层 Promise.then

### V6 Vue3 编译优化：静态提升、PatchFlags 与 Block Tree

- **要回答的面试题**：Vue3 编译期做了哪些优化？静态提升解决什么问题？PatchFlags 是怎么加速 diff 的？
- **章节大纲**：
  1. 优化动机：Vue2 全量比对 vnode 树，静态内容白白走一遍 diff
  2. 静态提升（hoistStatic）与预字符串化：静态节点提到 render 外、连续静态合并成字符串
  3. PatchFlags：编译期标注「哪些属性/结构可能变」，diff 只看动态部分
  4. Block Tree：动态节点按层级收集成扁平数组，diff 从「递归比树」变成「遍历数组」
  5. cacheHandler 与事件缓存：避免内联函数导致子组件无效更新
- **面试可讲点**：Vue 的更新粒度是「组件级 + 编译期标注的节点级」，比 React 的「组件级重渲染」定位更精准；这是模板 vs JSX 的核心差异（模板可静态分析）

### V7 Vue 的 Diff 算法与虚拟 DOM：最长递增子序列的工程取舍

- **要回答的面试题**：Vue 的 diff 和 React 的 diff 有什么区别？双端对比怎么工作？最长递增子序列用来做什么？
- **章节大纲**：
  1. 虚拟 DOM 的定位：声明式与性能之间的中间层，为什么「不可能每次都最优，但可预测」
  2. Vue2 双端对比：头头、尾尾、头尾、尾头四步走 + keyMap 兜底
  3. Vue3 快速 diff：预处理头尾相同节点 → 中间乱序部分 → 最长递增子序列（LIS）标定「不用动的节点」
  4. LIS 的意义：移动次数最少化，O(n log n) 求解
  5. 与 React diff 的对比：React 单向从左到右、只支持头尾移动，靠 key 提示复用
- **面试可讲点**：快速 diff 的三段式（同步头 → 同步尾 → 乱序区 LIS）；key 的本质是把「猜测」变成「确认」

### V9 插槽与内容分发：默认、具名与作用域插槽

- **要回答的面试题**：作用域插槽解决什么问题？Vue3 中 slot 的编译产物是什么？具名插槽怎么用？
- **章节大纲**：
  1. 内容分发模型：父组件决定内容、子组件决定位置
  2. 三类插槽：默认 / 具名（#name）/ 作用域插槽（子传数据回父）
  3. 编译视角：插槽内容编译成函数，由子组件调用——「数据在谁手里，作用域就在谁那里」
  4. 典型场景：列表项模板（表格、树）、无头组件的渲染自由度
  5. Vue2 与 Vue3 的实现差异：$scopedSlots 合并进 $slots
- **面试可讲点**：作用域插槽 = 传「渲染函数」而不是传「数据」；这是理解 Headless 组件的基础

### V10 keep-alive 与动态组件：缓存原理、激活钩子与应用场景

- **要回答的面试题**：keep-alive 的实现原理？activated/deactivated 什么时候触发？include/exclude 怎么匹配？缓存怎么淘汰？
- **章节大纲**：
  1. 场景：tab 切换、列表→详情返回不丢状态、路由页缓存
  2. 实现原理：缓存 vnode 的 key → componentInstance 映射，命中则直接复用
  3. LRU 淘汰：max 上限与最久未访问淘汰策略
  4. include / exclude / max 的匹配规则（组件 name）
  5. 生命周期变化：activated / deactivated 与 onMounted 的关系
- **面试可讲点**：keep-alive 是「以空间换状态」的组件级缓存；配合路由 meta 做按需缓存是常见工程题

### V12 Vue Router 4：路由模式、导航守卫与权限控制实战

- **要回答的面试题**：hash 和 history 模式的区别（含 404 问题）？导航守卫的执行顺序？怎么做登录权限控制？路由懒加载原理？
- **章节大纲**：
  1. 两种模式：hash（`#`，不发请求）vs history（pushState + 服务端回退配置）
  2. 导航解析流程：beforeRouteLeave → 全局 beforeEach → beforeRouteUpdate → beforeEnter → beforeRouteEnter → afterEach
  3. 权限方案：登录态校验 + 动态 addRoute + 404 兜底（Vue Router 4 中 `*` 改为 `/:pathMatch(.*)*`）
  4. 路由懒加载：`() => import()` 与构建分包（与 Vite/webpack chunk 对应）
  5. 常见坑：params 刷新丢失、keep-alive 联动、嵌套路由的视图命名
- **面试可讲点**：history 模式刷新 404 的根因是「URL 直接命中了服务器不存在的路径」，解法是服务端 rewrite 到 index.html

### V13 Pinia 状态管理：设计思想、与 Vuex 对比、源码浅析

- **要回答的面试题**：Pinia 为什么取代 Vuex？没有 mutation 意味着什么？Pinia 怎么实现响应式与持久化？模块化怎么做？
- **章节大纲**：
  1. 状态管理的定位：跨组件共享状态的单一数据源，什么规模才需要
  2. Pinia vs Vuex：去 mutation、天然 TS 推断、无嵌套模块、支持组合式写法
  3. 核心 API：defineStore（setup 风格 vs options 风格）、state/getters/actions
  4. 源码浅析：activePinia 容器、useStore 闭包、内部基于 `reactive` + `computed`
  5. 工程实践：持久化插件、store 间引用、devtools 与 SSR 兼容
- **面试可讲点**：Pinia 的 store 就是一个 reactive 对象的封装，actions 直接改 state 也能触发更新——「去 mutation」是简化而不是破坏约束

### V14 Vue 性能优化清单：从响应式开销到打包体积

- **要回答的面试题**：Vue 项目怎么做性能优化？大数据列表怎么处理？首屏怎么压？
- **章节大纲**：
  1. 渲染层：v-memo / shallowRef / markRaw 减少无谓追踪，合理拆组件降低更新范围
  2. 列表与长任务：虚拟列表（呼应 JS 分类已有文章）、Web Worker 分摊计算
  3. 加载层：路由懒加载、组件异步加载、keep-alive 取舍
  4. 打包层：按需引入组件库、tree-shaking、chunk 拆分与预加载
  5. 量化手段：Lighthouse、Performance 面板、bundle 分析
- **面试可讲点**：讲优化要有「定位 → 手段 → 量化收益」闭环，避免背清单

### V15 Vue SSR 原理与 Nuxt：同构渲染与水合策略

- **要回答的面试题**：SSR 解决什么问题？SSR 和 CSR 的取舍？什么是水合（hydration）？Nuxt 相对裸 SSR 提供了什么？
- **章节大纲**：
  1. CSR / SSR / SSG / ISR 全景：首屏、SEO、服务器成本的三角权衡
  2. SSR 核心链路：服务端 `renderToString` → 下发 HTML → 客户端水合接管
  3. 同构约束：生命周期裁剪、window 守卫、双端数据预取（asyncData / useAsyncData）
  4. Nuxt 3：文件路由、自动导入、Nitro 服务引擎
  5. 边界场景：流式渲染、岛屿架构趋势
- **面试可讲点**：SSR 的本质是「把首屏渲染成本从客户端移到服务端」，代价是服务器负载与心智复杂度

### V16 Vue vs React 全景对比：响应式模型、更新粒度与工程哲学

- **要回答的面试题**：Vue 和 React 的核心差异？各自的响应式怎么实现？模板和 JSX 怎么选？怎么给项目选框架？
- **章节大纲**：
  1. 响应式模型：依赖收集（Vue）vs 重渲染 + 协调（React），不可变 vs 可变
  2. 更新粒度：Vue 编译期标注精准更新 vs React 组件级重渲染 + memo 优化
  3. 表达层：模板（受限但可静态分析）vs JSX（自由但要运行时提示）
  4. 工程生态：路由、状态、SSR 方案的对照表
  5. 选型框架论：团队背景、生态需求、招聘市场——结论服务于业务
- **面试可讲点**：这题考察的是「体系化对比 + 中立取舍」，避免踩一捧一；所有对比都要落到运行时行为差异上

## 6. 写作规范

### front-matter 模板

```markdown
---
title: "组合式 API 完全指南：ref/reactive/computed/watch 与生命周期"
category: "Vue"
tags: ["vue3", "composition-api", "ref", "reactive", "watch"]
difficulty: "中等"
---

# 正文……
```

- `difficulty` 取值：`简单 / 中等 / 高`（与现有映射 easy/medium/hard 一致）
- `tags` 用英文小写，逗号分隔，覆盖高频搜索词

### 正文结构模板（与知识库已有文章对齐）

1. 开头一段「面试定位」：这篇适合答哪类题、区分度在哪
2. 目录（编号章节）
3. 正文：问题 → 机制 → 代码 → 取舍，代码示例标注版本可运行
4. 结尾「面试可讲点」：3–6 条可复述的「问题 → 方案 → 取舍」

### 文件命名

`knowledgeBase/Vue/<kebab-case>.md`，与清单编号对应：

| 编号 | 文件名 |
|------|--------|
| V2 | composition-api.md |
| V3 | template-syntax.md |
| V5 | next-tick.md |
| V6 | compile-optimization.md |
| V7 | diff-algorithm.md |
| V9 | slots.md |
| V10 | keep-alive.md |
| V12 | vue-router.md |
| V13 | pinia.md |
| V14 | performance.md |
| V15 | ssr-nuxt.md |
| V16 | vue-vs-react.md |

## 7. 登记与发布

- **源码位置**：faceNote 仓库 `knowledgeBase/Vue/`（本地 `E:\personal\fy\app\faceNote`，https://github.com/hushaoyu/faceNote ）
- **目录登记**：在 `knowledgeBase/index.md` 的 `### Vue` 小节追加表格行；模块标题用 `#### ` 前缀分组（解析器只认 `###`，不会破坏分类解析），例如：

```markdown
#### 模块一 · 基础必答

| [组合式 API 完全指南](../../tools/face-note/index.html#/docs/Vue/composition-api) | 中等 | vue3, composition-api, ref, reactive, watch |
| [模板语法高频考点](../../tools/face-note/index.html#/docs/Vue/template-syntax) | 简单 | v-if, v-show, v-model, key |
```

- **发布流程**：`npm run build` → 把 `dist/` 覆盖到 `tools/face-note/` → 递增 [registry.json](../../../registry.json) 里 face-note 的 `version` → 首页点「更新」验证
