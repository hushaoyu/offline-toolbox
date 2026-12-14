# React 基础模型：JSX、虚拟 DOM 与组件设计

> **本文目标**：把 React 最底层的三块地基讲清楚——JSX 编译成了什么、虚拟 DOM 为什么存在、组件为什么被设计成函数；并串起一次更新从 render 到 commit 的完整路径。  
> **面试定位**：基础题的高频区，也是最容易被追问到源码层的入口。答得浅只能算「会用」，答出取舍才算「理解」。

---

## 一、JSX 是什么：编译产物与表达式本质

### 1.1 语法糖，不是模板引擎

JSX 是 JavaScript 的语法扩展，由编译器在构建期转换成普通的函数调用，产出一个描述 UI 的 JavaScript 对象。它没有独立的模板解析器，也没有 `v-if`、`v-for` 这类指令：控制流就是 JavaScript 本身。所以「JSX 和 HTML 的区别」这个问题，本质是在问「一个是字符串模板，一个是表达式，能力边界有什么不同」。

```jsx
function Badge({ count }) {
  return <span className="badge">{count}</span>;
}
```

上面这段 JSX 在浏览器里并不存在，构建工具会把它变成下面两种形态之一。

### 1.2 两代编译产物：classic 与 automatic

**经典运行时（React 17 之前）** 会把 JSX 转成 `React.createElement`，因此文件顶部必须有 `React` 在作用域内：

```js
import React from 'react';

function Badge({ count }) {
  return React.createElement('span', { className: 'badge' }, count);
}
```

**自动运行时（React 17 起，React 18/19 默认）** 改为按需从 `react/jsx-runtime` 引入工厂函数，不再需要手写 `import React`：

```js
import { jsx as _jsx } from 'react/jsx-runtime';

function Badge({ count }) {
  return _jsx('span', { className: 'badge', children: count });
}
```

自动运行时的几个细节值得记住：

- 静态多个子节点会编译成 `jsxs`，单个子节点用 `jsx`，两者签名不同，目的是减少运行时的数组分配。
- `key` 作为第三个参数单独传入，不会混进 `props`，这也是 `props.key` 永远拿不到值的原因。
- 开发模式下会换成 `jsxDEV`，额外携带文件名、行号、列号，用于报错定位和 React DevTools 的组件栈。

开启方式由构建工具配置：Babel 的 `@babel/preset-react` 设置 `runtime: 'automatic'`，SWC 的 `jsc.transform.react.runtime` 设为 `automatic`，TypeScript 用 `"jsx": "react-jsx"`。React 19 已不再推荐经典运行时。

### 1.3 最终产物：一个不可变的 element 对象

无论走哪条路径，JSX 的结果都是一个普通对象，结构大致如下：

```js
const element = {
  $$typeof: Symbol.for('react.element'),
  type: 'span',
  key: null,
  ref: null,
  props: { className: 'badge', children: 3 },
};
```

`$$typeof` 是一个防注入标记：服务端如果直接返回用户可控的 JSON，伪造出来的对象没有这个 Symbol，React 会拒绝渲染。`type` 可以是字符串（宿主组件）、函数（函数组件）或类（class 组件）。element 是**不可变快照**，每次渲染都会新建，React 从不在原对象上修改属性。

转换链可以画成这样：

```text
JSX 源码
  <span className="badge">{count}</span>
        │ 构建期：Babel / SWC / esbuild / tsc
        ▼
jsx('span', { className: 'badge', children: count })
        │ 运行期：react/jsx-runtime
        ▼
React element（不可变对象）
  { $$typeof, type, key, ref, props }
        │ 协调阶段
        ▼
Fiber 节点 → 真实 DOM
```

### 1.4 表达式带来什么

JSX 出现在表达式位置，所以一切「值」的玩法都成立：可以赋值、可以当参数、可以用 `map`、三元、`&&`、`??`，也可以直接返回数组。语句（`if`、`for`）不能塞进 JSX，需要提前算好再引用。

```jsx
function List({ items, loading }) {
  const visible = items.filter((item) => !item.hidden);

  return (
    <ul>
      {loading ? (
        <li>加载中…</li>
      ) : (
        visible.map((item) => <li key={item.id}>{item.name}</li>)
      )}
    </ul>
  );
}
```

### 1.5 与 HTML 的具体差异

| HTML | JSX | 原因 |
|------|-----|------|
| `class` | `className` | `class` 是 JS 保留字 |
| `for` | `htmlFor` | 同上，`for` 是关键字 |
| `style="color:red"` | `style={{ color: 'red' }}` | 传对象，属性名驼峰 |
| `onclick` | `onClick` | 驼峰命名，直接传函数而非字符串 |
| `tabindex` | `tabIndex` | DOM 属性统一驼峰 |
| `<!-- 注释 -->` | `{/* 注释 */}` | 花括号内是表达式上下文 |

另外几条容易忽略：布尔属性写 `disabled` 或 `disabled={true}`；`data-*` 与 `aria-*` 原样保留、不做驼峰转换；相邻元素必须有唯一根节点，否则用 Fragment `<>...</>`；组件名必须首字母大写，小写会被当成原生标签；成员访问用 `<Menu.Item />` 而不是 `<menu.item />`。安全方面，React 会自动转义作为 children 的字符串，天然挡住大部分 XSS，唯一例外是 `dangerouslySetInnerHTML`，一旦使用就必须自己负责净化。

---

## 二、虚拟 DOM 与协调：为什么需要中间层

### 2.1 先厘清三个名词

社区说的「虚拟 DOM」在 React 里其实对应两个不同层次的东西：

- **React element**：`jsx()` 返回的不可变对象，是「这一次渲染想长什么样」的描述。
- **Fiber**：协调阶段构建的可变工作单元，保存组件实例、状态、副作用标记和父子兄弟指针，是「跨渲染持久存在」的结构。
- **真实 DOM**：`react-dom` 这个 renderer 的最终输出。

面试时把 element 和 Fiber 混为一谈，容易被追问到答不上来。简单记：element 是快照，Fiber 是工作台。

### 2.2 中间层到底解决了什么

**声明式**。开发者只描述「给定状态，UI 应该是什么样」，不需要写 `insertBefore`、`removeChild`、手动记录上一次的节点引用。命令式更新最容易出的 bug 是「某条分支忘了同步」，而声明式把「算差异」这件事收敛到框架里。

**跨平台**。协调算法不关心宿主环境，只产出一组「增删改」指令，由不同 renderer 执行：`react-dom` 操作浏览器 DOM，`react-native` 调用原生视图，`react-dom/server` 输出字符串，测试用 `react-test-renderer`。这也是 React 能同时跑在 Web、Native、Canvas 的前提。

**可预测与可批处理**。更新先落在内存树上，React 可以合并同一轮的多次 `setState`、按优先级排序、在提交前反复重算。没有这一层中间表示，就无法做到「一次 commit 只改一次 DOM」，也留不出并发渲染的调度空间。

**性能下限**。虚拟 DOM 并不保证比手写 DOM 快，它提供的是一套启发式 diff，把最坏情况从指数级压到 O(n)，再配合批处理减少布局抖动。手写、针对性的 DOM 操作在特定场景仍然更快，这是必须承认的取舍。

### 2.3 React 每次都重建整棵树

「虚拟 DOM 很贵，所以 React 会复用节点」是常见误解。准确说法是：**每次渲染都会重新执行组件函数、重建整棵 element 树**，React 不修改旧树，而是拿新旧两棵树做比较，复用能复用的 Fiber 与 DOM 节点。复用发生在 Fiber 层，不在 element 层。

这样做换来的是实现简单和并发友好：渲染过程是纯计算，随时可以丢弃重来；代价是每次渲染都有对象分配和 diff 开销。所以优化方向从来不是「阻止 render」，而是缩小 render 的范围（`memo`、拆分组件、虚拟列表）和降低单次 render 的成本。

### 2.4 协调的三条启发式

完整的两棵树最小编辑距离算法是 O(n³)，React 用三条假设把它降到 O(n)：

1. 不同类型的元素产生不同的树：`<div>` 变成 `<section>`，直接卸载整棵子树重建，不尝试复用。
2. 同类型 DOM 元素只比较属性，同类型组件只更新 props 并递归子节点。
3. 同层子节点通过 `key` 匹配；跨层级移动被视为「删除 + 新建」，不做树间移动推断。

这就是 `key` 存在的根本原因：它是同层节点的身份标识，没有它 React 只能按索引匹配。

### 2.5 与 Vue 的差异先埋一句

Vue 3 在编译模板时就能分析出哪些节点是动态的，用 PatchFlag、Block Tree 在运行时跳过静态子树；而 JSX 只被编译成函数调用，几乎不保留结构信息，React 只能在运行时靠协调算法和手动的 `memo`/`useMemo` 来减少工作量。这不是谁优谁劣，而是「编译期优化」与「运行时灵活性」的路线差异，后续文章会展开。

---

## 三、函数组件模型：UI 是状态的函数

### 3.1 UI = f(state)

函数组件的核心等式是 `UI = f(props, state)`：相同的输入必然得到相同的输出，组件不持有「渲染之外的可变状态」。写起来就是一个普通函数：

```jsx
function TodoList({ todos, filter }) {
  const visibleTodos =
    filter === 'done' ? todos.filter((todo) => todo.done) : todos;

  return (
    <ul>
      {visibleTodos.map((todo) => (
        <li key={todo.id}>{todo.title}</li>
      ))}
    </ul>
  );
}
```

这个函数必须是**纯**的：不修改入参、不写全局变量、不在渲染期间发请求、不直接操作 DOM、不在渲染期间调用 `setState`。原因不只是「规范」，而是 React 在开发模式（StrictMode）和并发渲染下可能多次调用、甚至丢弃这次调用结果，任何副作用都会被执行多遍。

### 3.2 props 只读与单向数据流

单向数据流有两层含义：

- **数据向下**：父组件通过 props 把数据传给子组件，子组件只能读，不能改。`props.user.name = 'x'` 是反模式，即使对象本身可变，也不应该改。
- **事件向上**：子组件需要改变数据时，调用父组件传下来的回调，由数据的拥有者执行更新。

```jsx
function Parent() {
  const [keyword, setKeyword] = useState('');

  return <SearchBox value={keyword} onChange={setKeyword} />;
}

function SearchBox({ value, onChange }) {
  return (
    <input
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}
```

**状态提升**是这条规则的直接推论：两个兄弟组件需要共享同一份数据时，把状态提到它们最近的共同祖先，再由 props 分发。这样数据的唯一来源清晰、更新路径可追踪、组件更容易测试。

代价是深层嵌套时会出现 props drilling。React 给出的解法不是双向绑定，而是 Context（跨层传递，但仍然是自上而下）、组件组合（把子节点作为 `children` 传进去）或状态管理库。

### 3.3 组合优于继承

React 没有提供组件继承的官方模式，因为继承会把「复用渲染逻辑」和「复用状态逻辑」绑死在一起，层级一深就难以拆解。常用的组合手段有：

- `children`：把内容作为子节点传入，布局组件只负责外壳。
- 具名插槽：用普通 props 传 ReactNode，如 `header={<Title />}`。
- 高阶组件与 render props：Hooks 之前的逻辑复用方案，现在多数场景已被自定义 Hook 取代。

### 3.4 组件即函数，意味着什么

这是理解 React 所有上层特性的钥匙：

- **每次渲染 = 一次函数调用**。局部变量、内联箭头函数、对象字面量都会重新创建，引用相等失效，这正是 `React.memo`、`useMemo`、`useCallback` 存在的动机。
- **闭包捕获当次快照**。事件处理器、effect 里读到的 state 和 props 都是「那一次渲染的值」，由此产生 stale closure 问题。
- **渲染可能重复执行**。StrictMode 双调用、并发渲染的重放，都要求渲染函数无副作用。
- **状态与视图解耦**。组件不持有 DOM 引用，只根据输入计算输出，这让服务端渲染、时间切片、可中断渲染成为可能。

---

## 四、渲染流程初览：从 render 到 commit

### 4.1 三个阶段

一次更新从触发到上屏，可以粗分为 render、reconcile、commit 三个环节。render 与 reconcile 同属「渲染阶段」，在并发模式下可中断；commit 必须同步完成。

```text
setState / dispatch
        │
        ▼
┌──────────────── render 阶段（异步、可中断、可重放） ─────────────────────┐
│  调度：按 lane 优先级挑选任务，时间切片让出主线程                        │
│  beginWork：调用组件函数 → 得到新 element → 与旧 Fiber 对比 → 打标记  │
│  completeWork：准备 DOM 属性更新，向上归并子树标记                       │
│  产出：workInProgress Fiber 树 + 副作用列表                              │
└──────────────────────────────────────────────────────────────────────────┘
        │ commit（同步、不可中断）
        ▼
┌──────────────── commit 阶段 ─────────────────────────────────────────────┐
│  before mutation：读取 DOM 快照（getSnapshotBeforeUpdate）               │
│  mutation：执行 DOM 的插入 / 更新 / 删除，解绑旧 ref                     │
│  layout：挂载新 ref，同步执行 useLayoutEffect / componentDidMount        │
└──────────────────────────────────────────────────────────────────────────┘
        │
        ▼
浏览器绘制 → useEffect 异步执行（被动副作用）
```

<svg viewBox="0 0 840 150" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="React 渲染三阶段流程图" style="width:100%;max-width:840px;height:auto;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">
  <defs>
    <marker id="rbGray" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#666"/></marker>
  </defs>
  <rect x="40" y="30" width="160" height="36" rx="16" fill="#f5f5f5" stroke="#888"/>
  <text x="120" y="53" text-anchor="middle" font-size="13" fill="#555">setState / 触发更新</text>
  <line x1="200" y1="48" x2="236" y2="48" stroke="#666" stroke-width="2" marker-end="url(#rbGray)"/>
  <rect x="240" y="20" width="200" height="56" rx="8" fill="#fff4e5" stroke="#f0ad4e" stroke-width="2"/>
  <text x="340" y="42" text-anchor="middle" font-size="13" font-weight="bold" fill="#c77c11">Render 阶段 · 计算 Diff</text>
  <text x="340" y="62" text-anchor="middle" font-size="11" fill="#8a6d3b">可中断</text>
  <line x1="440" y1="48" x2="476" y2="48" stroke="#666" stroke-width="2" marker-end="url(#rbGray)"/>
  <rect x="480" y="20" width="185" height="56" rx="8" fill="#fdecec" stroke="#d9534f" stroke-width="2"/>
  <text x="572" y="42" text-anchor="middle" font-size="13" font-weight="bold" fill="#c9302c">Commit 阶段 · 操作 DOM</text>
  <text x="572" y="62" text-anchor="middle" font-size="11" fill="#a94442">同步不可中断</text>
  <line x1="665" y1="48" x2="701" y2="48" stroke="#666" stroke-width="2" marker-end="url(#rbGray)"/>
  <rect x="705" y="30" width="95" height="36" rx="16" fill="#f5f5f5" stroke="#888"/>
  <text x="752" y="53" text-anchor="middle" font-size="13" fill="#555">浏览器绘制</text>
  <rect x="220" y="100" width="400" height="36" rx="8" fill="none" stroke="#999" stroke-dasharray="4 3"/>
  <text x="420" y="123" text-anchor="middle" font-size="11" fill="#777">Render 可被高优先级更新打断重跑，Commit 一旦开始必须一气呵成</text>
</svg>

**看图要点**：颜色就是答题节奏——橙色 Render 阶段只做纯计算（执行组件函数、构建 workInProgress Fiber、打副作用标记），可被高优先级更新打断重跑；红色 Commit 阶段操作真实 DOM，必须同步一气呵成，否则用户会看到「删了一半」的中间状态。这也是「测量布局用 `useLayoutEffect`、订阅和请求用 `useEffect`」的时序根源：前者在 commit 的 layout 子阶段同步执行，后者等浏览器绘制完才异步调度。

### 4.2 render 阶段为什么必须纯

这个阶段的工作可能被暂停、恢复、丢弃后重来：高优先级更新（输入、点击）会打断低优先级渲染；并发特性下 React 甚至会同时准备多份候选结果。因此 render 阶段只能做计算，不能有可观测的副作用。把请求、订阅、DOM 读写放进 render，会导致重复请求、内存泄漏或界面错乱。

这也是 StrictMode 在开发环境故意双调用组件函数的原因：它不是 bug，而是提前暴露不纯的渲染逻辑。

### 4.3 reconcile 在做什么

React 维护两棵 Fiber 树：屏幕上的 `current` 和正在构建的 `workInProgress`，通过 `alternate` 指针互相引用，这就是「双缓存」。协调时逐节点比较新旧 Fiber，给需要变更的节点打上 `Placement`、`Update`、`Deletion` 等标记，并让标记沿父链向上冒泡，commit 阶段只需遍历有标记的路径，而不必扫描整棵树。

### 4.4 commit 阶段为什么不可中断

DOM 变更必须一次性完成，否则用户会看到「删了一半」的中间状态。commit 分三个子阶段：mutation 之前读取布局快照，mutation 执行真实 DOM 操作，layout 阶段同步执行 `useLayoutEffect` 与 ref 挂载。全部结束后浏览器才绘制，随后 `useEffect` 在绘制后异步调度。这条时序解释了为什么「测量布局要用 `useLayoutEffect`，订阅和请求用 `useEffect`」。

---

## 五、与 class 组件对照：生命周期映射

### 5.1 映射表

| class 组件 | 函数组件等价写法 | 说明 |
|-----------|-----------------|------|
| `constructor` 初始化 state | `useState(initial)` | 昂贵初始化用 `useState(() => calc())` |
| 实例属性 `this.timer` | `useRef(null)` | ref 变更不触发渲染 |
| `componentDidMount` | `useEffect(fn, [])` | 时机不同：effect 默认在绘制后 |
| `componentDidUpdate(prevProps)` | `useEffect(fn, [dep])` | 拿不到 prev，需要 ref 手动保存 |
| `componentWillUnmount` | effect 返回的 cleanup | 依赖变化时也会先执行 |
| `shouldComponentUpdate` | `React.memo` + `useMemo` | 浅比较，可自定义比较函数 |
| `getDerivedStateFromProps` | 渲染期间直接计算派生值 | 不需要也不应该用 state 镜像 |
| `this.setState(next, callback)` | `useEffect` 监听该 state | 或用 `flushSync`（极少用） |
| 错误边界 | 仍需 class 组件 | `getDerivedStateFromError` / `componentDidCatch` |

### 5.2 映射不是等价替换

三个最容易踩的差异：

- `componentDidMount` 在 commit 的 layout 阶段同步执行；`useEffect` 默认在浏览器绘制之后异步执行。需要在用户看到之前修正布局，用 `useLayoutEffect`。
- `componentDidUpdate` 能直接拿到 `prevProps`、`prevState`；`useEffect` 只有当前值，要比较前后差异必须用 ref 自己存一份。
- `constructor` 只执行一次；`useState(expensive())` 的表达式每次渲染都会求值，必须写成惰性初始化函数 `useState(() => expensive())`。

错误边界是目前唯一还必须用 class 的场景：React 19 仍未提供 Hook 版的组件级错误边界，实践中通常直接用 `react-error-boundary` 这类封装好的库。

### 5.3 Hooks 为什么让逻辑复用更自然

class 时代的复用手段是高阶组件和 render props，二者都是「包装」：逻辑藏在组件外层，导致嵌套地狱、props 命名冲突、数据来源不透明。Hooks 把有状态逻辑抽成普通函数调用，返回值显式声明，组合是扁平的：

```jsx
function useWindowWidth() {
  const [width, setWidth] = useState(() => window.innerWidth);

  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return width;
}
```

需要清醒的是：Hooks 复用的是**逻辑**，不是状态。每个组件调用 `useWindowWidth` 都拥有独立的 state 和 effect，这也是它比高阶组件更直观的地方。

---

## 六、常见基础坑：key、受控输入与不可变状态

### 6.1 列表 key 用索引

```jsx
// ❌ 反例：用索引当 key
{todos.map((todo, index) => (
  <TodoItem key={index} todo={todo} />
))}
```

在列表头部插入、删除或排序时，索引会整体错位，React 按 key 复用组件实例，导致输入框内容、展开状态、动画错乱。正确做法是用业务 id：

```jsx
{todos.map((todo) => (
  <TodoItem key={todo.id} todo={todo} />
))}
```

`key` 只要求同层唯一且稳定，不需要全局唯一；也不要用 `Math.random()`，那会让每次渲染都重建整棵列表。`key` 不会作为 props 传给子组件，需要时单独传一个 `id`。

### 6.2 条件渲染与 null

组件返回 `null` 是合法的，表示「不渲染任何内容」，但组件本身仍然存在，effect 仍会执行。真正容易出错的是 `&&` 的短路值：

```jsx
// ❌ count 为 0 时，页面会渲染一个 0
{count && <Badge count={count} />}

// ✅ 显式转成布尔值
{count > 0 && <Badge count={count} />}
```

条件渲染用三元表达式或提前 `return null`，比在 JSX 里堆嵌套更易读。

### 6.3 受控输入必须有 onChange

```jsx
// ❌ 只有 value，没有 onChange：输入框只读并给出警告
<input value={name} />

// ✅ 受控：value 与 onChange 成对出现
<input value={name} onChange={(event) => setName(event.target.value)} />
```

`value` 把输入框的显示权交给 React，没有 `onChange` 就没有更新入口。只想给初始值、后续交给 DOM 管理时，用 `defaultValue`（非受控），两者不要混用。复选框用 `checked` 配 `onChange`，同理。

### 6.4 state 不能直接修改

```jsx
// ❌ 直接修改原数组/原对象
todos.push(newTodo);
setTodos(todos);

user.name = 'Tom';
setUser(user);
```

React 用 `Object.is` 比较新旧 state，引用不变会直接跳过更新（bail out）；即使侥幸渲染，也破坏了「状态快照」的语义。正确姿势是创建新引用：

```jsx
setTodos((prev) => [...prev, newTodo]);
setUser((prev) => ({ ...prev, name: 'Tom' }));
```

嵌套结构要逐层复制，或者引入 Immer 这类库把可变写法转换成不可变更新。函数式更新同理，updater 必须返回新对象，且不能在里面修改入参。

---

## 面试可讲点

### 1. JSX 到底是什么？

- **问题**：面试官想确认你知道 JSX 不是模板引擎，而是会被编译成函数调用的语法糖。
- **方案**：说明构建期由 Babel/SWC 转成 `jsx()`/`jsxs()`，运行期产出带 `$$typeof` 的不可变 element 对象；强调它是表达式，可 `map`、可三元、可赋值。
- **取舍**：表达式带来完整的 JS 能力，但没有模板的编译期优化空间；属性命名、样式写法与 HTML 有差异，需要构建工具兜底。

### 2. 虚拟 DOM 解决什么问题？

- **问题**：很多人背「性能好」，但虚拟 DOM 并不比手写 DOM 快。
- **方案**：从声明式、跨平台、可批处理、可预测四个角度回答，再补一句「提供 O(n) 启发式 diff 的性能下限」。
- **取舍**：中间层带来内存与 diff 成本，换来的是渲染可中断、可跨端、可服务端输出；极致性能场景仍可绕过 React 直接操作 DOM。

### 3. 函数组件和 class 组件的区别？

- **问题**：不只是写法差异，而是心智模型差异。
- **方案**：函数组件是 `UI = f(state)`，每次渲染都是一次函数调用，状态用 Hooks 声明；class 组件围绕实例与生命周期组织，状态挂在 `this` 上。
- **取舍**：Hooks 复用逻辑更自然、闭包更直观，但有调用规则和依赖数组的负担；class 的生命周期语义清晰，却在逻辑拆分和复用上更笨重，错误边界仍需 class。

### 4. props 单向数据流意味着什么？

- **问题**：为什么子组件不能改 props，改了会怎样？
- **方案**：数据向下、事件向上；状态由拥有者维护，子组件通过回调请求变更；共享状态提升到共同祖先，跨层用 Context 或组合。
- **取舍**：单向流让数据来源可追踪、易于测试，代价是深层传递的样板代码；Context 缓解了 drilling，但滥用会让更新范围变大、依赖关系变模糊。

### 5. 一次更新经历了什么？

- **问题**：能否把 render、reconcile、commit 串起来讲。
- **方案**：render 阶段调用组件函数、构建 workInProgress Fiber、打副作用标记，可中断可重放；commit 阶段同步执行 DOM 变更、ref 与 layout effect；绘制后异步跑 `useEffect`。
- **取舍**：可中断换来了优先级调度和流畅交互，但要求渲染函数必须纯；commit 同步保证界面不出现中间态，代价是这一阶段不能被打断。

### 6. 为什么说「组件即函数」是 React 的地基？

- **问题**：这句话和并发、RSC 有什么关系？
- **方案**：渲染是可重复执行的纯计算，所以 React 才能暂停、丢弃、重放渲染任务，才能把组件放到服务端执行；闭包快照、引用稳定性、StrictMode 双调用都是这条设计的直接推论。
- **取舍**：纯函数约束限制了写法（不能在 render 里做副作用），但换来了并发渲染、时间切片、Server Components 这些上层能力。

