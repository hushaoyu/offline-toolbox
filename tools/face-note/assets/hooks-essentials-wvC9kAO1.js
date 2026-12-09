const n=`---
title: "Hooks 使用全解：useState/useEffect 与副作用管理"
category: "React"
tags: ["react", "hooks", "usestate", "useeffect", "closure"]
difficulty: "中等"
---

# Hooks 使用全解：useState/useEffect 与副作用管理

> **本文目标**：建立 Hooks 的使用层心智模型——为什么有调用规则、\`useState\` 的更新与闭包行为、\`useEffect\` 的同步语义、异步竞态处理，以及如何抽象自定义 Hook。  
> **面试定位**：初中级到高级前端的必考区，重点不是背 API，而是解释「为什么这样写会错」。

---

## 目录

1. [Hooks 规则的本质：为什么顺序不能乱](#一hooks-规则的本质为什么顺序不能乱)
2. [useState：批处理、函数式更新与闭包陷阱](#二usestate批处理函数式更新与闭包陷阱)
3. [useEffect：与外部系统同步的心智模型](#三useeffect与外部系统同步的心智模型)
4. [数据请求的竞态处理](#四数据请求的竞态处理)
5. [自定义 Hooks 的抽象与设计原则](#五自定义-hooks-的抽象与设计原则)
6. [常见面试追问清单](#六常见面试追问清单)
7. [面试可讲点](#面试可讲点)

---

## 一、Hooks 规则的本质：为什么顺序不能乱

### 1.1 问题：条件调用会发生什么

React 官方规则只有两条：**只在顶层调用**、**只在 React 函数组件或自定义 Hook 中调用**。违反第一条最常见的写法就是在 \`if\` 里调用：

\`\`\`jsx
function Profile({ isLogin }) {
  // ❌ 反例：条件调用 Hook
  if (isLogin) {
    const [name, setName] = useState('guest');
  }

  const [age, setAge] = useState(18);

  return <p>{age}</p>;
}
\`\`\`

首次渲染 \`isLogin = true\`，Hook 调用序列是 \`[name, age]\`；某次渲染 \`isLogin = false\`，序列变成 \`[age]\`。此时 \`useState(18)\` 读到的是上一次 \`name\` 所在的槽位，\`age\` 实际拿到了 \`name\` 的值，而 \`setAge\` 会去改 \`name\` 的状态。再切回 \`true\`，React 直接抛出 \`Rendered more hooks than during the previous render\`。循环、\`try/catch\`、提前 \`return\` 之后调用 Hook，本质都是同一个问题。

### 1.2 机制：按调用顺序索引的链表

每个函数组件对应的 Fiber 节点上有一个 \`memoizedState\` 字段，Hooks 以**单向链表**形式挂在这里，每个节点保存自己的状态、更新队列和 \`next\` 指针。渲染时 React 用一个游标按顺序读取：第 1 个 \`useState\` 取第 1 个节点，第 2 个取第 2 个，**靠位置而不是变量名匹配**。

\`useState\` 返回的 \`setState\` 在创建时就已经绑定了当前 Hook 节点的更新队列，所以即使你把 \`setState\` 存起来异步调用，它也知道该更新哪份状态——但前提是下次渲染时 Hook 顺序没变。（链表结构本身在《React 源码核心》一文已展开，这里只记结论。）

### 1.3 ESLint 插件在做什么

\`eslint-plugin-react-hooks\` 提供两条规则：

- \`rules-of-hooks\`：静态分析 AST，检查 Hook 调用点是否位于条件、循环、嵌套函数中，是否在组件/Hook 之外。
- \`exhaustive-deps\`：检查 \`useEffect\`、\`useMemo\`、\`useCallback\` 的依赖数组是否遗漏了回调中读取的响应式值。

自定义 Hook 并不是「逃逸通道」：它会被内联进调用者的 Hook 序列，所以自定义 Hook 内部同样不能条件调用，名字也必须以 \`use\` 开头，否则 lint 无法识别。

**取舍**：\`rules-of-hooks\` 的告警几乎不应该关闭，关闭等于放弃顺序保证；\`exhaustive-deps\` 偶尔可以用注释豁免，但必须先确认「补上依赖会导致什么」，而不是嫌它烦。

---

## 二、useState：批处理、函数式更新与闭包陷阱

### 2.1 批处理：多次 setState 只渲染一次

React 18 起，使用 \`createRoot\` 的应用开启了**自动批处理（Automatic Batching）**：无论在 React 事件、\`setTimeout\`、Promise 回调还是原生事件监听中，同一轮任务里的多次 \`setState\` 都会合并成一次渲染。React 17 及以前只在 React 合成事件和生命周期里批处理，Promise 回调中的更新会各渲染一次。

\`\`\`jsx
function SearchBox() {
  const [loading, setLoading] = useState(false);
  const [list, setList] = useState([]);

  async function handleSearch(keyword) {
    setLoading(true);
    const res = await fetch(\`/api/search?q=\${encodeURIComponent(keyword)}\`);
    const data = await res.json();
    // React 18：setList 与 setLoading 合并为一次渲染
    setList(data);
    setLoading(false);
  }

  return (
    <button onClick={() => handleSearch('react')}>
      {loading ? '搜索中…' : \`共 \${list.length} 条\`}
    </button>
  );
}
\`\`\`

需要立刻拿到更新后的 DOM 时可以用 \`flushSync\` 强制同步刷新，但它会破坏批处理、带来额外渲染，只适合测量、滚动定位等极少数场景。

### 2.2 函数式更新：新状态依赖旧状态时必须用

\`\`\`jsx
function Counter() {
  const [count, setCount] = useState(0);

  // ❌ 反例：三次都基于本次渲染的 count 计算
  const addThree = () => {
    setCount(count + 1);
    setCount(count + 1);
    setCount(count + 1); // 最终只 +1
  };

  return <button onClick={addThree}>{count}</button>;
}
\`\`\`

原因：一次渲染中的 \`count\` 是常量快照，三次调用都计算成 \`0 + 1\`，后一次覆盖前一次。改成函数式更新后，React 会把 updater 依次排队执行，每次拿到上一次的结果：

\`\`\`jsx
const addThree = () => {
  setCount((c) => c + 1);
  setCount((c) => c + 1);
  setCount((c) => c + 1); // 结果 +3
};
\`\`\`

updater 必须是**纯函数**：不要在里面发请求、改外部变量或直接修改旧对象，React 在开发模式下可能重复调用它。

### 2.3 stale closure：定时器里永远读到旧值

这是 Hooks 最经典的陷阱，完整示例如下：

\`\`\`jsx
function Timer() {
  const [count, setCount] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setCount(count + 1); // ❌ 永远读到首次渲染的 count = 0
    }, 1000);
    return () => clearInterval(id);
  }, []); // 空依赖：effect 只创建一次

  return <h1>{count}</h1>;
}
\`\`\`

effect 回调在首次渲染时创建，闭包捕获了那一次的 \`count = 0\`；\`[]\` 让 effect 不再重建，于是定时器里的 \`count\` 永远停在 0，界面始终显示 1。三种解法对应三种取舍：

**解法一：函数式更新**（只需基于旧值计算时首选）

\`\`\`jsx
useEffect(() => {
  const id = setInterval(() => {
    setCount((c) => c + 1); // ✅ 不依赖外部 count
  }, 1000);
  return () => clearInterval(id);
}, []);
\`\`\`

**解法二：useRef 保存最新值**（副作用里需要读取最新 state/props 做判断或上报时）

\`\`\`jsx
function Timer() {
  const [count, setCount] = useState(0);
  const countRef = useRef(count);

  useEffect(() => {
    countRef.current = count; // 每次提交后同步最新值
  }, [count]);

  useEffect(() => {
    const id = setInterval(() => {
      setCount(countRef.current + 1); // ✅ 读到最新值
    }, 1000);
    return () => clearInterval(id);
  }, []);

  return <h1>{count}</h1>;
}
\`\`\`

**解法三：修正依赖**（逻辑确实依赖某个值时）

\`\`\`jsx
useEffect(() => {
  const id = setInterval(() => {
    setCount(count + 1); // ✅ count 在依赖里，effect 每次重建
  }, 1000);
  return () => clearInterval(id);
}, [count]);
\`\`\`

代价是每次 \`count\` 变化都会清掉并重建定时器，计时会漂移；高频变化时不如改用 \`setTimeout\` 链或配合节流。

React 19.2 起还提供了 \`useEffectEvent\`，用于在 effect 中读取最新值而不把它写进依赖：

\`\`\`jsx
import { useEffect, useEffectEvent, useState } from 'react';

function Timer() {
  const [count, setCount] = useState(0);
  const onTick = useEffectEvent(() => {
    setCount(count + 1); // 读取最新 count，但不进入依赖数组
  });

  useEffect(() => {
    const id = setInterval(onTick, 1000);
    return () => clearInterval(id);
  }, []);

  return <h1>{count}</h1>;
}
\`\`\`

它只能被 effect 调用，不能当普通事件处理器传给子组件，使用时注意团队对版本的接受度。

**取舍**：函数式更新最简单，但只能处理「新值由旧值推导」；\`useRef\` 通用，但多一次同步 effect，且属于逃生舱；修正依赖最符合 React 语义，代价是重跑；\`useEffectEvent\` 最干净，但属于较新 API。

---

## 三、useEffect：与外部系统同步的心智模型

### 3.1 不是生命周期，而是「同步」

把 \`useEffect\` 理解成 \`componentDidMount\` / \`componentDidUpdate\` 的组合，是大多数 bug 的源头。更准确的说法是：**每次渲染产出一份快照，effect 描述如何让外部系统与这份快照保持一致，清理函数描述如何撤销上一次同步。**

以聊天室为例，正确的心智不是「挂载时连接、卸载时断开」，而是「连接必须与当前 \`roomId\` 匹配」：

\`\`\`jsx
useEffect(() => {
  const connection = createConnection(serverUrl, roomId);
  connection.connect();
  return () => connection.disconnect();
}, [roomId]);
\`\`\`

\`roomId\` 变化时，旧连接先断开、新连接再建立，这个行为是「同步」模型自然推导出来的；如果按生命周期思考，很容易漏掉「更新时重连」。

### 3.2 执行时机：render → commit → layout effect → 绘制 → effect

一次更新的顺序可以简化为：

\`\`\`text
render（纯计算，可中断/重放）
  → commit（把 DOM 变更一次性写入）
  → useLayoutEffect（同步执行，阻塞绘制）
  → 浏览器绘制
  → useEffect（异步调度，通常绘制后执行）
\`\`\`

- \`useLayoutEffect\` 在 DOM 变更后、浏览器绘制前**同步**执行，适合测量布局、读取 \`scrollTop\`、在用户看到之前修正位置，避免闪烁。它会阻塞绘制，不要在里面做重活。
- \`useEffect\` 在提交后异步执行，适合订阅、请求、日志等不阻塞首屏的工作。
- 服务端渲染时 \`useLayoutEffect\` 不会执行并给出警告，同构项目通常封装一个 \`useIsomorphicLayoutEffect\` 降级为 \`useEffect\`。

### 3.3 清理函数什么时候执行

清理函数有两个触发点：**依赖变化导致 effect 重新执行之前**，以及**组件卸载时**。开发环境的 \`StrictMode\` 还会额外做一次「挂载 → 清理 → 再挂载」，用来暴露清理不完整的问题（见 6.4）。

清理必须与副作用对称：订阅了就要退订，开了定时器就要清掉，加了监听就要移除。每次 effect 的清理闭包捕获的是**它自己那次渲染**的值，这也是为什么「每次连接对应自己的断开」能正确工作。

### 3.4 依赖数组的三种语义

| 写法 | 语义 | 执行时机 |
|------|------|---------|
| 不传 | 每次渲染后都执行 | 每次 commit 后 |
| \`[]\` | 只在挂载后执行一次 | 卸载时执行清理 |
| \`[a, b]\` | \`a\` 或 \`b\` 变化时执行 | 用 \`Object.is\` 比较 |

三种典型陷阱：

**陷阱一：省略依赖 + 内部无条件 setState → 死循环**

\`\`\`jsx
useEffect(() => {
  setCount(count + 1); // ❌ 不传依赖，每次渲染都执行，又触发渲染
});
\`\`\`

**陷阱二：依赖里放每次新建的对象/函数 → 无限重跑**

\`\`\`jsx
function Chat({ roomId }) {
  // ❌ 每次渲染都是新对象
  const options = { serverUrl: 'wss://chat.example.com' };

  useEffect(() => {
    const connection = createConnection(options);
    connection.connect();
    return () => connection.disconnect();
  }, [options]); // 引用每次变化 → 反复断开重连
}
\`\`\`

修复方式是稳定引用或只依赖原始值：

\`\`\`jsx
const options = { serverUrl: 'wss://chat.example.com' }; // 移到组件外

useEffect(() => {
  const connection = createConnection(options);
  connection.connect();
  return () => connection.disconnect();
}, [roomId]); // 只依赖真正会变化的原始值
\`\`\`

**陷阱三：空数组里读 props/state → 闭包冻结**，即 2.3 的 stale closure。

依赖数组不是「调度开关」，而是**正确性声明**：它告诉 React 这个 effect 用到了哪些响应式值。少写不是优化，是隐藏 bug；多写导致频繁重跑时，应该重构 effect（拆分、函数式更新、把函数移进 effect、用 ref 或 \`useEffectEvent\`），而不是删依赖。

### 3.5 取舍

- 按「关注点」拆 effect，一个 effect 只做一件事，而不是按生命周期合并。
- 能在渲染中算出的派生值不要用 effect 同步 state，能放在事件处理器里的逻辑不要放进 effect。
- \`useLayoutEffect\` 只在必须避免闪烁时使用，其余一律 \`useEffect\`。

---

## 四、数据请求的竞态处理

### 4.1 问题：晚到的旧响应覆盖新结果

搜索框每次输入都发请求，但网络无法保证顺序：输入 \`a\` 的响应可能比 \`ab\` 更晚返回。

\`\`\`jsx
function Search() {
  const [keyword, setKeyword] = useState('');
  const [result, setResult] = useState([]);

  useEffect(() => {
    fetch(\`/api/search?q=\${encodeURIComponent(keyword)}\`)
      .then((res) => res.json())
      .then((data) => setResult(data)); // ❌ 旧请求晚到会覆盖新结果
  }, [keyword]);

  return (
    <>
      <input value={keyword} onChange={(e) => setKeyword(e.target.value)} />
      <ul>{result.map((item) => <li key={item.id}>{item.title}</li>)}</ul>
    </>
  );
}
\`\`\`

这是典型的 **race condition**：effect 之间没有先后保护，先发出的请求不一定先返回。两种常见解法：

### 4.2 ignore 标记法：丢弃过期结果

\`\`\`jsx
useEffect(() => {
  let ignore = false;

  async function run() {
    const res = await fetch(\`/api/search?q=\${encodeURIComponent(keyword)}\`);
    const data = await res.json();
    if (!ignore) {
      setResult(data); // ✅ 只有最后一次 effect 的结果会落地
    }
  }
  run();

  return () => {
    ignore = true; // 下一次 effect 执行前，先把上一次标记为过期
  };
}, [keyword]);
\`\`\`

依赖变化时，React 先执行上一次 effect 的清理，把它的 \`ignore\` 置为 \`true\`，旧请求返回后就不再写入状态。优点是简单、对任何异步操作都适用；缺点是请求仍然完整发出和下载，只是结果被丢弃。

### 4.3 AbortController：真正取消请求

\`\`\`jsx
useEffect(() => {
  const controller = new AbortController();

  async function run() {
    try {
      const res = await fetch(\`/api/search?q=\${encodeURIComponent(keyword)}\`, {
        signal: controller.signal,
      });
      const data = await res.json();
      setResult(data);
    } catch (err) {
      // 主动取消会抛 AbortError，属于预期行为，不应展示给用户
      if (err.name !== 'AbortError') setError(err);
    }
  }
  run();

  return () => controller.abort();
}, [keyword]);
\`\`\`

\`controller.abort()\` 会让 \`fetch\` 以 \`AbortError\` 拒绝，网络请求被真正终止，节省带宽；但必须显式过滤掉这个错误，否则会把取消当成失败展示。注意 \`signal\` 只能取消支持它的 API，取消发生在读取 body 时也要走同一套错误分支。

**取舍**：\`ignore\` 标记零依赖、通用，但浪费一次请求；\`AbortController\` 真正省流量，但需要错误分支，且只适用于支持 \`signal\` 的接口。生产中更常见的是用 TanStack Query / SWR 统一处理缓存、去重、重试和竞态；手写 effect 请求主要用于理解原理和简单场景。无论哪种方案，配合输入防抖都能从源头减少请求。

---

## 五、自定义 Hooks 的抽象与设计原则

### 5.1 设计原则

自定义 Hook 本质是一个以 \`use\` 开头、内部可以调用其他 Hook 的普通函数。几条实用原则：

- **单一职责**：一个 Hook 只解决一件事（请求、监听、本地存储），不要把无关状态塞在一起。
- **调用规则不变**：内部同样不能条件调用，调用方也必须无条件调用。
- **状态隔离**：每次调用都拥有独立的状态，不是单例，两个组件调用同一个 Hook 互不影响。
- **输入输出清晰**：参数用对象便于扩展，返回值按场景选元组或对象。
- **把清理逻辑封装在内部**：调用方不应该再关心退订、取消请求。

### 5.2 示例：useFetch

\`\`\`tsx
import { useEffect, useState } from 'react';

interface UseFetchResult<T> {
  data: T | null;
  error: Error | null;
  loading: boolean;
}

function useFetch<T>(url: string): UseFetchResult<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    fetch(url, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(\`HTTP \${res.status}\`);
        return res.json() as Promise<T>;
      })
      .then((json) => setData(json))
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === 'AbortError') return;
        setError(err instanceof Error ? err : new Error(String(err)));
      })
      .finally(() => {
        // 已被取消时不要改动 loading，否则会污染新一轮请求的状态
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [url]);

  return { data, error, loading };
}
\`\`\`

调用方只关心结果，不关心竞态和清理：

\`\`\`tsx
function UserCard({ id }: { id: number }) {
  const { data, error, loading } = useFetch<User>(\`/api/users/\${id}\`);

  if (loading) return <p>加载中…</p>;
  if (error) return <p>出错了：{error.message}</p>;
  return <h2>{data?.name}</h2>;
}
\`\`\`

### 5.3 示例：useEventListener

\`\`\`tsx
import { useEffect, useRef } from 'react';

function useEventListener<K extends keyof WindowEventMap>(
  type: K,
  handler: (event: WindowEventMap[K]) => void
): void {
  const savedHandler = useRef(handler);

  useEffect(() => {
    savedHandler.current = handler;
  }, [handler]);

  useEffect(() => {
    const listener = (event: WindowEventMap[K]) => {
      savedHandler.current(event);
    };
    window.addEventListener(type, listener);
    return () => window.removeEventListener(type, listener);
  }, [type]);
}
\`\`\`

组件里传入的 \`handler\` 通常是每次渲染新建的函数，如果直接写进依赖，监听会被反复解绑重绑。用 ref 保存最新处理器、只依赖 \`type\`，既保证读到最新 props，又保持订阅稳定——这正是 2.3 中「最新值 ref」模式的通用化。代价是处理器更新不再触发重新订阅，调试时需要意识到这一点。

\`\`\`tsx
function useWindowWidth() {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEventListener('resize', () => setWidth(window.innerWidth));
  return width;
}
\`\`\`

### 5.4 返回元组还是对象

\`\`\`tsx
const [value, setValue] = useLocalStorage('theme', 'light'); // 元组
const { data, loading, error } = useFetch(url);              // 对象
\`\`\`

- **元组**：适合「一个值 + 一个操作」这种类似 \`useState\` 的配对，调用方可以自由重命名，写法简洁；缺点是顺序即契约，中间插入元素会破坏调用方。
- **对象**：字段有名字、顺序无关、易于扩展和废弃字段，字段多或有可选值时应优先选它。

经验规则：两三个紧密相关的值用元组，其余用对象。

**取舍**：抽象本身有成本。重复出现两次以上、或 effect 逻辑复杂（订阅、竞态、清理）时才值得抽 Hook；不要为了「看起来优雅」把每个 \`useState\` 都包一层。Hook 应该隐藏复杂度，而不是隐藏控制流。

---

## 六、常见面试追问清单

### 6.1 setState 是同步还是异步？

准确说法是「**批处理 + 调度**」，而不是简单的同步/异步。调用 \`setState\` 后状态不会立刻改变，React 只是把更新入队并在合适的时机触发重渲染，因此紧接着读取 state 拿到的仍是旧值：

\`\`\`jsx
function handleClick() {
  setCount(count + 1);
  console.log(count); // 仍是旧值
}
\`\`\`

React 18 的自动批处理覆盖事件、Promise、\`setTimeout\` 和原生监听；确实需要同步刷新时用 \`flushSync\`，但应视为逃生舱。类组件的 \`setState\` 第二个回调、Hooks 中的 \`useEffect\`，都是在渲染提交后才能读到新值。

**取舍**：批处理减少渲染次数、保证一次渲染内的状态一致；\`flushSync\` 能拿到即时 DOM，但会放弃这些收益。

### 6.2 useEffect 和 useLayoutEffect 有什么区别？

执行时机不同：\`useLayoutEffect\` 在 DOM 变更后、浏览器绘制前**同步**执行；\`useEffect\` 在绘制后异步执行。需要测量 DOM、避免视觉闪烁（如 tooltip 定位、滚动位置恢复）时用前者；订阅、请求、日志用后者。前者阻塞绘制，滥用会拖慢首屏；服务端渲染时它不执行并告警，需要降级处理。

### 6.3 依赖数组为什么不能「撒谎」？

effect 回调捕获的是某一次渲染的快照。漏写依赖意味着 effect 继续使用旧快照里的 props/state，形成 stale closure——定时器读到旧计数、WebSocket 回调读到旧用户 ID，都属于此类。\`exhaustive-deps\` 就是在帮你找这些遗漏。

如果补上依赖导致 effect 频繁重跑，正确做法是重构：新值由旧值推导就用函数式更新，函数依赖用 \`useCallback\`/移到 effect 内部，只需读最新值就用 ref 或 \`useEffectEvent\`，而不是删掉依赖。**取舍**：补依赖保证正确性但可能增加执行频率；优化执行频率不能以正确性为代价。

### 6.4 StrictMode 下 effect 为什么执行两次？

这是开发模式下的刻意行为（React 18 起）：StrictMode 会模拟「挂载 → 卸载 → 再挂载」，同时可能重复调用 reducer、state 初始化函数，用来暴露清理不完整、副作用不幂等的问题。生产环境只执行一次。

正确的应对是让 effect 具备对称的清理逻辑、能承受重复执行，而不是移除 StrictMode 或加标记绕过。**取舍**：开发期多一次执行会带来噪音，但能提前发现真实的内存泄漏和订阅残留。

### 6.5 自定义 Hook 和普通工具函数有什么区别？

自定义 Hook 内部可以调用其他 Hook、访问组件状态与生命周期；普通函数不行。自定义 Hook 必须在渲染期间按规则调用，普通工具函数随处可调。它不是「共享状态」的手段——两个组件调用同一个 Hook 得到的是两份独立状态，共享状态仍然要靠 Context 或状态管理库。

---

## 面试可讲点

### 1. 为什么 Hooks 不能条件调用？

- **问题**：状态与 Hook 按调用顺序一一对应，条件调用会让下一次渲染的索引错位，状态串台甚至直接报错。
- **方案**：始终在顶层调用；条件逻辑放到 Hook 内部（如 \`useState\` 的初始值、effect 内的分支），用 \`rules-of-hooks\` 静态检查兜底。
- **取舍**：规则限制了写法自由度，但换来了可预测的状态映射，关闭该规则几乎总是错误选择。

### 2. 定时器里读到旧 state 怎么办？

- **问题**：effect 闭包捕获首次渲染的 state，空依赖让闭包永不更新。
- **方案**：优先函数式更新；需要读最新值做判断时用 ref 镜像；逻辑确实依赖该值时补全依赖；新版可用 \`useEffectEvent\`。
- **取舍**：函数式更新最轻但只适用于「由旧值推导」；ref 通用但多一次同步；补依赖最正确但会重建定时器、产生漂移。

### 3. useEffect 的依赖数组该怎么写？

- **问题**：漏写依赖造成 stale closure，多写或写不稳定引用造成无限重跑。
- **方案**：声明回调中读取的所有响应式值；不稳定对象移到组件外或用 \`useMemo\` 稳定；按关注点拆分 effect。
- **取舍**：依赖是正确性声明而非调度开关，优化执行频率应靠重构，不能靠删依赖。

### 4. 搜索请求的竞态怎么处理？

- **问题**：网络返回顺序不确定，旧请求晚到会覆盖新结果。
- **方案**：cleanup 中置 \`ignore\` 标记丢弃过期结果；或用 \`AbortController\` 真正取消请求并过滤 \`AbortError\`。
- **取舍**：ignore 简单通用但浪费一次下载；Abort 节省流量但需要错误分支；生产可交给 TanStack Query/SWR 统一处理。

### 5. useEffect 和 useLayoutEffect 怎么选？

- **问题**：两者都能执行副作用，但时机不同。
- **方案**：需要测量 DOM、避免闪烁用 \`useLayoutEffect\`；订阅、请求、日志用 \`useEffect\`；SSR 场景降级为 \`useEffect\`。
- **取舍**：layout effect 同步阻塞绘制，能保证视觉一致但牺牲性能，非必要不用。

### 6. StrictMode 下 effect 为什么跑两次？

- **问题**：开发环境看到挂载、清理、再挂载，误以为代码有 bug。
- **方案**：理解这是刻意模拟卸载，用于检验清理是否对称、副作用是否幂等；修复清理逻辑而非关闭 StrictMode。
- **取舍**：开发期多一次执行带来噪音，但能提前暴露订阅泄漏和不可重入的副作用。
`;export{n as default};
