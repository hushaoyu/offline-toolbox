# 面试知识库 · React 专题设计

> 一句话定位：把 React 分类及关联生态（Next.js）的文章组织成「基础 → 原理 → 状态与数据流 → 生态 → SSR → 对比收官」的系列路径，覆盖 Hooks 使用层、并发特性、状态选型与组件设计。
>
> 配套文档：[Vue 专题设计](./vue-topics.md)。两专题共用一篇「Vue vs React 全景对比」作为收官篇。

---

## 1. 定位与目标读者

- **目标读者**：准备前端面试的开发者，React 方向需能讲出 Fiber 与 Hooks 原理，并说清并发特性
- **内容基调**：与知识库已有文章一致——「学习理解 + 面试复述」，每篇提炼可复述的知识点
- **版本基调**：以 React 18/19 为主，class 组件只作对比提及（生命周期对应、遗留代码维护）
- **形态说明**：专题不改变应用分类结构，React 系文章 `category` 为 `React`，Next.js 两篇保持独立分类、以关联条目纳入专题

## 2. 现状盘点

React 及关联分类现有内容：

| 文档 | 分类 | 难度 | 备注 |
|------|------|------|------|
| [React 源码核心（Fiber、Diff、响应式原理、Hooks）](../../tools/face-note/index.html#/docs/React/react-core-source) | React | 高 | 已覆盖原理层 |
| [shadcn/ui 完全指南](../../tools/face-note/index.html#/docs/React/shadcn-ui-guide) | React | 中等 | 组件库与设计系统 |
| [Hooks 使用全解](../../tools/face-note/index.html#/docs/React/hooks-essentials) | React | 中等 | 使用层与心智模型 |
| [客户端状态管理选型](../../tools/face-note/index.html#/docs/React/state-management) | React | 中等 | Context/RTK/Zustand/Jotai |
| React 19 学习路线 | React | 中等 | 已补登至 index.md |
| [Next.js App Router 完全指南：路由篇](../../tools/face-note/index.html#/docs/Next.js/nextjs-app-router) | Next.js | 中等 | 专题关联条目 |
| [Next.js App Router 完全指南：渲染篇](../../tools/face-note/index.html#/docs/Next.js/nextjs-rendering) | Next.js | 中等 | 专题关联条目 |

**缺口（已补齐）**：React 18/19 并发特性、服务端状态（React Query / SWR）、Router、组件设计模式、基础模型篇共 6 篇已于 2026-12-09 全部完成，React 分类现为 11 篇。

## 3. 专题结构与学习路径

```
React 专题（14 条 = 已有 11 + Next.js 关联 2 + 共用收官 1）
├── 模块一 · 基础必答          JSX/组件模型、Hooks 使用层
├── 模块二 · 原理深潜          Fiber/Diff/Hooks 源码、并发特性
├── 模块三 · 状态与数据流      客户端状态选型、服务端状态缓存
├── 模块四 · 生态与工程        Router、组件设计模式、shadcn/ui
├── 模块五 · SSR 与全栈        Next.js App Router 两篇
└── 模块六 · 收官              Vue vs React 全景对比（共用）
```

阅读路径：先用 Hooks 使用层补齐「会用」，再进 Fiber 与并发特性讲「理解」，状态选型结合项目讲「取舍」，Next.js 与对比篇做全栈视角收束。

## 4. 文章清单与优先级

优先级含义：**P0** 高频必答，建议最先写；**P1** 原理与选型深潜；**P2** 进阶拓展。

### 模块一 · 基础必答

| 编号 | 文档 | 难度 | 优先级 | 状态 |
|------|------|------|--------|------|
| R1 | React 基础模型：JSX、虚拟 DOM 与组件设计 | 简单 | P0 | 已有 |
| R2 | Hooks 使用全解：useState/useEffect 与副作用管理 | 中等 | P0 | 已有 |
| R3 | Hooks 进阶：useMemo/useCallback/useRef 与自定义 Hooks | 中等 | P0 | 已有 |

### 模块二 · 原理深潜

| 编号 | 文档 | 难度 | 优先级 | 状态 |
|------|------|------|--------|------|
| R4 | React 源码核心：Fiber、Diff、响应式原理与 Hooks 实现 | 高 | — | 已有 |
| R5 | React 18/19 并发特性：并发渲染、自动批处理与 useTransition | 高 | P1 | 已有 |

### 模块三 · 状态与数据流

| 编号 | 文档 | 难度 | 优先级 | 状态 |
|------|------|------|--------|------|
| R6 | 客户端状态管理选型：Context、Redux Toolkit、Zustand 与 Jotai | 中等 | P0 | 已有 |
| R7 | 服务端状态管理：React Query/SWR 与请求缓存设计 | 中等 | P1 | 已有 |

### 模块四 · 生态与工程

| 编号 | 文档 | 难度 | 优先级 | 状态 |
|------|------|------|--------|------|
| R8 | React Router v6/7：路由设计与数据加载 | 中等 | P2 | 已有 |
| R9 | React 组件设计模式：受控/非受控、组合与 Headless | 中等 | P1 | 已有 |
| R10 | shadcn/ui 完全指南：设计理念与工程实践 | 中等 | — | 已有 |
| R11 | React 19 学习路线 | — | — | 已有（补登目录）|

### 模块五 · SSR 与全栈（Next.js 关联）

| 编号 | 文档 | 难度 | 优先级 | 状态 |
|------|------|------|--------|------|
| R12 | Next.js App Router 完全指南：路由篇 | 中等 | — | 已有（Next.js 分类）|
| R13 | Next.js App Router 完全指南：渲染篇 | 中等 | — | 已有（Next.js 分类）|

### 模块六 · 收官

| 编号 | 文档 | 难度 | 优先级 | 状态 |
|------|------|------|--------|------|
| R14 | Vue vs React 全景对比：响应式模型、更新粒度与工程哲学 | 高 | P1 | 共用 V16（归档于 Vue 分类，见 [Vue 专题](./vue-topics.md)）|

## 5. 写作大纲

### R1 React 基础模型：JSX、虚拟 DOM 与组件设计

- **要回答的面试题**：JSX 是什么、和 HTML 的区别？虚拟 DOM 解决什么问题？函数组件和 class 组件的区别？props 单向数据流意味着什么？
- **章节大纲**：
  1. JSX 编译产物：`React.createElement` / `jsx-runtime`，babel/swc 的角色；JSX 不是模板——它就是 JS 表达式
  2. 虚拟 DOM 与协调：为什么需要中间层，与 Vue 虚拟 DOM 的定位差异
  3. 函数组件模型：UI = f(state)，props 只读、状态提升、组合优于继承
  4. 渲染流程初览：render → reconcile → commit（为 R4 铺垫）
  5. 与 class 组件对照：生命周期映射到 Hooks 的对应关系表
- **面试可讲点**：JSX 是语法糖不是模板引擎；组件即函数的抽象让 React 的所有上层特性（并发、RSC）都围绕「渲染函数可中断、可重复」展开

### R2 Hooks 使用全解：useState/useEffect 与副作用管理

- **要回答的面试题**：为什么不能在 if 里写 Hooks？useEffect 的执行时机与清理函数？依赖数组怎么写？setState 是同步还是异步？
- **章节大纲**：
  1. Hooks 规则的本质：链式调用按顺序索引（呼应 R4 的 Hooks 实现），linter 的作用
  2. useState：批处理、函数式更新（setState(prev => …)）的必要性、闭包陷阱（stale closure）
  3. useEffect：渲染后异步执行 vs useLayoutEffect 渲染前同步、清理函数、依赖数组的语义（不是生命周期）
  4. 数据请求在 useEffect 中的竞态处理：ignore flag / AbortController
  5. 自定义 Hooks 抽象副作用的模式
- **面试可讲点**：useEffect 的心智模型是「与外部系统同步」，不是「替代生命周期」；闭包陷阱是 stale state 的第一来源

### R3 Hooks 进阶：useMemo/useCallback/useRef 与自定义 Hooks

- **要回答的面试题**：useMemo 和 useCallback 的区别？useRef 能做什么？受控组件怎么实现？useReducer 什么时候用？
- **章节大纲**：
  1. 记忆化三兄弟：useMemo（缓存计算值）、useCallback（缓存函数引用）、React.memo（缓存组件）的配合与滥用代价
  2. useRef：DOM 引用 + 可变容器（不触发重渲染）两种用途；ref 转发 forwardRef
  3. 受控与非受控：value + onChange 与 defaultValue + ref（与 R9 呼应）
  4. useReducer 与 useTransition/useDeferredValue 初识
  5. 自定义 Hooks 设计原则：单一职责、返回元组还是对象、抽取边界
- **面试可讲点**：useCallback 的真实收益是「引用稳定 → 子组件 memo 生效」，脱离 memo 缓存只是白费；useRef 改值不重渲染是性能优化也是数据一致性风险点

### R5 React 18/19 并发特性：并发渲染、自动批处理与 useTransition

- **要回答的面试题**：什么是并发渲染？为什么需要可中断渲染？useTransition 和 useDeferredValue 的区别？React 19 有哪些新特性？
- **章节大纲**：
  1. 并发动机：大组件树渲染阻塞输入，可中断/可恢复渲染是 Fiber 的最终目的（呼应 R4）
  2. 自动批处理：18 起跨 Promise/事件回调的 setState 合并
  3. 过渡更新：useTransition（isPending + startTransition）与 useDeferredValue 的语义差异
  4. Suspense 的两种用途：数据获取与代码分割；错误边界配合
  5. React 19：Actions、useActionState、useOptimistic、use()、Server Components 与 use client 指令
- **面试可讲点**：并发特性的落地口诀是「紧急 vs 非紧急」的优先级分层；讲 React 19 要能落到 RSC 与 Actions 的数据流简化上

### R6 客户端状态管理选型：Context、Redux Toolkit、Zustand 与 Jotai

- **要回答的面试题**：Context 为什么会引起大面积重渲染？Redux 的三大原则？Zustand 为什么火？怎么给项目选状态管理？
- **章节大纲**：
  1. 客户端状态 vs 服务端状态的划分（与 R7 呼应）：先分类再选型
  2. Context：定位是依赖注入与低频全局值，不是通用状态管理；性能陷阱分析
  3. Redux Toolkit：单一 store、不可变更新（immer）、slice、中间件与 devtools；样板代码的得失
  4. Zustand：外部 store + selector 订阅、最小重渲染；Jotai：原子化状态与派生
  5. 选型决策树：规模、团队熟悉度、中间件需求、TS 体验
- **面试可讲点**：状态管理的本质分歧是「更新通知的粒度」——store 级（Redux）vs selector 级（Zustand）vs 原子级（Jotai）；与 Vue 的响应式对比可引出 V16

### R7 服务端状态管理：React Query/SWR 与请求缓存设计

- **要回答的面试题**：为什么要区分服务端状态？React Query 解决了 useEffect 请求的哪些问题？缓存失效怎么做？乐观更新怎么实现？
- **章节大纲**：
  1. useEffect 手动请求的痛点：竞态、无缓存、无重试、无失效策略
  2. TanStack Query 核心：queryKey、staleTime vs cacheTime（gcTime）、invalidation 模型
  3. SWR：stale-while-revalidate 策略与轻量取舍
  4. 变更处理：useMutation、乐观更新、错误回滚
  5. 与 RSC/Actions 的关系：React 19 时代服务端状态是否被框架接管
- **面试可讲点**：把「请求」从副作用提升为「可缓存的状态」是这道题的核心洞察；讲乐观更新要能说出回滚路径

### R8 React Router v6/7：路由设计与数据加载

- **要回答的面试题**：v6 相对 v5 的变化？嵌套路由和 Outlet？loader/action 是什么？和 Next.js 的文件路由怎么取舍？
- **章节大纲**：
  1. v6 设计变化：嵌套路由 + Outlet、相对链接、useNavigate、路由表对象化
  2. 数据 API：loader / action / useLoaderData 与表单提交（Remix 血统）
  3. 懒加载与代码分割：lazy route
  4. SPA 路由 vs Next.js 文件路由的边界（与 R12 呼应）
- **面试可讲点**：Router 的问题从来不是跳转，而是「数据与 URL 的同步」——loader 模式把数据获取前置到导航期

### R9 React 组件设计模式：受控/非受控、组合与 Headless

- **要回答的面试题**：受控和非受控组件怎么选？children 与 render props？什么是 Headless 组件？antd 和 shadcn/ui 的设计差异？
- **章节大纲**：
  1. 组件 API 设计的第一题：受控（value/onChange）vs 非受控（defaultValue/ref），混合受控
  2. 组合模式：children 插槽化、props 透传与扩展点设计
  3. render props 与自定义 Hooks 的等价性（Hooks 时代 render props 的定位）
  4. Headless 模式：行为与 UI 分离（TanStack Table、react-hook-form），与 shadcn/ui 的源码直出模式（呼应 R10）
  5. 组件库对比：antd（成品 + 样式定制成本）vs shadcn/ui（复制源码 + Tailwind）
- **面试可讲点**：Headless 的本质是「控制权反转」——逻辑库化、渲染自由化；这道题最能体现组件设计经验

## 6. 写作规范

### front-matter 模板

```markdown
---
title: "Hooks 使用全解：useState/useEffect 与副作用管理"
category: "React"
tags: ["react", "hooks", "usestate", "useeffect"]
difficulty: "中等"
---

# 正文……
```

- `difficulty` 取值：`简单 / 中等 / 高`
- `tags` 用英文小写，覆盖高频搜索词（如 `fiber`、`concurrent`、`zustand`）

### 正文结构模板（与知识库已有文章对齐）

1. 开头一段「面试定位」：这篇适合答哪类题、区分度在哪
2. 目录（编号章节）
3. 正文：问题 → 机制 → 代码 → 取舍，代码示例标注 React 版本可运行
4. 结尾「面试可讲点」：3–6 条可复述的「问题 → 方案 → 取舍」

### 文件命名

`knowledgeBase/React/<kebab-case>.md`，与清单编号对应：

| 编号 | 文件名 |
|------|--------|
| R1 | react-basics.md |
| R2 | hooks-essentials.md |
| R3 | hooks-advanced.md |
| R5 | concurrent-features.md |
| R6 | state-management.md |
| R7 | server-state.md |
| R8 | react-router.md |
| R9 | component-patterns.md |

## 7. 登记与发布

- **源码位置**：faceNote 仓库 `knowledgeBase/React/`（本地 `E:\personal\fy\app\faceNote`，https://github.com/hushaoyu/faceNote ）
- **目录登记**：在 `knowledgeBase/index.md` 的 `### React` 小节追加表格行；模块标题用 `#### ` 前缀分组（解析器只认 `###`，不会破坏分类解析），例如：

```markdown
#### 模块一 · 基础必答

| [React 基础模型](../../tools/face-note/index.html#/docs/React/react-basics) | 简单 | react, jsx, virtual-dom, components |
| [Hooks 使用全解](../../tools/face-note/index.html#/docs/React/hooks-essentials) | 中等 | react, hooks, usestate, useeffect |
```

- **补登任务**：`React/react-study-plan.md` 已补登进 index.md 的 React 表格（此前产物有 chunk 但目录遗漏）
- **发布流程**：`npm run build` → 把 `dist/` 覆盖到 `tools/face-note/` → 递增 [registry.json](../../../registry.json) 里 face-note 的 `version` → 首页点「更新」验证
