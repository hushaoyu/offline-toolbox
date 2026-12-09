const n=`---
title: "React 组件设计模式：受控/非受控、组合与 Headless"
category: "React"
tags: ["react", "component", "controlled", "headless", "composition"]
difficulty: "中等"
---

# React 组件设计模式：受控/非受控、组合与 Headless

> **本文目标**：把「组件 API 怎么设计」从直觉变成可复述的规则——受控与非受控的取舍、\`children\` 与 render props 的边界、Headless 的行为与 UI 分层，以及 antd 与 shadcn/ui 两类组件库的根本差异。  
> **面试定位**：中高级前端的分水岭题，考的不是会不会用组件库，而是能不能设计出一个「约束清晰、扩展点充足」的组件 API。

---

## 目录

1. [组件 API 设计的第一题：受控 vs 非受控](#一组件-api-设计的第一题受控-vs-非受控)
2. [组合模式：children、具名插槽与复合组件](#二组合模式children具名插槽与复合组件)
3. [render props 与自定义 Hooks 的等价性](#三render-props-与自定义-hooks-的等价性)
4. [Headless 模式：行为与 UI 分离](#四headless-模式行为与-ui-分离)
5. [组件库对比：antd vs shadcn/ui](#五组件库对比antd-vs-shadcnui)
6. [面试可讲点](#面试可讲点)

---

## 一、组件 API 设计的第一题：受控 vs 非受控

### 1.1 两种数据流向

任何一个带内部状态的组件（输入框、开关、分页器），设计 API 时第一个要回答的问题是：**状态归谁管**。两种答案对应两种数据流向：

\`\`\`text
受控（value + onChange）
   ┌───────────┐    value    ┌──────────────┐
   │  父组件    │ ──────────▶ │  子组件 Input │
   │  (持有 state)│ ◀────────── │  (无内部状态) │
   └───────────┘   onChange   └──────────────┘
   真相唯一：state 在父级，子组件只是「纯视图 + 事件上报」

非受控（defaultValue + ref）
   ┌───────────┐   初始值     ┌──────────────┐
   │  父组件    │ ──────────▶ │  子组件 Input │
   │  (不干预)  │             │  (自持状态)   │
   └───────────┘ ◀─── ref ─── └──────────────┘
   真相在 DOM / 子组件内部，父级只能通过 ref 或 onChange「旁听」

混合受控（value? + defaultValue + onChange）
   ┌───────────┐    value?    ┌────────────────────┐
   │  父组件    │ ──────────▶ │ useControllableState│
   │            │ ◀─onChange── │  ├ 传了 value → 受控 │
   └───────────┘              │  └ 没传 → 内部 state │
                              └────────────────────┘
   同一个 setter 兼容两种调用方式，value 是否存在决定「真相归属」
\`\`\`

这张图是整个专题的锚点：后面所有模式，无非是在「谁持有状态、如何通知对方」上做排列组合。

### 1.2 受控组件：value + onChange

受控组件的契约只有两条：**渲染由 \`value\` 决定**，**用户操作只发 \`onChange\` 不改状态**。

\`\`\`tsx
interface ControlledInputProps {
  value: string;
  onChange: (next: string) => void;
}

function ControlledInput({ value, onChange }: ControlledInputProps) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
\`\`\`

组件本身不存 state，输入框显示什么完全由父级决定。这让「校验后再落库」「格式化、过滤字符」「联动多个字段」都非常自然：父级可以拒绝这次变更，输入框内容就不会变。

代价是**每次击键都要走一轮父级渲染**，且父级必须真的把 \`onChange\` 写回 state，否则输入框会「打不出字」——这是新手最常见的 bug：传了 \`value\` 却忘了在 \`onChange\` 里更新它。

### 1.3 非受控组件：defaultValue + ref

非受控把状态留在组件（DOM）内部，父级只在需要时读一次：

\`\`\`tsx
function UncontrolledInput() {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = () => {
    // 提交时才读取，平时不关心
    console.log(inputRef.current?.value);
  };

  return (
    <>
      <input defaultValue="hello" ref={inputRef} />
      <button onClick={handleSubmit}>提交</button>
    </>
  );
}
\`\`\`

它的优点是**渲染次数少**、集成简单（把现成的 DOM 逻辑包进来即可）；缺点是父级无法实时感知与干预值，做「实时联动」「受控校验」时会很别扭。经验判据：**需要实时读写就用受控，只在提交时取值就用非受控**。

### 1.4 混合受控：useControllableState

真实组件库（如 Radix、react-hook-form 的字段）往往要同事支持两种用法：传 \`value\` 就走受控，不传就用内部默认值。这需要一个能「受控值存在则跟随、不存在则自持」的 Hook：

\`\`\`tsx
import { useCallback, useRef, useState } from 'react';

interface UseControllableStateOptions<T> {
  value?: T;
  defaultValue: T;
  onChange?: (next: T) => void;
}

export function useControllableState<T>({
  value,
  defaultValue,
  onChange,
}: UseControllableStateOptions<T>) {
  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState<T>(defaultValue);

  // 受控时真相在 value，非受控时真相在 internalValue
  const currentValue = isControlled ? value : internalValue;

  // 用 ref 镜像最新值，保证 setter 引用稳定、避免闭包读到旧值
  const valueRef = useRef(currentValue);
  valueRef.current = currentValue;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const setValue = useCallback(
    (next: T | ((prev: T) => T)) => {
      const prev = valueRef.current;
      const resolved =
        typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
      if (Object.is(resolved, prev)) return; // 值未变化，不通知

      // 关键：受控时不写内部 state，只上报；非受控时才落内部 state
      if (!isControlled) {
        setInternalValue(resolved);
      }
      onChangeRef.current?.(resolved);
    },
    [isControlled],
  );

  return [currentValue, setValue] as const;
}
\`\`\`

使用方拿到的读值永远是「受控值或在内部值」，setter 也永远是一份统一的写法：

\`\`\`tsx
function Switch({
  value,
  defaultValue = false,
  onChange,
}: { value?: boolean; defaultValue?: boolean; onChange?: (v: boolean) => void }) {
  const [checked, setChecked] = useControllableState({
    value,
    defaultValue,
    onChange,
  });
  return <button onClick={() => setChecked(!checked)}>{checked ? '开' : '关'}</button>;
}
\`\`\`

**同步边界要特别说清**：受控模式下 \`setValue\` 只负责调用 \`onChange\`，真正的状态更新要等父级把新 \`value\` 传回来。也就是说，如果父级忽略了 \`onChange\`，组件看起来「点了没反应」——这不是 bug，而是受控契约本身的定义。非受控模式下才是「内部 state 立即生效 + 通知父级」。

### 1.5 切换受控/非受控的告警

React 对原生输入框有一条著名告警：一个组件从受控切到非受控（或反之）会 warn。原因是这两种模式下「真相的位置」变了，跨渲染切换会导致状态来源不一致。自定义组件同样应该守住这条边界：

\`\`\`tsx
function useControllabilityWarning(isControlled: boolean) {
  const wasControlled = useRef(isControlled);

  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' && wasControlled.current !== isControlled) {
      console.warn(
        \`组件在「\${wasControlled.current ? '受控' : '非受控'}」与「\${
          isControlled ? '受控' : '非受控'
        }」之间切换。请在首次渲染时就固定其中一种用法。\`,
      );
      wasControlled.current = isControlled;
    }
  });
}
\`\`\`

**取舍**：混合受控让组件更通用，但 API 语义变复杂，必须靠文档和开发期告警讲清楚「value 一旦传入就不要再变成 undefined」。如果团队只服务内部一两种用法，直接约定受控或非受控，反而更省心。

---

## 二、组合模式：children、具名插槽与复合组件

React 没有 Vue 的 \`<slot>\`，组合能力几乎都落在 \`children\` 和「传 \`ReactNode\`」上。

### 2.1 children 插槽化

最基础的组合是「布局组件只负责盒子，内容由调用方填」。例如卡片：

\`\`\`tsx
interface CardProps {
  children: React.ReactNode;
}

function Card({ children }: CardProps) {
  return <section className="card">{children}</section>;
}

// 调用方自由拼装
<Card>
  <h3>标题</h3>
  <p>正文</p>
</Card>
\`\`\`

\`children\` 是默认插槽。它的强度在于**调用方决定渲染什么**，组件只管排布与样式，天然避免了「为了塞一个按钮而加十个 prop」的问题。

### 2.2 具名插槽：用 props 传 ReactNode

当布局有多个区域（头部、尾部、操作区）时，用多个 \`ReactNode\` prop 代替具名插槽：

\`\`\`tsx
interface PanelProps {
  header?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

function Panel({ header, footer, children }: PanelProps) {
  return (
    <div className="panel">
      {header && <div className="panel__header">{header}</div>}
      <div className="panel__body">{children}</div>
      {footer && <div className="panel__footer">{footer}</div>}
    </div>
  );
}
\`\`\`

这就是「具名插槽的替代」。判据很简单：**单一区域用 \`children\`，多区域用命名 prop**。传 \`ReactNode\` 而不是字符串，调用方才能塞进图标、链接、自定义组件。

### 2.3 复合组件与 Context 隐式通信

Tabs、Menu、Select 这类组件，子部件之间需要共享状态，但又不想让调用方手动传一堆 prop。做法是用 Context 把状态隐式下沉：

\`\`\`tsx
import { createContext, useContext, useState, type ReactNode } from 'react';

interface TabsContextValue {
  active: string;
  setActive: (key: string) => void;
}

const TabsContext = createContext<TabsContextValue | null>(null);

function useTabsContext() {
  const ctx = useContext(TabsContext);
  if (!ctx) throw new Error('Tabs.* 必须放在 <Tabs> 内部使用');
  return ctx;
}

function Tabs({ defaultValue, children }: { defaultValue: string; children: ReactNode }) {
  const [active, setActive] = useState(defaultValue);
  return (
    <TabsContext.Provider value={{ active, setActive }}>
      <div className="tabs">{children}</div>
    </TabsContext.Provider>
  );
}

function TabList({ children }: { children: ReactNode }) {
  return <div role="tablist">{children}</div>;
}

function Tab({ value, children }: { value: string; children: ReactNode }) {
  const { active, setActive } = useTabsContext();
  return (
    <button role="tab" aria-selected={active === value} onClick={() => setActive(value)}>
      {children}
    </button>
  );
}

function TabPanel({ value, children }: { value: string; children: ReactNode }) {
  const { active } = useTabsContext();
  return active === value ? <div role="tabpanel">{children}</div> : null;
}

// 挂成命名空间，调用处读起来像 Tabs.List
Tabs.List = TabList;
Tabs.Tab = Tab;
Tabs.Panel = TabPanel;
\`\`\`

调用方写 \`<Tabs.List><Tabs.Tab value="a">A</Tabs.Tab></Tabs.List>\`，既不关心状态怎么传，也不会误把 \`active\` 到处手动透传。**代价**是子部件必须挂在父容器内，脱离上下文就报错；同时 Context 更新会让所有消费者重渲染，子部件多时要留意性能。

**取舍**：复合组件可读性和约束性最好，但灵活性略低（结构固定）；如果调用方需要完全自定义 DOM 结构，就该退回 Headless（见第四节）。

### 2.4 props 透传与扩展点：…rest 与 as 多态

一个好的组件 API 要把「自己的 props」和「底层元素的 props」分开，让调用方仍能给根元素加 \`id\`、\`aria-*\`、\`data-*\`、事件：

\`\`\`tsx
interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'ghost';
}

function Button({ variant = 'primary', className, ...rest }: ButtonProps) {
  return <button className={\`btn btn--\${variant} \${className ?? ''}\`} {...rest} />;
}
\`\`\`

\`...rest\` 透传到根元素是成本最低的扩展点。再进一步是 \`as\` 多态组件：让同一个组件渲染成不同标签（按钮渲染成 \`<a>\`），同时保留类型推导：

\`\`\`tsx
type AsProp<C extends React.ElementType> = { as?: C };

type PolymorphicProps<C extends React.ElementType, P = object> = P &
  AsProp<C> &
  Omit<React.ComponentPropsWithoutRef<C>, keyof (AsProp<C> & P)>;

function Text<C extends React.ElementType = 'span'>(
  { as, ...rest }: PolymorphicProps<C, { tone?: 'muted' | 'strong' }>,
) {
  const Component = as ?? 'span';
  return <Component {...rest} />;
}

// 用法：类型自动变成 <a> 的 props
<Text as="a" href="/docs" tone="muted">文档</Text>;
\`\`\`

\`as\` 解决了「语义标签 vs 视觉样式」的冲突，但每加一层泛型都会增加维护成本；只有确实存在多标签需求时才值得引入。

---

## 三、render props 与自定义 Hooks 的等价性

同一个需求可以用两种模式实现，理解它们的等价关系，是回答「为什么 Hooks 时代 render props 变少了」的关键。

### 3.1 render props 版本：鼠标位置

render props 的核心是「组件负责逻辑，渲染交给一个函数 prop」：

\`\`\`tsx
interface MousePosition {
  x: number;
  y: number;
}

function MouseTracker({ render }: { render: (pos: MousePosition) => React.ReactNode }) {
  const [pos, setPos] = useState<MousePosition>({ x: 0, y: 0 });

  useEffect(() => {
    const handle = (e: MouseEvent) => setPos({ x: e.clientX, y: e.clientY });
    window.addEventListener('mousemove', handle);
    return () => window.removeEventListener('mousemove', handle);
  }, []);

  return <>{render(pos)}</>;
}

// 调用方通过 render 决定 UI
<MouseTracker render={({ x, y }) => <p>鼠标：{x}, {y}</p>} />
\`\`\`

逻辑（监听、清理、state）被封装在 \`MouseTracker\` 里，UI 由调用方注入。缺点是每次用都要多包一层组件，嵌套深了可读性下降。

### 3.2 Hooks 版本：同一份逻辑

把逻辑抽成自定义 Hook 后，不再需要包裹组件：

\`\`\`tsx
function useMousePosition(): MousePosition {
  const [pos, setPos] = useState<MousePosition>({ x: 0, y: 0 });

  useEffect(() => {
    const handle = (e: MouseEvent) => setPos({ x: e.clientX, y: e.clientY });
    window.addEventListener('mousemove', handle);
    return () => window.removeEventListener('mousemove', handle);
  }, []);

  return pos;
}

function Demo() {
  const { x, y } = useMousePosition();
  return <p>鼠标：{x}, {y}</p>;
}
\`\`\`

两者逻辑完全一致，只是「逻辑如何交付」不同：render props 交付的是一个**渲染函数**，自定义 Hook 交付的是**返回值 + 渲染权留在调用方**。后者不需要额外组件节点，组合也更灵活。

### 3.3 什么时候还需要 render props

Hooks 能覆盖绝大多数场景，但有一类需求 Hook 做不了：**需要把一段 JSX 作为参数传进逻辑内部**。例如一个列表虚拟化组件，要既负责滚动计算、又允许调用方决定每一行长什么样：

\`\`\`tsx
function VirtualList<T>({
  items,
  renderItem,
}: {
  items: T[];
  renderItem: (item: T, index: number) => React.ReactNode;
}) {
  // 省略滚动容器与可视区计算
  return <ul>{items.map((item, i) => <li key={i}>{renderItem(item, i)}</li>)}</ul>;
}
\`\`\`

\`renderItem\` 就是 render prop 的现代变体。它和 Hook 并不冲突：**Hook 管状态与副作用，render prop 管「在逻辑内部插入一段 UI」**。判断标准是——逻辑是否需要在渲染时回调到调用方？需要就保留 render prop。

**取舍**：优先用自定义 Hook，它更轻、无额外节点；只有当渲染必须发生在逻辑内部（虚拟列表、拖拽、动画序列）时，才引入 render props。

---

## 四、Headless 模式：行为与 UI 分离

### 4.1 分层：行为层 / 渲染层 / 业务层

Headless（无头）不是「没有 UI」，而是**组件只提供行为与状态，不预设 DOM 结构和样式**。它的价值是把「一套交互逻辑」从「一幅具体外观」里解耦出来：

\`\`\`text
┌──────────────────────────────────────────────────┐
│ 业务层：品牌样式、业务编排                           │
│   <MySwitch> 自定义 DOM 结构 + Tailwind 类名        │
├──────────────────────────────────────────────────┤
│ 渲染层：render props / children as function         │
│   ({ checked, getRootProps }) => <button … />       │
├──────────────────────────────────────────────────┤
│ 行为层：useSwitch / 状态 / 键盘 / ARIA / 受控逻辑    │
│   不产出任何标签，只产出 props 和回调                │
└──────────────────────────────────────────────────┘
\`\`\`

行为层越靠下越稳定、越可复用于多套设计语言；渲染层是两者之间的「胶水」；业务层决定最终长什么样。这正是 **控制权反转**：过去由组件库决定长什么样，现在由使用方决定，库只保证行为正确（可访问性、键盘、焦点管理）。

### 4.2 生态例子

- **TanStack Table**：只提供表格的行列模型、排序、筛选、分页逻辑，\`<table>\` 到 \`<div>\` 到任意卡片布局都由你渲染。
- **react-hook-form**：只管理表单注册、校验、错误状态，输入控件外观完全自由。
- **Radix Primitives**：提供无样式的可访问原语（Dialog、Popover、Switch），shadcn/ui 就是在其上套 Tailwind。

它们的共同点是：**逻辑库化、渲染自由化**。你获得行为正确性与可访问性，同时承担样式与结构的实现成本。

### 4.3 最小 Headless 用例：受控开关 + 自定义渲染

下面这个不到 100 行的例子，把开关的状态、键盘、ARIA 全部下沉到 Hook，UI 完全交给调用方：

\`\`\`tsx
import { useCallback, type ReactNode } from 'react';

interface SwitchState {
  checked: boolean;
  disabled: boolean;
}

interface UseSwitchOptions {
  checked: boolean;
  onCheckedChange: (next: boolean) => void;
  disabled?: boolean;
}

function useSwitch({ checked, onCheckedChange, disabled = false }: UseSwitchOptions) {
  const toggle = useCallback(() => {
    if (!disabled) onCheckedChange(!checked);
  }, [checked, disabled, onCheckedChange]);

  // 只产出「行为层 props」，不含任何样式或标签
  const getRootProps = useCallback(
    () => ({
      type: 'button' as const,
      role: 'switch',
      'aria-checked': checked,
      'aria-disabled': disabled || undefined,
      disabled,
      onClick: toggle,
    }),
    [checked, disabled, toggle],
  );

  return { state: { checked, disabled }, toggle, getRootProps };
}

// 调用方自由决定渲染成什么样
function CustomSwitch({ checked, onCheckedChange }: {
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
}) {
  const { state, getRootProps } = useSwitch({ checked, onCheckedChange });

  return (
    <button {...getRootProps()} className={state.checked ? 'track on' : 'track'}>
      <span className={state.checked ? 'thumb on' : 'thumb'} />
      <span className="sr-only">{state.checked ? '已开启' : '已关闭'}</span>
    </button>
  );
}
\`\`\`

\`useSwitch\` 换到任何一套设计系统里都能复用，因为它不假设 DOM；\`CustomSwitch\` 则承载业务样式。这就是 Headless 的最小闭环。

**取舍**：Headless 把样式实现成本转移给了使用方，适合有设计系统、需要深度定制的产品；如果只是想快速出原型，直接买/用成品组件（下一节）更划算。

---

## 五、组件库对比：antd vs shadcn/ui

### 5.1 antd：成品组件 + 主题变量

antd 提供的是**开箱即用的完整组件**：一套 \`Button\`、\`Table\`、\`Form\` 带默认样式、交互、国际化。主题通过 ConfigProvider 的设计 token 调整，但**深度改样式往往要靠覆盖**（提高选择器优先级、\`:global\`、覆盖内部类名），成本随定制深度上升。

优点：上手快、组件全、一致性由库保证；缺点：**控制权在库侧**，遇到设计稿与默认风格差异大时，定制会变成一场和内部样式的拉锯。

### 5.2 shadcn/ui：复制源码 + Tailwind + Radix 原语

shadcn/ui 不是「安装的依赖」，而是**把组件源码复制进你的仓库**，底层用 Radix 提供可访问性、用 Tailwind 提供样式。你拥有的是一份可随意修改的文件，而不是一个黑盒包。

优点：**控制权在业务侧**——想改结构、改样式、加逻辑都是改自己的代码，天然贴合 Tailwind 设计体系；缺点：组件要自己维护升级，团队需要有 Tailwind 与可访问性基础，项目里会多出一批「自己拥有」的组件文件。

### 5.3 选型判据

- **定制深度**：设计语言与默认风格接近、追求交付速度 → antd；需要深度定制、有独立设计系统 → shadcn/ui 或 Headless + 自研。
- **维护归属**：希望「库升级即生效」→ 依赖型组件库；愿意「自己拥有并维护」→ 源码复制型。
- **技术栈契合**：已用 Tailwind + Radix 体系 → shadcn/ui 几乎零摩擦；已有 antd 存量项目 → 优先延续，避免混用多套设计 token。
- **团队能力**：缺少可访问性经验时，Radix 原语能兜底；但对样式工程化要求更高。

一句话总结：**antd 卖的是「成品」，shadcn/ui 卖的是「原料 + 蓝图」**。选哪个，取决于你想把控制权留在库侧还是业务侧。

---

## 面试可讲点

### 1. 受控和非受控怎么选？

- **问题**：组件状态归父级还是归自己，决定了 API 形态与使用体验。
- **方案**：需要实时读写、校验、联动就用受控（\`value + onChange\`）；只在提交时取值、追求少渲染就用非受控（\`defaultValue + ref\`）；要同事支持两种用法时用 \`useControllableState\` 做混合受控。
- **取舍**：受控可控性强但每键一轮渲染、父级必须回写；非受控轻量但难以实时干预；混合受控最通用，代价是语义变复杂，需要开发期告警防跨模式切换。

### 2. children 和 render props 有什么区别？

- **问题**：两者都能把渲染权交给调用方，容易混用。
- **方案**：\`children\` / 命名 \`ReactNode\` prop 用于「填充静态或半静态区域」，结构由组件决定；render props 用于「逻辑内部需要回调一段 JSX」，结构由调用方按逻辑产出。
- **取舍**：插槽式写法更直观、无额外节点，但无法把状态回传给内容；render props 灵活但多一层嵌套。Hooks 时代优先 Hook，只在渲染必须发生在逻辑内部时用 render prop。

### 3. 什么是 Headless 组件？

- **问题**：如何让一套交互逻辑适配多套设计语言？
- **方案**：把状态、键盘、ARIA、受控逻辑下沉为 Hook（行为层），通过 \`getRootProps\` 等输出行为 props，渲染完全交给使用方（渲染层与业务层）。代表：TanStack Table、react-hook-form、Radix。
- **取舍**：本质是控制权反转——库保证行为正确，样式成本转移到业务侧。适合有设计系统的团队，不适合只想快速出原型的场景。

### 4. antd 和 shadcn/ui 怎么选？

- **问题**：成品组件库与源码复制型方案，各有拥趸。
- **方案**：antd 是成品 + 设计 token，升级即生效但深度定制靠覆盖；shadcn/ui 是复制源码 + Tailwind + Radix，控制权在业务侧、可随意改但需自维护。
- **取舍**：看定制深度、维护归属与团队技术栈。风格接近默认、要快 → antd；有独立设计系统、愿意拥有代码 → shadcn/ui。混用多套 token 会增加一致性成本。

### 5. 组件设计的最高标准是什么？

- **问题**：怎样判断一个组件 API 好不好？
- **方案**：**约束边界清晰**（受控/非受控、必填/可选一目了然，非法用法在类型或运行期报警）+ **扩展点足够**（\`...rest\` 透传、\`as\` 多态、\`children\`/render prop 留口）。
- **取舍**：约束越强越不易误用，但灵活性下降；扩展点越多越通用，但 API 表面积变大、维护成本上升。好的设计是在两者之间给出明确默认值，而不是两头都想要。
`;export{n as default};
