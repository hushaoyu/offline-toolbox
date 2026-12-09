const n=`---
title: "React 18/19 并发特性：并发渲染、自动批处理与 useTransition"
category: "React"
tags: ["react", "concurrent", "usetransition", "suspense", "react19"]
difficulty: "高"
---

# React 18/19 并发特性：并发渲染、自动批处理与 useTransition

> **本文目标**：把「并发」从面试术语还原成三条可落地的主线——可中断的渲染调度、跨回调的自动批处理、以 \`useTransition\` / \`useDeferredValue\` 表达的优先级分层，并补齐 Suspense 与 React 19 Actions / RSC 的认知。  
> **面试定位**：高级前端与框架岗高频题，考察点是「能不能用优先级解释一次掉帧」，而不是背诵 API 列表。

---

## 目录

1. [并发动机：从阻塞主线程到可中断渲染](#一并发动机从阻塞主线程到可中断渲染)
2. [自动批处理：合并边界从事件扩展到所有回调](#二自动批处理合并边界从事件扩展到所有回调)
3. [useTransition：给更新贴上「非紧急」标签](#三usetransition给更新贴上非紧急标签)
4. [useDeferredValue：延迟一个值而不是更新函数](#四usedeferredvalue延迟一个值而不是更新函数)
5. [Suspense：代码分割、数据获取与保持旧内容](#五suspense代码分割数据获取与保持旧内容)
6. [React 19：Actions、useOptimistic 与 RSC 边界](#六react-19actionsuseoptimistic-与-rsc-边界)
7. [面试可讲点](#面试可讲点)

---

## 一、并发动机：从阻塞主线程到可中断渲染

### 1.1 掉帧的本质是一个长任务占满主线程

浏览器主线程同时负责 JavaScript 执行、样式计算、布局和绘制。一帧的预算大约是 16.7ms（60Hz），一次更新如果在这个预算内做不完，浏览器就只能推迟绘制，用户看到的就是掉帧、输入延迟、滚动发涩。

React 17 及以前的渲染是同步递归：从根节点一路 diff 到叶子，中间不会让出主线程。组件树越大、计算越重，这段「一个长任务」就越长，输入事件只能排队等待。下面这个例子每次按键都要遍历两万条数据，卡顿的来源不是网络，而是渲染本身：

\`\`\`jsx
function App() {
  const [keyword, setKeyword] = useState('');
  const [list] = useState(() =>
    Array.from({ length: 20000 }, (_, i) => \`item-\${i}\`)
  );

  // 每次输入都同步过滤 + 渲染两万个节点
  const filtered = list.filter((item) => item.includes(keyword));

  return (
    <>
      <input value={keyword} onChange={(e) => setKeyword(e.target.value)} />
      <ul>
        {filtered.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </>
  );
}
\`\`\`

两次按键之间，React 必须先完成上一次的整棵子树渲染，输入框的 \`onChange\` 才有机会执行。这就是「受控输入被大列表拖慢」的典型现象。

### 1.2 并发不是多线程，而是可中断可恢复

并发渲染（Concurrent Rendering）最容易被误解成「React 开了多线程并行渲染」。实际上 JavaScript 仍然只有一个主线程，React 做的事情是：把渲染拆成一个个小的工作单元，每执行一小段就检查一次「是否该让出主线程」，如果需要就让浏览器先处理输入和绘制，之后再从断点继续。

因此并发有三个关键词：**可中断**（interruptible）、**可恢复**（resumable）、**可丢弃**（discardable）。被打断的那次渲染可能永远不提交，React 会基于最新的 state 重新计算。这也解释了一条硬规则：render 阶段必须是纯函数，不能有副作用，否则重放会产生不可预期的结果。

### 1.3 Fiber、时间切片与 lane 优先级

Fiber 把组件树改造成链表结构，每个节点是一个工作单元，React 的 work loop 每次处理一个 Fiber，处理完通过 \`shouldYield()\` 询问调度器是否超时（通常以 5ms 为一片），超时就交还主线程。这套机制叫**时间切片**。

只有切片还不够，还要决定「先做谁」。React 18 用 **lane 模型**表达优先级：每个更新带一个 lane 标记，lane 以位掩码形式存在，一个 \`lanes\` 字段可以同时容纳多条待处理 lane，React 每次挑最高优先级的那条开工，做完按位清除。示意如下：

\`\`\`text
时间轴（单线程主线程） ───────────────────────────────────────────────►

默认更新 DefaultLane（大列表重新渲染，可中断）
[ 渲染 A 段 ][ 渲染 B 段 ][ 渲染 C 段 ] …  每 5ms 检查一次是否让出
                   │                ▲
                   │ 用户输入        │ 丢弃未完成的 C 段，回到最新状态
                   ▼                │
[ SyncLane：输入框同步更新 ] ────────┘  紧急更新插队，先提交
                   │
                   └──► commit 输入框新字符（用户立刻看到）
                              之后 TransitionLane 重新调度，继续渲染列表

lane 位掩码示意（同一时刻可有多条 lane 待处理）：
   SyncLane           0b00001   输入、点击等离散事件，最高优先级
   InputContinuous    0b00010   拖拽、滚动等连续事件
   DefaultLane        0b00100   普通 setState、首次渲染
   TransitionLanes    0b01000   startTransition / useDeferredValue
   IdleLane           0b10000   可无限推迟的预渲染
React 从最高优先级 lane 开始取任务，完成后按位清除，再取下一个。
\`\`\`

### 1.4 可中断的边界：render 可中断，commit 不可中断

并发只发生在 render 阶段。commit 阶段要把 DOM 变更一次性写入，必须同步完成，否则用户会看到半成品界面；\`useLayoutEffect\` 也在这个同步区间里执行。换句话说，React 保证的是「不提交中间状态」，而不是「渲染过程完全无阻塞」。

**取舍**：时间切片换来了响应性，代价是总渲染时间可能变长（让出、重放、丢弃都有成本），而且只有在 \`createRoot\` 下才生效。并发不是免费的加速器，它优化的是「感知性能」而不是「吞吐量」。

---

## 二、自动批处理：合并边界从事件扩展到所有回调

### 2.1 React 17 与 React 18 的差异

批处理（Batching）指同一轮任务中的多次 \`setState\` 合并成一次渲染。React 17 只在 React 合成事件和生命周期内批处理，\`setTimeout\`、Promise 回调、原生 \`addEventListener\` 里连续调用 \`setState\`，每次都会单独渲染一次。

React 18 起，使用 \`createRoot\` 的应用开启**自动批处理（Automatic Batching）**，上述所有场景都会被合并。这意味着升级后组件渲染次数变少，也意味着以前依赖「每次 setState 都触发一次渲染」的隐式逻辑可能失效。

\`\`\`jsx
import { useState } from 'react';

function BatchDemo() {
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(false);

  async function handleClick() {
    setLoading(true);
    await fetch('/api/user');
    // React 18：以下两次更新合并为一次渲染；React 17 会渲染两次
    setCount((c) => c + 1);
    setLoading(false);
  }

  return (
    <button onClick={handleClick}>
      {loading ? '加载中…' : \`点击次数：\${count}\`}
    </button>
  );
}
\`\`\`

### 2.2 原理：用微任务收拢同一轮更新

React 18 在第一次 \`setState\` 时并不立刻渲染，而是把「执行渲染」安排到当前宏任务的微任务队列末尾。同一轮任务里后续的 \`setState\` 只是把更新压入队列，等到微任务执行时统一处理，于是天然合并成一次。这也解释了为什么 \`await\` 之后的代码仍属于同一轮异步上下文，依然会被批处理。

### 2.3 flushSync：强制同步刷新的逃生舱

需要立刻读取更新后的 DOM 时（测量尺寸、滚动定位、第三方库同步），可以用 \`flushSync\` 包住更新：

\`\`\`jsx
import { flushSync } from 'react-dom';

function CommentList() {
  const listRef = useRef(null);

  function handleAdd(text) {
    flushSync(() => {
      setComments((prev) => [...prev, { id: Date.now(), text }]);
    });
    // 到这里 DOM 已经更新，可以安全测量
    listRef.current?.lastElementChild?.scrollIntoView({ behavior: 'smooth' });
  }

  return <ul ref={listRef}>{/* ... */}</ul>;
}
\`\`\`

滥用它的代价很直接：打破批处理导致多次渲染、同步阻塞绘制、在 render 或生命周期中调用还会触发警告。绝大多数「拿不到新 DOM」的问题，正确解法是把逻辑放进 \`useEffect\` 或事件回调的下一帧，而不是请出 \`flushSync\`。

**取舍**：自动批处理提升性能并保证同一次渲染内的状态一致；\`flushSync\` 用性能换即时性，只应出现在测量、动画衔接等极少数位置。

---

## 三、useTransition：给更新贴上「非紧急」标签

### 3.1 让紧急更新先走

\`useTransition\` 返回 \`[isPending, startTransition]\`。被 \`startTransition\` 包裹的 \`setState\` 会被标记为 TransitionLane，React 可以先渲染紧急更新，再在空闲时渲染过渡更新；如果期间又有新的紧急更新，过渡渲染可以被丢弃重来。

\`\`\`jsx
import { useState, useTransition } from 'react';

function SearchPage() {
  const [keyword, setKeyword] = useState('');
  const [results, setResults] = useState([]);
  const [isPending, startTransition] = useTransition();

  function handleChange(e) {
    const next = e.target.value;
    setKeyword(next); // 紧急：输入框必须跟手
    startTransition(() => {
      setResults(filterLargeList(next)); // 非紧急：结果列表可以稍后
    });
  }

  return (
    <>
      <input value={keyword} onChange={handleChange} />
      {isPending && <span>更新中…</span>}
      <ResultList items={results} />
    </>
  );
}
\`\`\`

输入框的值走紧急 lane，所以敲键盘永远不卡；结果列表走过渡 lane，渲染期间 \`isPending\` 为 \`true\`，可以用来显示一个轻量提示，而不是整页 loading。

### 3.2 适合的场景

- **搜索联想**：输入即时响应，结果列表延迟渲染，避免每次按键都卡住。
- **Tab 切换**：新面板内容较重时，先切换选中态，再渲染面板，用户感知到的是「点击立刻生效」。
- **大列表过滤/排序**：筛选条件立即更新，列表在后台重算。
- **路由跳转**：React Router、Next.js 的路由切换内部就用 transition 包住导航，保持旧页面直到新页面就绪。

### 3.3 不适合的场景

受控输入的双向绑定绝不能整体包进 transition。如果把 \`setKeyword\` 也放进去，React 可能丢弃这次渲染，输入框显示的值会落后于键盘输入，甚至出现「打字回退」：

\`\`\`jsx
// ❌ 反例：把受控输入本身降级
startTransition(() => setKeyword(e.target.value));
\`\`\`

判断标准很简单：**用户正在直接操作、必须马上看到反馈的状态是紧急的；由它派生出来、可以稍后出现的渲染是非紧急的。** transition 包的是后者。

### 3.4 异步 action 的写法

React 18 中 \`startTransition\` 的回调必须是同步的，\`await\` 之后的 \`setState\` 不在过渡上下文里，需要在 await 后再包一次。React 19 支持异步函数，\`isPending\` 会一直保持到 Promise 结束：

\`\`\`jsx
// React 19
startTransition(async () => {
  const data = await fetchResults(next);
  setResults(data);
});
\`\`\`

**取舍**：transition 改善交互响应，但不减少总计算量，也不保证一定延后——如果当前没有更紧急的工作，React 可能立刻渲染。它是调度提示，不是节流器。

---

## 四、useDeferredValue：延迟一个值而不是更新函数

### 4.1 延迟值，让派生渲染降级

\`useDeferredValue\` 接收一个值，返回它的「延迟版本」。首次渲染时两者相同；当值快速变化时，React 先用旧值完成一次紧急渲染，再在后台用新值渲染。它不包裹 setState，因此适合「state 已经在别处更新，只想延迟依赖它的昂贵渲染」。

\`\`\`jsx
import { useDeferredValue, useMemo, useState } from 'react';

function SearchPage() {
  const [keyword, setKeyword] = useState('');
  const deferredKeyword = useDeferredValue(keyword);
  const isStale = keyword !== deferredKeyword;

  const results = useMemo(
    () => filterLargeList(deferredKeyword),
    [deferredKeyword]
  );

  return (
    <>
      <input value={keyword} onChange={(e) => setKeyword(e.target.value)} />
      <div style={{ opacity: isStale ? 0.5 : 1 }}>
        <ResultList items={results} />
      </div>
    </>
  );
}
\`\`\`

这里没有 \`isPending\`，判断「是否在追赶」的方式就是比较新旧值。把 \`opacity\` 调低是一种常见做法：旧结果继续留在屏幕上，只是视觉上提示「正在更新」，比整块替换成骨架屏更平滑。

### 4.2 与 useTransition 的语义对照

| 维度 | useTransition | useDeferredValue |
|------|---------------|------------------|
| 包裹对象 | 更新函数（\`setState\` 调用） | 一个值 |
| 谁触发更新 | 你主动调用 \`startTransition\` | React 在值变化后自动延后 |
| 能否拿到 pending | 有 \`isPending\` | 没有，需自己比较新旧值 |
| 是否要拆 state | 要把紧急与非紧急更新分开 | 不用，原值照常流动 |
| 适用场景 | 事件处理器里决定哪些更新降级 | 已有 state/props，延迟派生渲染 |
| 典型例子 | 搜索、tab、路由跳转 | 大列表、图表、昂贵子组件 |

一个实用细节：\`useDeferredValue\` 的收益依赖子组件被 \`memo\` 包裹。延迟值在紧急渲染中保持不变，\`memo\` 才能让子树跳过渲染；否则父组件每次渲染都会带着新 props 重跑子树。

\`\`\`jsx
const ResultList = memo(function ResultList({ items }) {
  return (
    <ul>
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
});
\`\`\`

### 4.3 怎么选

能拿到 \`setState\`、想把「哪些更新降级」写清楚，就用 \`useTransition\`；值来自 props、来自第三方 store，或者不想拆分 state，就用 \`useDeferredValue\`。两者可以叠加：外层 transition 控制导航，内层 deferred 值控制列表渲染。**取舍**：deferred 值实现侵入性更低，但拿不到 pending 状态；transition 语义更明确，但要求你把更新入口集中到可包裹的位置。

---

## 五、Suspense：代码分割、数据获取与保持旧内容

### 5.1 用途一：代码分割

\`React.lazy\` + \`Suspense\` 是最成熟的用法：模块加载期间渲染 fallback，加载完成后替换为真实组件。它把「等待」变成了声明式 UI，而不是手写 \`loading\` 状态。

\`\`\`jsx
import { lazy, Suspense } from 'react';

const HeavyChart = lazy(() => import('./HeavyChart'));

function Dashboard() {
  return (
    <Suspense fallback={<ChartSkeleton />}>
      <HeavyChart />
    </Suspense>
  );
}
\`\`\`

### 5.2 用途二：数据获取

配合支持 Suspense 的框架（Next.js App Router、Remix、RSC）或 \`use()\`，组件可以「读取」一个 Promise，未就绪时抛给最近的 Suspense 边界：

\`\`\`jsx
import { use } from 'react';

function UserProfile({ userPromise }) {
  const user = use(userPromise); // 未就绪时组件挂起，由外层 Suspense 接管
  return <h2>{user.name}</h2>;
}

<Suspense fallback={<Spinner />}>
  <UserProfile userPromise={fetchUser(id)} />
</Suspense>
\`\`\`

注意不要在没有缓存的情况下直接在 render 里 \`fetchUser(id)\`，每次渲染都会新建 Promise，导致无限挂起。生产中应由框架的路由 loader、RSC 或请求缓存层提供稳定引用；手写 Suspense 数据源主要用于理解机制。

### 5.3 已经在屏幕上的内容不会被隐藏

这是并发与 Suspense 配合最值得讲的行为：如果一个边界**已经展示内容**，此时发生 transition 更新并挂起，React 会保留旧 UI 继续显示，等新内容就绪再切换；只有在非 transition 的紧急更新中挂起，才会回退到 fallback。这避免了「切换 tab 时整块内容闪成 loading」的糟糕体验。

\`\`\`jsx
function Tabs({ tab, children }) {
  return (
    <Suspense fallback={<TabSkeleton />}>
      <div key={tab}>{children}</div>
    </Suspense>
  );
}

// 导航时用 transition 包裹，旧 tab 内容会保留到新内容就绪
startTransition(() => setTab('settings'));
\`\`\`

### 5.4 错误边界配合

Suspense 只处理「等待」，不处理「失败」。请求报错需要 \`ErrorBoundary\` 捕获，通常放在 Suspense 外层，顺序是「错误边界包住 Suspense」，这样一个边界内的加载失败不会拖垮整页：

\`\`\`jsx
<ErrorBoundary fallback={<ErrorView />}>
  <Suspense fallback={<Spinner />}>
    <UserProfile userPromise={userPromise} />
  </Suspense>
</ErrorBoundary>
\`\`\`

**取舍**：粒度越细，加载体验越平滑，但边界过多会让布局跳动、维护成本上升；粒度越粗，代码简单但容易出现整页 skeleton。实践上以「用户注意力区块」为单位划分边界。

---

## 六、React 19：Actions、useOptimistic 与 RSC 边界

### 6.1 Actions 与 useActionState

React 19 把「表单提交」提升为一等公民。\`<form action={fn}>\` 的 action 会接收 \`FormData\`，提交期间自动管理 pending，成功后自动重置非受控表单。\`useActionState\` 进一步把「上一次结果 + 提交函数 + pending」打包返回：

\`\`\`jsx
'use client';
import { useActionState } from 'react';

async function updateName(prevState, formData) {
  const name = String(formData.get('name') ?? '').trim();
  if (!name) return { error: '名称不能为空' };
  const error = await saveName(name);
  return error ? { error } : { ok: true };
}

function NameForm() {
  const [state, formAction, isPending] = useActionState(updateName, { ok: false });

  return (
    <form action={formAction}>
      <input name="name" />
      <button disabled={isPending}>{isPending ? '保存中…' : '保存'}</button>
      {state.error && <p role="alert">{state.error}</p>}
    </form>
  );
}
\`\`\`

相比手写 \`onSubmit\` + \`preventDefault\` + 三个 state，这套 API 让「提交中、成功、失败」变成框架语义，也天然接入 transition 调度。

### 6.2 useOptimistic：先展示结果，失败再回滚

乐观更新指在请求返回前就假设成功并更新 UI。\`useOptimistic\` 接收真实数据和合并函数，返回「乐观视图」与「追加函数」，action 结束后自动回到真实数据：

\`\`\`jsx
'use client';
import { useOptimistic } from 'react';

function MessageList({ messages, sendMessage }) {
  const [optimisticMessages, addOptimistic] = useOptimistic(
    messages,
    (current, text) => [...current, { id: \`tmp-\${current.length}\`, text, sending: true }]
  );

  async function formAction(formData) {
    const text = String(formData.get('text') ?? '');
    addOptimistic(text);
    await sendMessage(text); // 失败时乐观项会自动消失
  }

  return (
    <>
      <ul>
        {optimisticMessages.map((m) => (
          <li key={m.id} style={{ opacity: m.sending ? 0.6 : 1 }}>
            {m.text}
          </li>
        ))}
      </ul>
      <form action={formAction}>
        <input name="text" />
        <button>发送</button>
      </form>
    </>
  );
}
\`\`\`

\`addOptimistic\` 必须在 action 或 transition 内调用，它的生命周期与那次提交绑定，这也是它和普通 \`setState\` 最本质的区别。

### 6.3 use() 与 useFormStatus

\`use()\` 可以读取 Promise 或 Context，并且是 Hooks 规则的例外——允许在条件和循环中调用，但仍必须在组件或 Hook 内。读取 Promise 时配合 Suspense，读取 Context 时可以替代 \`useContext\`。\`useFormStatus\` 则让表单子组件无需层层传 props 就能拿到 \`pending\`：

\`\`\`jsx
'use client';
import { useFormStatus } from 'react-dom';

function SubmitButton() {
  const { pending } = useFormStatus();
  return <button disabled={pending}>{pending ? '提交中…' : '提交'}</button>;
}
\`\`\`

注意它从 \`react-dom\` 导入，且只对最近的 \`<form>\` 生效，放在表单外部读不到状态。

### 6.4 RSC 与 'use client' 边界

Server Components 只在服务端执行，不能使用 state、effect 和浏览器 API，但可以直接读数据库、访问内部服务，并且不进入客户端 bundle。文件顶部写 \`'use client'\` 表示「从这里开始是客户端边界」，该文件及其导入的模块都会被打包到浏览器。RSC 与 Client Component 的组合把数据获取推到了服务端，客户端只负责交互，这是 React 19 对数据流最大的简化。

### 6.5 ref 作为 prop 与文档元数据

React 19 中函数组件可以直接接收 \`ref\`，不再需要 \`forwardRef\`；\`ref\` 回调还可以返回清理函数。\`<title>\`、\`<meta>\`、\`<link>\` 写在组件里会被自动提升到 \`<head>\`：

\`\`\`jsx
function Input({ ref, ...props }) {
  return <input ref={ref} {...props} />;
}

function ArticlePage({ title }) {
  return (
    <>
      <title>{title}</title>
      <meta name="description" content="React 19 文档元数据示例" />
      <article>{/* ... */}</article>
    </>
  );
}
\`\`\`

### 6.6 串起来：表单提交 + 乐观更新

把 Actions、\`useActionState\`、\`useOptimistic\` 组合，就是一个完整的「发布评论」流程：提交时立刻插入一条半透明评论，失败则回滚并提示错误：

\`\`\`jsx
'use client';
import { useActionState, useOptimistic } from 'react';

export default function CommentBox({ comments, addComment }) {
  const [optimisticComments, appendOptimistic] = useOptimistic(
    comments,
    (list, text) => [...list, { id: \`tmp-\${list.length}\`, text, pending: true }]
  );

  const [error, submitAction, isPending] = useActionState(async (_prev, formData) => {
    const text = String(formData.get('text') ?? '').trim();
    if (!text) return '评论不能为空';
    appendOptimistic(text);
    try {
      await addComment(text);
      return null;
    } catch {
      return '提交失败，请重试';
    }
  }, null);

  return (
    <section>
      <ul>
        {optimisticComments.map((c) => (
          <li key={c.id} style={{ opacity: c.pending ? 0.6 : 1 }}>
            {c.text}
          </li>
        ))}
      </ul>
      <form action={submitAction}>
        <input name="text" disabled={isPending} />
        <button disabled={isPending}>{isPending ? '发布中…' : '发布'}</button>
      </form>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
\`\`\`

**取舍**：Actions 减少了样板代码，但把控制权交给框架，复杂交互（多步向导、跨表单联动）仍可能需要手写状态；乐观更新提升感知速度，但必须设计好失败回滚与重复提交防护。

---

## 面试可讲点

### 1. 什么是并发渲染，为什么需要可中断渲染？

- **问题**：同步递归渲染会形成一个长任务占满主线程，大组件树更新时输入事件被阻塞，表现为掉帧和输入延迟。
- **方案**：Fiber 把渲染拆成工作单元，时间切片定期让出主线程，lane 模型按优先级调度，紧急更新插队、过渡渲染可被丢弃重来。
- **取舍**：并发不是多线程，换来的是响应性而非吞吐量；总渲染时间可能变长，且 render 必须保持纯函数才能安全重放。

### 2. useTransition 和 useDeferredValue 有什么区别？

- **问题**：两者都能降级渲染，但一个包裹更新函数，一个延迟值，选错会导致拿不到 pending 或被迫拆分 state。
- **方案**：能控制 \`setState\` 时用 \`startTransition\` 并读取 \`isPending\`；值来自 props/store 或不想拆 state 时用 \`useDeferredValue\`，通过新旧值比较判断是否在追赶。
- **取舍**：transition 语义明确但要求集中更新入口；deferred 值侵入性低但没有 pending，且需要 \`memo\` 子组件才能省下渲染。

### 3. React 18 的自动批处理改变了什么，flushSync 该不该用？

- **问题**：React 17 只在事件和生命周期内批处理，Promise、\`setTimeout\`、原生监听里的多次 \`setState\` 会多次渲染。
- **方案**：React 18 用微任务收拢同一轮更新，所有回调统一批处理；需要即时 DOM 时用 \`flushSync\` 局部逃逸，并接受额外渲染。
- **取舍**：批处理提升性能、保证状态一致，但依赖「每次更新都渲染」的旧逻辑会失效；\`flushSync\` 应严格限制在测量和动画衔接场景。

### 4. Suspense 的 fallback 什么时候出现，为什么已展示的内容不会被隐藏？

- **问题**：误以为任何挂起都会闪成 loading，导致 tab 切换、分页时整块内容被替换。
- **方案**：紧急更新中挂起回退到 fallback；transition 更新中挂起则保留旧 UI，等新内容就绪再切换。加载态交给 Suspense，错误交给外层 ErrorBoundary。
- **取舍**：边界越细体验越平滑但布局易跳动，越粗实现简单但容易整页 skeleton，应按注意力区块划分。

### 5. React 19 最重要的变化是什么？

- **问题**：容易背成 API 清单，说不出它对数据流和架构的影响。
- **方案**：用 RSC 把数据获取移到服务端、用 \`'use client'\` 划清边界；用 Actions + \`useActionState\` + \`useOptimistic\` + \`useFormStatus\` 把表单的 pending、错误、乐观更新变成框架语义；\`use()\` 统一 Promise/Context 读取，\`ref\` 可直接作为 prop。
- **取舍**：样板代码显著减少，但控制权更多交给框架，复杂交互仍需手写状态；采用 RSC 需要服务端运行时与构建链路配套。

### 6. 并发特性落地的口诀是什么？

- **问题**：记住了 API，却不知道在业务里该给谁降级。
- **方案**：先做「紧急 vs 非紧急」的优先级分层——用户直接操作、必须立即可见的状态走紧急 lane；由它派生、可以稍后出现的渲染走 transition/deferred。再把 Suspense 边界按用户注意力区块切分。
- **取舍**：分层越清晰，交互越跟手，但代码需要显式区分更新入口；把所有更新都包 transition 等于没有优先级，反而制造输入回退的 bug。
`;export{n as default};
