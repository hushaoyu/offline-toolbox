const t=`---
title: "客户端状态管理选型：Context、Redux Toolkit、Zustand 与 Jotai"
category: "React"
tags: ["react", "state-management", "redux", "zustand", "context", "jotai"]
difficulty: "中等"
---

# 客户端状态管理选型：Context、Redux Toolkit、Zustand 与 Jotai

> **本文目标**：把「状态放哪、用什么管」讲成一套可落地的判断流程——先区分客户端状态与服务端状态，再逐一拆解 Context、Redux Toolkit、Zustand、Jotai 的机制、真实代码与代价，最后给出一棵能直接用于项目的决策树。  
> **面试定位**：React 中高级面试的必问题。面试官真正想听的不是「Zustand 比 Redux 轻」，而是你为什么在某个团队、某个规模下做了这个取舍，以及能否说清楚重渲染到底从哪来。

---

## 目录

1. [先分类再选型：客户端状态 vs 服务端状态](#一先分类再选型客户端状态vs服务端状态)
2. [Context：依赖注入，而不是通用状态管理](#二context依赖注入而不是通用状态管理)
3. [Redux Toolkit：用约束换取可预测性](#三reduxtoolkit用约束换取可预测性)
4. [Zustand：外部 store 与 selector 订阅](#四zustand外部store与selector订阅)
5. [Jotai：原子化与派生状态](#五jotai原子化与派生状态)
6. [选型决策树](#六选型决策树)
7. [常见面试追问](#七常见面试追问)

---

## 一、先分类再选型：客户端状态 vs 服务端状态

### 1.1 三种状态，三种归宿

大多数「状态管理选型」的争论，其实源于没有先把状态分类。React 应用里的状态大致分三类：

| 类型 | 例子 | 归属 | 典型工具 |
|------|------|------|---------|
| 组件局部状态 | 输入框内容、弹窗开关、hover | 最近的组件 | \`useState\` / \`useReducer\` |
| 客户端全局状态 | 主题、i18n、登录用户、购物车、编辑器草稿 | 应用自身 | Context、Redux Toolkit、Zustand、Jotai |
| 服务端状态 | 列表数据、详情、分页、缓存、请求状态 | 服务端 | TanStack Query / SWR |

服务端状态本质是「别人家数据的本地缓存」，它需要的是缓存失效、重试、轮询、乐观更新、请求去重——这些不在本文范围内，交给 TanStack Query 一类方案即可，不要硬塞进 Redux。

### 1.2 判断标准：谁拥有这份数据

一句话判断：**这份数据的「真相」在谁手里？**

\`\`\`tsx
// 真相在浏览器里 → 客户端状态：用 Context / Zustand / RTK / Jotai
const [theme, setTheme] = useState<'light' | 'dark'>('light')

// 真相在服务器 → 服务端状态：不要手写 loading/error，交给查询库
const { data, isPending, error } = useQuery({
  queryKey: ['todos'],
  queryFn: () => fetch('/api/todos').then((r) => r.json()),
})
\`\`\`

剩下三件事才是状态管理库要解决的：**跨组件共享**、**跨页面存活**、**变更需要被追踪与调试**。如果一个状态只在一个子树里用，\`useState\` + props 就够了，引入任何库都是负债。

### 1.3 最常见的误判

把「当前弹窗是否打开」「某个表单的草稿」放进全局 store，是最典型的过度设计。判断标准只有一条：**是否存在第二个互不相干的模块需要读写它？** 没有就留在组件里。全局 store 每多一个字段，就多一份「谁在什么时候改它」的认知成本，而这种成本在小项目里往往比性能问题更致命。

---

## 二、Context：依赖注入，而不是通用状态管理

### 2.1 它的正确定位

Context 解决的是「**跨层级传值**」，不是「状态管理」。它没有 selector、没有中间件、没有 devtools、没有事务，也没有「谁改了它」的记录。所以它适合**低频变化、全局可见**的值：

- 主题 / 设计 token
- i18n 语言包与 \`t()\` 函数
- 当前登录用户
- Router 实例、QueryClient 实例这类「服务对象」

反过来说，高频变化的列表、表单、协作编辑状态，不该塞进 Context。

### 2.2 性能陷阱：value 一变，所有消费者重渲染

来看一个几乎每个项目都出现过的反例：

\`\`\`tsx
// ❌ 反例：一个 Context 装下所有全局状态
import { createContext, useContext, useState, type ReactNode } from 'react'

interface User { id: string; name: string }
type Theme = 'light' | 'dark'

interface AppState {
  user: User
  theme: Theme
  count: number
  setCount: (n: number) => void
  toggleTheme: () => void
}

const AppContext = createContext<AppState | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>('light')
  const [count, setCount] = useState(0)
  const user: User = { id: 'u_1', name: 'Ada' }

  // 每次渲染都会创建一个全新的对象
  const value: AppState = {
    user,
    theme,
    count,
    setCount,
    toggleTheme: () => setTheme((t) => (t === 'light' ? 'dark' : 'light')),
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used within AppProvider')
  return ctx
}
\`\`\`

消费者：

\`\`\`tsx
function ThemeBadge() {
  const { theme } = useApp()
  console.log('ThemeBadge render') // count +1 时也会打印
  return <span className={theme}>theme: {theme}</span>
}

function Counter() {
  const { count, setCount } = useApp()
  return <button onClick={() => setCount(count + 1)}>{count}</button>
}
\`\`\`

点一次按钮，\`ThemeBadge\` 也会重渲染。原因有三层，面试时能把这三层讲清楚就够了：

1. \`AppProvider\` 的 \`setCount\` 触发自身重渲染，\`value\` 每次都是新对象；
2. Context 的比较是**引用比较**，\`value\` 引用变了，\`Provider\` 就把新值广播给**所有** \`useContext(AppContext)\` 的组件；
3. Context 没有 selector，组件无法声明「我只关心 \`theme\`」，只能接收整个值。

注意区分：\`useContext\` 引起的重渲染**无法用 \`memo\` 挡住**。\`memo\` 只拦截「父组件重渲染导致子组件重渲染」这条链路，而 Context 更新是一条绕过父组件的独立通道。

### 2.3 三种优化手段，各治一种病

**手段一：\`useMemo\` 稳定 value 引用。**

\`\`\`tsx
const value = useMemo<AppState>(
  () => ({ user, theme, count, setCount, toggleTheme }),
  [user, theme, count],
)
\`\`\`

它只保证「无关的状态变化不会产生新对象」，比如父组件因为别的原因重渲染时，不至于连坐所有消费者。但只要 \`count\` 变了，\`value\` 仍然变，**所有消费者照样重渲染**——这不是根治。

**手段二：拆分 Context（根治手段，最推荐）。**

按「变更频率 + 使用方」拆成多个 Provider，消费者只订阅自己需要的那个：

\`\`\`tsx
// ✅ 按变化频率拆分：主题、动作互不影响
const ThemeContext = createContext<Theme>('light')
const ThemeActionsContext = createContext<() => void>(() => {})

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>('light')
  const toggle = useCallback(
    () => setTheme((t) => (t === 'light' ? 'dark' : 'light')),
    [],
  )

  return (
    <ThemeContext.Provider value={theme}>
      <ThemeActionsContext.Provider value={toggle}>
        {children}
      </ThemeActionsContext.Provider>
    </ThemeContext.Provider>
  )
}

export const useTheme = () => useContext(ThemeContext)
export const useToggleTheme = () => useContext(ThemeActionsContext)
\`\`\`

稳定的 \`toggle\` 和会变的 \`theme\` 分开后，只读取动作的组件（比如设置页的按钮）不会因为主题变化而重渲染。这是「状态与动作分离」的通用套路。

**手段三：memo 中间层隔离子树。**

Provider 重渲染时，\`children\` 的 React 元素引用如果保持不变，React 会跳过这棵子树的协调：

\`\`\`tsx
// ✅ children 由外层传入，元素引用稳定，Provider 自身状态变化不会重建子树
function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>('light')
  return (
    <ThemeContext.Provider value={theme}>
      <div data-theme={theme}>{children}</div>
    </ThemeContext.Provider>
  )
}
\`\`\`

再配合 \`memo\` 包裹「不消费该 Context 的重组件」，可以避免它们被 Provider 的重渲染带下水。但请记住：**中间层解决的是「父传子」的连锁，解决不了 Context 广播**；真正让消费者少重渲染，还是靠拆分。

### 2.4 取舍

| 优点 | 代价 |
|------|------|
| React 内置，零依赖、零 API 学习成本 | 无 selector，整值订阅 |
| 天然支持 SSR / RSC，无外部 store 概念 | 高频更新时容易引发大面积重渲染 |
| 适合低频全局值，语义清晰 | 无 devtools、无时间旅行、无中间件 |

结论：**Context 是依赖注入工具**。全局值用它，业务状态用专门的库；两者不冲突，实际项目里通常是 Context 管「环境」，Zustand/RTK 管「业务」。

---

## 三、Redux Toolkit：用约束换取可预测性

### 3.1 三大原则（先记住这个）

1. **单一数据源**：整个应用的 state 存在一棵 state tree 里，放在唯一的 store 中；
2. **State 只读**：不能直接修改，只能通过 dispatch 一个 action 来描述「发生了什么」；
3. **使用纯函数 reducer 执行修改**：\`(state, action) => newState\`，相同输入必然得到相同输出。

这三条带来的直接收益是：**每次变更都可序列化、可记录、可回放**，于是有了 Redux DevTools 的时间旅行调试。代价是写起来啰嗦——这正是 RTK 要解决的问题。

### 3.2 slice + configureStore：一个完整可跑的计数器

\`\`\`bash
npm i @reduxjs/toolkit react-redux
\`\`\`

\`\`\`ts
// src/store/counterSlice.ts
import { createSlice, type PayloadAction } from '@reduxjs/toolkit'

interface CounterState {
  value: number
  status: 'idle' | 'loading'
}

const initialState: CounterState = { value: 0, status: 'idle' }

const counterSlice = createSlice({
  name: 'counter',
  initialState,
  reducers: {
    // 直接“改” state 也安全：RTK 内置 immer，会生成新的不可变对象
    incremented(state) {
      state.value += 1
    },
    amountAdded(state, action: PayloadAction<number>) {
      state.value += action.payload
    },
  },
})

export const { incremented, amountAdded } = counterSlice.actions
export default counterSlice.reducer
\`\`\`

\`\`\`ts
// src/store/index.ts
import { configureStore } from '@reduxjs/toolkit'
import counterReducer from './counterSlice'

export const store = configureStore({
  reducer: { counter: counterReducer },
  // devTools 默认开启，生产构建自动关闭
})

export type RootState = ReturnType<typeof store.getState>
export type AppDispatch = typeof store.dispatch
\`\`\`

\`\`\`ts
// src/store/hooks.ts —— 带类型的 hooks（react-redux v9+）
import { useDispatch, useSelector } from 'react-redux'

export const useAppDispatch = useDispatch.withTypes<AppDispatch>()
export const useAppSelector = useSelector.withTypes<RootState>()
\`\`\`

\`\`\`tsx
// src/App.tsx
import { useState } from 'react'
import { useAppDispatch, useAppSelector } from './store/hooks'
import { incremented, amountAdded } from './store/counterSlice'

export default function App() {
  const value = useAppSelector((state) => state.counter.value)
  const dispatch = useAppDispatch()
  const [step, setStep] = useState(1)

  return (
    <div>
      <p>count: {value}</p>
      <button onClick={() => dispatch(incremented())}>+1</button>
      <button onClick={() => dispatch(amountAdded(step))}>+{step}</button>
      <input
        type="number"
        value={step}
        onChange={(e) => setStep(Number(e.target.value))}
      />
    </div>
  )
}
\`\`\`

入口挂载 Provider：

\`\`\`tsx
import { createRoot } from 'react-dom/client'
import { Provider } from 'react-redux'
import { store } from './store'
import App from './App'

createRoot(document.getElementById('root')!).render(
  <Provider store={store}>
    <App />
  </Provider>,
)
\`\`\`

异步用 \`createAsyncThunk\`，它把 \`pending / fulfilled / rejected\` 三个状态接到 slice 的 \`extraReducers\` 上：

\`\`\`ts
import { createAsyncThunk } from '@reduxjs/toolkit'

export const fetchTodos = createAsyncThunk('todos/fetch', async () => {
  const res = await fetch('/api/todos')
  return (await res.json()) as { id: string; title: string }[]
})
\`\`\`

### 3.3 RTK 到底省掉了什么

| 传统 Redux 的痛点 | RTK 的解法 |
|------|------|
| action type 常量 + action creator 手写 | \`createSlice\` 自动生成 |
| 手写展开运算符做不可变更新 | 内置 immer，\`state.value += 1\` |
| 配置 thunk、devtools、序列化检查 | \`configureStore\` 一次配齐 |
| reducer 里写 switch，容易漏 default | \`reducers\` 对象即 case |
| 选择器到处重算 | \`createSelector\`（reselect）做记忆化 |

这里有个和 Zustand 同源的坑：\`useSelector\` 默认用引用比较判断是否需要重渲染，如果 selector 里做 \`filter\` / \`map\` 返回新数组，每次 dispatch 都会让组件重渲染。RTK 的标准解法是 \`createSelector\`，它只会在输入切片变化时才重新计算：

\`\`\`ts
import { createSelector } from '@reduxjs/toolkit'
import type { RootState } from './index'

const selectTodos = (state: RootState) => state.todos.items

export const selectCompletedTodos = createSelector([selectTodos], (items) =>
  items.filter((todo) => todo.completed),
)
\`\`\`

### 3.4 取舍：样板代码的争议

RTK 并没有消灭「样板」，只是把样板压到一个可接受的密度：一个功能仍然需要 slice、store 注册、typed hooks、selector 四件套，跨模块共享还要考虑 \`RootState\` 的循环引用。它换来的是：

- **可预测性**：状态变更全部是纯函数 + 可序列化 action；
- **可调试性**：时间旅行、action diff、状态快照；
- **可协作性**：约定优于自由，多人改同一个 store 时冲突面小；
- **生态**：\`redux-persist\`、\`redux-saga\`、\`rtk-query\`。

所以 RTK 的合理场景是：**中大型团队、状态模型复杂、需要审计与回放，或者已经有 Redux 资产**。小项目上它就是杀鸡用牛刀。

---

## 四、Zustand：外部 store 与 selector 订阅

### 4.1 最小示例：没有 Provider

\`\`\`ts
// src/store/cart.ts
import { create } from 'zustand'

interface CartState {
  items: Record<string, number>
  add: (id: string) => void
  clear: () => void
}

export const useCartStore = create<CartState>()((set) => ({
  items: {},
  add: (id) =>
    set((state) => ({
      items: { ...state.items, [id]: (state.items[id] ?? 0) + 1 },
    })),
  clear: () => set({ items: {} }),
}))
\`\`\`

\`\`\`tsx
// 任何组件直接 import 即用，不需要 Provider
import { useCartStore } from './store/cart'

function CartBadge() {
  const count = useCartStore((state) =>
    Object.values(state.items).reduce((sum, n) => sum + n, 0),
  )
  return <span>购物车 {count} 件</span>
}

function AddButton({ id }: { id: string }) {
  // 函数引用稳定，购物车数量变化不会让按钮重渲染
  const add = useCartStore((state) => state.add)
  return <button onClick={() => add(id)}>加入购物车</button>
}
\`\`\`

### 4.2 为什么不需要 Provider、为什么不会全局重渲染

**不需要 Provider**：store 就是一个模块级对象，\`create()\` 返回的是 hook 加一组 API（\`getState\`、\`setState\`、\`subscribe\`）。组件直接 import 这个模块，模块天然是单例，和 React 树没有关系。也正因为如此，Zustand 在 SSR 里需要额外注意「模块级单例被多个请求共享」，通常用 \`createStore\` + 手动注入 Context 来隔离。

**不会全局重渲染**：Zustand 内部用 \`useSyncExternalStore\` 订阅 store。

\`\`\`ts
// 简化后的核心逻辑，理解这三步就够
const useStore = (selector: (s: State) => unknown) =>
  useSyncExternalStore(
    store.subscribe,                          // 1. 订阅变更
    () => selector(store.getState()),         // 2. 取客户端快照
    () => selector(store.getInitialState()),  // 3. 取服务端快照
  )
\`\`\`

- \`setState\` 只通知订阅者，**不触发任何 React 树的重渲染**；
- 每个组件用自己的 selector 取出一片数据，React 用 \`Object.is\` 比较新旧快照，**只有快照变了组件才重渲染**；
- 所以 \`AddButton\` 订阅的是 \`state.add\`（引用不变），购物车数量怎么涨它都不渲染。

一个必须知道的坑：**selector 返回新对象或新数组时，每次比较都不相等**。

\`\`\`tsx
// ❌ 每次都返回新数组，Object.is 永远为 false，等于全量重渲染
const ids = useCartStore((state) => Object.keys(state.items))

// ✅ 方案一：useShallow 做浅比较
import { useShallow } from 'zustand/react/shallow'
const ids = useCartStore(useShallow((state) => Object.keys(state.items)))

// ✅ 方案二：拆成只返回原始值的原子 selector
const itemCount = useCartStore((state) => Object.keys(state.items).length)
\`\`\`

真实项目里通常还会挂两个中间件：\`devtools\` 用于在 Redux DevTools 面板里查看每次 \`set\` 的 diff，\`persist\` 把指定字段落到 localStorage。它们都是 \`create\` 的第二个参数，按需组合，不改变上面的订阅模型。

### 4.3 与 Redux 的对比

| 维度 | Redux Toolkit | Zustand |
|------|---------------|---------|
| 数据位置 | 单一 store，Provider 注入 | 模块级外部 store，无 Provider |
| 更新方式 | dispatch(action) → reducer | 直接调用 store 上的方法 \`set\` |
| 不可变 | immer 内置于 \`createSlice\` | 手动展开，或用 immer 中间件 |
| 重渲染控制 | \`useSelector\` + 相等比较 | selector + \`Object.is\` / \`useShallow\` |
| 中间件 | 生态成熟（thunk、saga、listener） | 轻量（persist、devtools、immer） |
| DevTools | 完整时间旅行 | 有 devtools 中间件，无时间旅行 |
| 体积 | ~13KB（gzip） | ~1KB（gzip） |
| 学习成本 | 概念多：action / slice / thunk | 一个 \`create\` 就够 |
| 适合 | 大型团队、复杂状态、强审计 | 中小项目、快速迭代、局部全局状态 |

---

## 五、Jotai：原子化与派生状态

### 5.1 atom 是最小状态单元

Jotai 的思路不是「一个大 store 再切 selector」，而是**自下而上**：每个状态是一个 atom，组件用哪个就订阅哪个，atom 之间可以组合出派生状态。

\`\`\`tsx
import { atom, useAtom, useAtomValue, useSetAtom } from 'jotai'

// 基础 atom
const countAtom = atom(0)
const nameAtom = atom('Ada')

// 派生 atom：只读，依赖变化时自动重算
const doubledAtom = atom((get) => get(countAtom) * 2)
const greetingAtom = atom((get) => \`Hello, \${get(nameAtom)}\`)

function Counter() {
  const [count, setCount] = useAtom(countAtom)
  const doubled = useAtomValue(doubledAtom) // 只订阅派生值
  const reset = useSetAtom(countAtom)       // 只拿 setter，不订阅值

  return (
    <div>
      <p>{count} × 2 = {doubled}</p>
      <button onClick={() => setCount((c) => c + 1)}>+1</button>
      <button onClick={() => reset(0)}>reset</button>
    </div>
  )
}
\`\`\`

派生 atom 是惰性求值的：只有真正读取它的组件存在时才会计算，依赖不变就复用缓存。之所以能做到细粒度，是因为 Jotai 在内部维护了一张「atom → 依赖它的 atom / 组件」的依赖图，写入一个 atom 时只向下游传播，没读到它的组件完全不会被通知。

异步也很自然：

\`\`\`ts
const userAtom = atom(async () => {
  const res = await fetch('/api/me')
  return (await res.json()) as { id: string; name: string }
})

// 可写派生 atom：读时组合，写时拆分
const countWithResetAtom = atom(
  (get) => get(countAtom),
  (_get, set, next: number) => set(countAtom, next),
)
\`\`\`

### 5.2 适用场景

- **状态块彼此独立**：比如画布编辑器里每个图层的选中态、每个表单字段的校验态，拆成 atom 后互不牵连；
- **派生逻辑多**：筛选条件 → 过滤列表 → 统计数字，用 atom 组合比 selector 更直观；
- **细粒度订阅**：一个 atom 更新只影响读它的组件，天然避免「改一处、抖一片」。

代价是：状态散落在模块里，**全局视图变弱**，排查「谁改了这个值」比 Redux 难；跨模块约定需要团队自律。

另一个容易忽略的点：Jotai 的 atom 默认是模块级共享的，测试之间会互相污染。需要隔离多实例时（SSR、微前端、单测），用 \`<Provider>\` 包一层即可，这也是它与 Zustand 用 Context 做隔离的同一思路。

一句话关系：**Recoil 是 Facebook 提出的原子化方案，已停止维护；Jotai 是社区里 API 更简洁、更贴近 React 心智模型的同类实现。**

---

## 六、选型决策树

按顺序问自己，命中即停：

1. **这份数据是服务端数据的缓存吗？**
   - 是 → 不上状态库，用 TanStack Query / SWR。
   - 否 → 继续。

2. **只在一个组件或一个子树内使用吗？**
   - 是 → \`useState\` / \`useReducer\`，必要时用 props 或组合下传。
   - 否 → 继续。

3. **是低频变化的全局「环境值」吗（主题、i18n、当前用户、实例）？**
   - 是 → Context（按变化频率拆分 + \`useMemo\` 稳定 value）。
   - 否 → 继续。

4. **团队规模大、状态模型复杂，需要 devtools、时间旅行、action 审计，或已有 Redux 资产吗？**
   - 是 → Redux Toolkit。
   - 否 → 继续。

5. **状态块彼此独立、派生关系多、想要细粒度订阅吗？**
   - 是 → Jotai（或同类原子化方案）。
   - 否 → 继续。

6. **默认答案：Zustand。**
   - 中小项目、业务状态集中但不算复杂、想要最小 API 与最小重渲染，Zustand 的性价比最高。

补充两个维度：

- **TS 体验**：四者都能推导类型。RTK 需要 \`RootState\` / \`AppDispatch\` 的集中声明，Zustand 靠 \`create<T>()(...)\` 的柯里化写法拿到完整推断，Jotai 的 atom 类型随值走，Context 需要自己定义 \`Context<T | null>\` 并写守卫。
- **可测试性**：外部 store（Zustand / Jotai / RTK）可以直接在测试里 \`getState\` / \`setState\`，不需要渲染 Provider；Context 必须包一层 Provider 才能测。

---

## 七、常见面试追问

**Q1：你项目为什么选它？**

不要背优点表，讲约束：「团队 6 人、状态集中在几个业务模块、没有审计需求，选 Zustand 是因为不需要 Provider、样板少；只有主题和登录用户放 Context；列表数据全部交给 TanStack Query，所以 store 里几乎没有服务端数据。」

**Q2：Context 能不能替代 Redux？**

能替代「共享」这一半，替代不了「管理」那一半。Context 没有 selector（整值广播）、没有中间件、没有 devtools 时间旅行、没有 action 记录。低频全局值可以完全用 Context；状态频繁变化、需要追踪变更来源时，Context 会同时带来性能和可维护性问题。

**Q3：Zustand 为什么不会全局重渲染？**

store 是 React 之外的对象，\`setState\` 只通知订阅者；组件通过 \`useSyncExternalStore\` + selector 订阅自己关心的切片，React 用 \`Object.is\` 比较快照，只有切片变化才重渲染。注意 selector 返回新对象会让比较恒为 false，需要 \`useShallow\` 或拆原子 selector。

**Q4：Redux 三大原则是什么？**

单一数据源、state 只读、用纯函数 reducer 修改。收益是可序列化、可回放、可时间旅行；代价是样板代码，RTK 用 \`createSlice\` + immer + \`configureStore\` 把样板压了下来。

**Q5：Context + useReducer 能当状态管理用吗？**

小范围可以，它是最小可用方案。但它本质仍是「一个 value 广播给所有消费者」，没有 selector，状态一多就会退化成第二节那个反例；而且每次 dispatch 都要重算整棵 value。它适合一个功能域内部，不适合全应用。

---

## 面试可讲点

1. **问题：全局状态一多就到处重渲染。**
   → 方案：先按「客户端 / 服务端」分类，再把客户端状态按变化频率拆 Context，或换成带 selector 的外部 store。
   → 取舍：拆分增加 Provider 嵌套与文件数量；引入库增加依赖与团队学习成本，但换来可预测的重渲染边界。

2. **问题：Context 被当成 Redux 用。**
   → 方案：Context 只放低频环境值（主题、i18n、用户），业务状态交给 Zustand / RTK / Jotai；必须用 Context 时拆分状态与动作，并用 \`useMemo\` 稳定 value。
   → 取舍：多一层抽象，但避免了「整值订阅 + 无 selector」的硬伤。

3. **问题：Redux 样板代码多，团队想换轻量方案。**
   → 方案：RTK 已经把样板压到 slice + configureStore；若仍嫌重且无审计需求，换 Zustand。
   → 取舍：失去时间旅行与成熟中间件生态，换来更小体积与更少概念。

4. **问题：Zustand 的 selector 返回新数组，仍然全量重渲染。**
   → 方案：\`useShallow\` 做浅比较，或拆成只返回原始值的原子 selector。
   → 取舍：浅比较有成本，原子 selector 增加订阅数量，需要按实际更新频率权衡。

5. **问题：状态粒度太粗，改一个字段牵动整个表单。**
   → 方案：Jotai 原子化，把每个字段拆成 atom，派生值用只读 atom 组合。
   → 取舍：细粒度带来更好的更新隔离，但全局状态视图变弱，需要靠命名与目录约定维持可维护性。

---

> **一句话总结**：Context 管环境，Zustand 管业务默认值，RTK 管复杂与审计，Jotai 管细粒度，服务端状态交给查询库。
`;export{t as default};
