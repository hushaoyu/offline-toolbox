const n=`---
title: "Hooks 进阶：useMemo/useCallback/useRef 与自定义 Hooks"
category: "React"
tags: ["react", "hooks", "usememo", "usecallback", "useref"]
difficulty: "中等"
---

# Hooks 进阶：useMemo/useCallback/useRef 与自定义 Hooks

> **本文目标**：把「记忆化三兄弟」串成一条因果链——性能优化只有在引用稳定、且子组件真的做了浅比较时才成立；同时讲清 \`useRef\` 的两种形态、受控与非受控的边界、\`useReducer\` 的适用场景，并落地两个可复用的自定义 Hook。  
> **面试定位**：中高级前端高频追问区，考察点是「你的优化有没有依据」和「状态设计是否清晰」，而不是复述 API 签名。

---

## 目录

1. [记忆化三兄弟：useMemo、useCallback 与 React.memo](#一记忆化三兄弟usememousecallback-与-reactmemo)
2. [useRef：DOM 引用与可变容器](#二userefdom-引用与可变容器)
3. [受控组件与非受控组件](#三受控组件与非受控组件)
4. [useReducer：状态逻辑的收敛](#四usereducer状态逻辑的收敛)
5. [useTransition 与 useDeferredValue 的定位](#五usetransition-与-usedeferredvalue-的定位)
6. [自定义 Hooks 的设计与实战](#六自定义-hooks-的设计与实战)
7. [面试可讲点](#面试可讲点)

---

## 一、记忆化三兄弟：useMemo、useCallback 与 React.memo

### 1.1 三个 API 各自缓存什么

三者经常被混为一谈，其实缓存的对象完全不同：

- \`useMemo(fn, deps)\` 缓存 **fn 的返回值**，也就是一个计算结果。依赖不变时直接复用上一次的值，不再执行 \`fn\`。
- \`useCallback(fn, deps)\` 缓存 **fn 本身的引用**，本质是 \`useMemo(() => fn, deps)\` 的语法糖。依赖不变时返回同一个函数对象。
- \`React.memo(Component)\` 缓存 **组件的渲染结果**，当父组件重新渲染时，先浅比较新旧 props，全部相等就跳过子组件渲染，直接复用上一次的子树。

前两个发生在「值」的层面，第三个发生在「组件」的层面。它们单独使用往往没有收益，只有串起来才构成完整的优化链条。

### 1.2 可复现的 memo 失效

先看一个「加了 memo 却依然重渲染」的最小示例：

\`\`\`tsx
import { memo, useState } from 'react';

interface ChildProps {
  config: { theme: string };
  onSelect: (id: number) => void;
}

const Child = memo(function Child({ config, onSelect }: ChildProps) {
  console.log('Child render');
  return <button onClick={() => onSelect(1)}>{config.theme}</button>;
});

function Parent() {
  const [count, setCount] = useState(0);

  // ❌ 每次渲染都会新建对象和函数，引用必然变化
  const config = { theme: 'dark' };
  const handleSelect = (id: number) => console.log('select', id);

  return (
    <>
      <button onClick={() => setCount((c) => c + 1)}>parent: {count}</button>
      <Child config={config} onSelect={handleSelect} />
    </>
  );
}
\`\`\`

点击父组件按钮，父组件重渲染，\`config\` 和 \`handleSelect\` 都是新的引用。\`memo\` 做的是浅比较：\`prevProps.config === nextProps.config\` 为 \`false\`，于是 \`Child\` 继续渲染，\`console.log('Child render')\` 每次都会打印。这就是「memo 失效」。

修复方式就是让传下去的引用稳定：

\`\`\`tsx
import { memo, useCallback, useMemo, useState } from 'react';

function Parent() {
  const [count, setCount] = useState(0);

  const config = useMemo(() => ({ theme: 'dark' }), []);
  const handleSelect = useCallback((id: number) => console.log('select', id), []);

  return (
    <>
      <button onClick={() => setCount((c) => c + 1)}>parent: {count}</button>
      <Child config={config} onSelect={handleSelect} />
    </>
  );
}
\`\`\`

现在父组件因 \`count\` 重渲染时，两个 props 的引用都没变，\`memo\` 浅比较通过，\`Child\` 被跳过。完整的因果链可以画成这样：

\`\`\`text
                         ┌─ 内联对象/函数 ──→ props 引用变化 ──→ 浅比较不等 ──→ 子组件重渲染
state 变化 ─→ 父重渲染 ─┤
                         └─ useMemo/useCallback ─→ 引用稳定 ──→ 浅比较相等 ──→ 复用上次结果
\`\`\`

所以结论很明确：**\`useCallback\` 的价值不在「函数变快了」，而在「引用不变，让下游的 \`memo\` 或依赖数组不会被动失效」。** 如果子组件本身没有 \`memo\`，或者子组件渲染成本极低，那么包一层 \`useCallback\` 只是多存了一个闭包，收益为零甚至为负。

### 1.3 useMemo 真正该用的地方

\`useMemo\` 最正当的用途是缓存**计算量确实大**的派生值，而不是给每个对象套壳：

\`\`\`tsx
function ProductList({ products, keyword }: { products: Product[]; keyword: string }) {
  const filtered = useMemo(() => {
    console.log('filtering...');
    return products.filter((item) => item.name.includes(keyword));
  }, [products, keyword]);

  return (
    <ul>
      {filtered.map((item) => (
        <li key={item.id}>{item.name}</li>
      ))}
    </ul>
  );
}
\`\`\`

当父组件因为无关状态重渲染时，只要 \`products\` 和 \`keyword\` 没变，过滤逻辑就不会重跑。反过来，如果只是 \`const fullName = first + last\` 这种微秒级运算，缓存的开销（保存依赖、比较依赖）反而更贵。

### 1.4 滥用的代价

- **比较成本**：\`memo\` 每次渲染都要浅比较所有 props，props 多、层级深时本身就有开销，子组件渲染又很便宜时，优化变成负收益。
- **内存占用**：被缓存的值和闭包会一直保留到依赖变化或组件卸载，大对象、大数组需要留意。
- **依赖漏写**：\`useMemo\`/\`useCallback\` 的 deps 写漏，会拿到过期值，且这种 bug 往往在特定交互后才暴露，比性能问题更难查。
- **可读性下降**：满屏 \`useMemo\` 会让真正的热点被淹没。React 19 的编译器（React Compiler）可以自动做这类记忆化，手写缓存应聚焦在确有必要的地方。

**取舍**：先用性能面板定位热点，再决定缓存什么；能用「把对象移到组件外」「拆分组件让状态下沉」解决的，就不要堆 Hook。

---

## 二、useRef：DOM 引用与可变容器

### 2.1 用途一：引用 DOM 节点

\`\`\`tsx
import { useEffect, useRef } from 'react';

function AutoFocusInput() {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  return <input ref={inputRef} placeholder="自动聚焦" />;
}
\`\`\`

\`ref\` 在提交阶段被赋值，所以不能在渲染期间读 \`inputRef.current\`（首次渲染时为 \`null\`），需要访问 DOM 就放到 \`useEffect\` 或事件处理器里。

### 2.2 用途二：可变容器

\`useRef\` 返回的 \`{ current }\` 对象在整个组件生命周期内保持不变，修改 \`.current\` **不会触发重渲染**，这正好适合存放「不需要展示在 UI 上、但要在多次渲染间共享」的数据：

\`\`\`tsx
function RenderCounter() {
  const [count, setCount] = useState(0);
  const renderCount = useRef(0);

  // 仅用于记录，不需要驱动界面
  renderCount.current += 1;

  return (
    <button onClick={() => setCount((c) => c + 1)}>
      值：{count}，渲染次数：{renderCount.current}
    </button>
  );
}
\`\`\`

注意上面的写法只在「不依赖并发安全」的场景下可接受。React 官方建议：渲染期间不要读写 ref（初始化除外），因为并发渲染可能重复或丢弃渲染，导致计数不准。更稳妥的做法是在 \`useEffect\` 或事件里更新 \`.current\`。

与 \`useState\` 的差异可以归纳为：

| 维度 | \`useState\` | \`useRef\` |
|------|-----------|----------|
| 修改后是否重渲染 | 是 | 否 |
| 值的生命周期 | 每次渲染是一份快照 | 跨渲染共享同一个对象 |
| 是否参与渲染输出 | 是，UI 应随之更新 | 否，主要用于副作用与 DOM |
| 典型场景 | 表单值、列表、开关 | 定时器 id、上一次的值、DOM 节点 |

「改值不重渲染」既是性能手段，也是风险：如果某个值本该驱动 UI 却放进了 ref，界面就不会更新；反过来，如果在渲染期间读取 ref 并据此渲染，并发模式下可能出现不一致。判断标准很简单——**要显示在界面上的用 \`useState\`，只给逻辑用的才用 \`useRef\`。**

### 2.3 ref 转发：forwardRef 与 React 19 的变化

React 18 中，函数组件默认不接收 \`ref\`，想让父组件拿到内部 DOM，需要 \`forwardRef\`：

\`\`\`tsx
import { forwardRef, useRef } from 'react';

const FancyInput = forwardRef<HTMLInputElement, { label: string }>(
  function FancyInput({ label }, ref) {
    return (
      <label>
        {label}
        <input ref={ref} />
      </label>
    );
  }
);

function Form() {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <FancyInput label="用户名" ref={ref} />
      <button onClick={() => ref.current?.focus()}>聚焦</button>
    </>
  );
}
\`\`\`

React 19 起，\`ref\` 变成了普通 prop，函数组件可以直接声明，\`forwardRef\` 不再是必需品（仍可兼容使用）：

\`\`\`tsx
import type { Ref } from 'react';

function FancyInput({ label, ref }: { label: string; ref?: Ref<HTMLInputElement> }) {
  return (
    <label>
      {label}
      <input ref={ref} />
    </label>
  );
}
\`\`\`

如果需要向父组件暴露自定义方法而不是原始 DOM，仍然要用 \`useImperativeHandle\` 定义句柄。**取舍**：\`forwardRef\` 兼容性好但多一层包装；\`ref\` 作为普通 prop 写法更直白，但要求团队和依赖库都已升级到 React 19。

---

## 三、受控组件与非受控组件

### 3.1 受控：单一数据源

受控组件的值由 React state 决定，用户输入只负责「提出修改请求」，最终是否更新由 state 说了算：

\`\`\`tsx
import { useState } from 'react';

function NameForm() {
  const [name, setName] = useState('');

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        console.log(name);
      }}
    >
      <input value={name} onChange={(e) => setName(e.target.value)} />
      <p>你好，{name || '陌生人'}</p>
      <button type="submit">提交</button>
    </form>
  );
}
\`\`\`

优点是数据流单向、随时可校验、可格式化（比如转大写）、可以联动其他 UI；代价是每次按键都触发一次渲染，超大表单时可能成为瓶颈。

### 3.2 非受控：让 DOM 自己管

非受控组件不绑定 \`value\`，初始值用 \`defaultValue\`，读取时通过 ref：

\`\`\`tsx
import { useRef, type FormEvent } from 'react';

function UncontrolledForm() {
  const nameRef = useRef<HTMLInputElement>(null);

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    console.log(nameRef.current?.value);
  };

  return (
    <form onSubmit={handleSubmit}>
      <input ref={nameRef} defaultValue="react" />
      <button type="submit">提交</button>
    </form>
  );
}
\`\`\`

最典型的必须非受控的场景是文件上传：\`<input type="file">\` 的 \`value\` 是只读的，无法受控，只能通过 ref 读取 \`files\`。

\`\`\`tsx
function FileUpload() {
  const fileRef = useRef<HTMLInputElement>(null);

  const handleUpload = async () => {
    const file = fileRef.current?.files?.[0];
    if (!file) return;
    const formData = new FormData();
    formData.append('file', file);
    await fetch('/api/upload', { method: 'POST', body: formData });
  };

  return (
    <div>
      <input type="file" ref={fileRef} />
      <button onClick={handleUpload}>上传</button>
    </div>
  );
}
\`\`\`

选择非受控的其他理由：字段极多但只在提交时读一次（用 \`FormData\` 一次性收集，避免每个按键都渲染）；集成依赖真实 DOM 的三方库（富文本、日期控件、地图）；需要保留浏览器原生行为（自动填充、IME 组合输入）。

### 3.3 混合受控模式

组件库通常同时支持两种用法：传了 \`value\` 就受控，没传就自己维护内部状态。这个模式可以让调用方按需选择：

\`\`\`tsx
import { useState, type ChangeEvent } from 'react';

interface TextFieldProps {
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
}

function TextField({ value, defaultValue = '', onChange }: TextFieldProps) {
  const [innerValue, setInnerValue] = useState(defaultValue);
  const isControlled = value !== undefined;
  const current = isControlled ? value : innerValue;

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (!isControlled) setInnerValue(e.target.value);
    onChange?.(e.target.value);
  };

  return <input value={current} onChange={handleChange} />;
}
\`\`\`

关键点是 \`value === undefined\` 作为受控与否的判据，并且受控模式下**绝不**再写内部 state，否则会出现两份数据源打架。**取舍**：混合模式灵活，但组件内部要维护双路径，测试用例也得覆盖两种用法；如果组件只服务当前项目，直接强制受控更简单。

---

## 四、useReducer：状态逻辑的收敛

### 4.1 什么时候该用

当状态满足以下任一特征时，\`useReducer\` 通常比多个 \`useState\` 更清晰：字段多且互相关联、下一步状态依赖上一步、更新规则需要集中管理、希望把状态变更写成可单测的纯函数。

\`\`\`tsx
import { useReducer } from 'react';

interface Item {
  id: number;
  name: string;
  done: boolean;
}

interface State {
  items: Item[];
  filter: 'all' | 'active' | 'done';
}

type Action =
  | { type: 'add'; name: string }
  | { type: 'toggle'; id: number }
  | { type: 'remove'; id: number }
  | { type: 'setFilter'; filter: State['filter'] };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'add':
      return {
        ...state,
        items: [...state.items, { id: Date.now(), name: action.name, done: false }],
      };
    case 'toggle':
      return {
        ...state,
        items: state.items.map((item) =>
          item.id === action.id ? { ...item, done: !item.done } : item
        ),
      };
    case 'remove':
      return { ...state, items: state.items.filter((item) => item.id !== action.id) };
    case 'setFilter':
      return { ...state, filter: action.filter };
    default:
      return state;
  }
}

const initialState: State = { items: [], filter: 'all' };

function TodoApp() {
  const [state, dispatch] = useReducer(reducer, initialState);

  return (
    <div>
      <button onClick={() => dispatch({ type: 'add', name: '新任务' })}>添加</button>
      <button onClick={() => dispatch({ type: 'setFilter', filter: 'active' })}>
        仅看未完成
      </button>
      <ul>
        {state.items.map((item) => (
          <li key={item.id}>
            <span onClick={() => dispatch({ type: 'toggle', id: item.id })}>
              {item.done ? '✅' : '⬜'} {item.name}
            </span>
            <button onClick={() => dispatch({ type: 'remove', id: item.id })}>删除</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
\`\`\`

reducer 是纯函数，输入旧状态和 action、输出新状态，不碰 DOM、不发请求，因此可以脱离 React 直接测试。

### 4.2 与 useState 的取舍

| 场景 | 推荐 |
|------|------|
| 单个布尔、字符串、数字 | \`useState\` |
| 多个字段需要一起变更、有状态机式迁移 | \`useReducer\` |
| 需要把稳定的 \`dispatch\` 传给深层子组件 | \`useReducer\` |
| 更新逻辑复杂、需要单元测试 | \`useReducer\`（reducer 可导出测试） |

\`dispatch\` 的引用在组件生命周期内稳定，这点在配合 \`React.memo\` 和 Context 时非常有用：子组件只拿到 \`dispatch\`，就不会因为父组件重渲染而被迫更新。代价是样板代码更多，简单场景下反而啰嗦，不要为了「显得专业」把 \`useState\` 全部换掉。

### 4.3 配合 Context 做轻量全局状态

\`useReducer\` + \`Context\` 是项目里常见的轻量状态方案。注意把 \`state\` 和 \`dispatch\` 拆成两个 Context，避免只用到 \`dispatch\` 的组件也随 state 变化重渲染：

\`\`\`tsx
import { createContext, useContext, useReducer, type Dispatch, type ReactNode } from 'react';

const StateContext = createContext<State | null>(null);
const DispatchContext = createContext<Dispatch<Action> | null>(null);

function TodoProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);

  return (
    <StateContext.Provider value={state}>
      <DispatchContext.Provider value={dispatch}>{children}</DispatchContext.Provider>
    </StateContext.Provider>
  );
}

function useTodos() {
  const state = useContext(StateContext);
  const dispatch = useContext(DispatchContext);
  if (!state || !dispatch) throw new Error('useTodos 必须在 TodoProvider 内使用');
  return { state, dispatch };
}
\`\`\`

如果 state 是一个大对象且消费者很多，还需要进一步做选择器（\`use-context-selector\` 或状态库）来避免「一处更新、全局重渲染」。

---

## 五、useTransition 与 useDeferredValue 的定位

这两个 API 经常被误解为「让代码变快」，实际定位是**调整更新的优先级**：把某些更新标记为可中断的低优先级任务，让输入、点击等紧急更新先完成，从而保持界面响应。它们不会减少总工作量。

\`useTransition\` 适合由你主动触发的更新，比如切换筛选条件后渲染一个大列表：

\`\`\`tsx
import { useState, useTransition } from 'react';

function SearchPage({ allItems }: { allItems: Item[] }) {
  const [keyword, setKeyword] = useState('');
  const [list, setList] = useState(allItems);
  const [isPending, startTransition] = useTransition();

  const handleChange = (value: string) => {
    setKeyword(value); // 紧急：输入框必须立即响应
    startTransition(() => {
      setList(allItems.filter((item) => item.name.includes(value))); // 非紧急
    });
  };

  return (
    <div>
      <input value={keyword} onChange={(e) => handleChange(e.target.value)} />
      {isPending && <span>更新中…</span>}
      <List items={list} />
    </div>
  );
}
\`\`\`

\`useDeferredValue\` 适合值来自 props 或上游状态、你无法包住更新函数的情况：它返回一个「滞后一版」的值，React 会先用旧值保持界面可用，再在空闲时追上。

\`\`\`tsx
import { useDeferredValue, useState } from 'react';

function FilteredList({ items }: { items: Item[] }) {
  const [keyword, setKeyword] = useState('');
  const deferredKeyword = useDeferredValue(keyword);
  const filtered = items.filter((item) => item.name.includes(deferredKeyword));

  return (
    <div>
      <input value={keyword} onChange={(e) => setKeyword(e.target.value)} />
      <List items={filtered} />
    </div>
  );
}
\`\`\`

概念上的区别：\`useTransition\` 关心「这次更新要不要降级」，能拿到 \`isPending\`；\`useDeferredValue\` 关心「这个值滞后使用」，不需要改更新代码。二者都要求渲染过程可中断、组件足够纯粹，否则收益有限。更细的调度机制、lane 模型与 Suspense 配合放在并发篇展开。

---

## 六、自定义 Hooks 的设计与实战

### 6.1 设计原则

自定义 Hook 是以 \`use\` 开头、内部可以调用其他 Hook 的普通函数。几条在实践中反复被验证的原则：

- **单一职责**：一个 Hook 只解决一件事（读写本地存储、防抖、监听事件），不要把三个无关状态塞在一起。
- **依赖要对调用方可见**：Hook 的输入参数应该覆盖它依赖的所有外部值，参数变化时 Hook 必须正确响应；不要把 \`key\`、\`delay\` 之类的依赖藏在内部写死。
- **不要隐藏控制流**：Hook 内部只做副作用编排（订阅、清理、定时器），不要偷偷决定调用方什么时候渲染、什么时候发请求。
- **返回值形状按需选**：该不该重命名决定用元组还是对象。

### 6.2 返回元组还是对象

\`\`\`tsx
const [theme, setTheme] = useLocalStorage('theme', 'light'); // 元组
const { isPending, startTransition } = useTransition();      // 对象
\`\`\`

元组适合「一个值 + 一个操作」的紧密配对，调用方可以自由重命名，写起来像 \`useState\`；缺点是顺序即契约，中间插入元素会破坏所有调用方。对象适合字段多、有可选值、需要长期扩展的 Hook，字段名自带文档性，顺序无关。经验规则：两三个强相关值用元组，其余用对象。

### 6.3 实用 Hook 一：useLocalStorage

\`\`\`tsx
import { useEffect, useState } from 'react';

function useLocalStorage<T>(key: string, initialValue: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = window.localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initialValue;
    } catch {
      return initialValue;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // 隐私模式或配额不足时静默失败，不影响主流程
    }
  }, [key, value]);

  return [value, setValue] as const;
}
\`\`\`

两个细节：初始值用**惰性初始化函数**，避免每次渲染都读一次存储；\`as const\` 让 TypeScript 推断出元组类型，调用方才能正确解构并得到 \`Dispatch<SetStateAction<T>>\`。\`key\` 变化时 effect 会重新写入，符合「参数即依赖」的原则。如果需要跨标签页同步，可以在这个基础上监听 \`storage\` 事件，但那是可选增强，不应塞进最小实现。

### 6.4 实用 Hook 二：useDebouncedValue

\`\`\`tsx
import { useEffect, useState } from 'react';

function useDebouncedValue<T>(value: T, delay = 300): T {
  const [debouncedValue, setDebouncedValue] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedValue(value), delay);
    // 下一次 value/delay 变化或卸载时，先清掉未完成的定时器
    return () => window.clearTimeout(timer);
  }, [value, delay]);

  return debouncedValue;
}
\`\`\`

用起来就是「输入即时回显，请求滞后发出」：

\`\`\`tsx
function SearchBox() {
  const [keyword, setKeyword] = useState('');
  const debouncedKeyword = useDebouncedValue(keyword, 300);

  useEffect(() => {
    if (!debouncedKeyword) return;
    fetch(\`/api/search?q=\${encodeURIComponent(debouncedKeyword)}\`)
      .then((res) => res.json())
      .then((data) => console.log(data));
  }, [debouncedKeyword]);

  return <input value={keyword} onChange={(e) => setKeyword(e.target.value)} />;
}
\`\`\`

返回「滞后值」而不是「防抖函数」，调用方无需关心 \`useCallback\` 和定时器引用，代码更声明式。\`delay\` 作为参数暴露，调用方随时可以调整，这正是「依赖要可见」的体现。

**取舍**：只有当同一套逻辑在多个组件里重复出现、或内部包含订阅/清理这类易错逻辑时才值得抽 Hook。把每个 \`useState\` 都包一层，只会增加跳转成本，而不会增加复用价值。

---

## 面试可讲点

### 1. useMemo 和 useCallback 有什么区别？

- **问题**：两者都接收依赖数组，容易被认为是同一件事。
- **方案**：\`useMemo\` 缓存计算结果（值），\`useCallback\` 缓存函数引用；后者等价于 \`useMemo(() => fn, deps)\`。
- **取舍**：缓存值能省掉昂贵计算，缓存函数只在「引用稳定对下游有意义」时才有价值，否则只是多存一个闭包。

### 2. 为什么加了 React.memo，子组件还是重渲染？

- **问题**：父组件每次渲染都新建对象或内联箭头函数，\`memo\` 浅比较必然不相等。
- **方案**：用 \`useMemo\` 稳定对象、\`useCallback\` 稳定函数，或把常量移到组件外；也可以用自定义 \`areEqual\` 做深比较。
- **取舍**：稳定引用会让 \`memo\` 生效，但依赖漏写会引入 stale 值；自定义比较函数更灵活，但每次渲染都要多跑一次比较，可能抵消收益。

### 3. useCallback 的真实收益是什么？

- **问题**：很多人给所有函数都包 \`useCallback\`，却没观察到性能提升。
- **方案**：把收益理解为「引用稳定 → 子组件 \`memo\` 能命中 / effect 依赖不会无谓重跑」，只在存在 \`memo\` 子组件或函数进入依赖数组时才使用。
- **取舍**：脱离 \`memo\` 和依赖数组的场景，\`useCallback\` 缓存只是白费内存和比较开销。

### 4. useRef 和 useState 有什么区别？有什么风险？

- **问题**：两者都能存值，但行为截然不同。
- **方案**：需要驱动 UI 的用 \`useState\`；定时器 id、DOM 节点、上一次的值等逻辑数据用 \`useRef\`，改 \`.current\` 不触发渲染。
- **取舍**：改 ref 不重渲染既是性能优化，也是数据一致性风险点——该展示的值放进 ref 会导致界面不更新，渲染期间读写 ref 在并发模式下还可能读到不一致的数据。

### 5. 受控和非受控怎么选？

- **问题**：受控便于校验和联动，非受控更轻量，但两者不能随意混用。
- **方案**：需要实时校验、格式化、联动时用受控；文件上传、超大表单一次提交、三方 DOM 库集成时用非受控；组件库可用 \`value === undefined\` 实现混合受控。
- **取舍**：受控数据流清晰但每次输入都渲染；非受控性能好但状态藏在 DOM 里、难以实时校验，混合模式灵活却增加了内部复杂度。

### 6. useReducer 什么时候用？

- **问题**：\`useState\` 也能管理复杂状态，为什么还要 \`useReducer\`？
- **方案**：多字段联动、下一步状态依赖上一步、更新规则需要集中管理或单测时选 \`useReducer\`；配合 Context 时把 state 与 dispatch 拆开，利用 dispatch 引用稳定的特性减少重渲染。
- **取舍**：reducer 把变更收敛成可测试的纯函数，但样板代码更多；简单独立的值用 \`useState\` 更直接，强行上 reducer 只会增加阅读成本。
`;export{n as default};
