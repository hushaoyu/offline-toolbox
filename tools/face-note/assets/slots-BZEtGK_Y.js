const n=`---
title: "插槽与内容分发：默认、具名与作用域插槽"
category: "Vue"
tags: ["vue3", "slots", "scoped-slots", "component"]
difficulty: "中等"
---

# 插槽与内容分发：默认、具名与作用域插槽

> **本文目标**：把组件的“内容分发”讲透——插槽到底在解决什么问题、三类插槽怎么写、作用域插槽传的是数据还是函数、编译后 \`$slots\` 为什么变成一堆函数，以及这套机制如何支撑表格列模板与 Headless 组件。  
> **面试定位**：组件化三件套（props / 事件 / 插槽）里最容易被追问“原理”的一环。P5 要会默写三类插槽，P6 要能讲清 \`withCtx\` 与 \`$slots\` 的关系，P7 要能把它和渲染作用域、依赖收集、Headless 设计串成一条线。

---

## 目录

1. [内容分发模型：父组件决定内容，子组件决定位置](#一内容分发模型父组件决定内容子组件决定位置)
2. [三类插槽：默认、具名与动态插槽名](#二三类插槽默认具名与动态插槽名)
3. [作用域插槽：子组件把数据回传给父组件模板](#三作用域插槽子组件把数据回传给父组件模板)
4. [编译视角：插槽如何变成 $slots 上的函数](#四编译视角插槽如何变成-slots-上的函数)
5. [典型场景：列模板、列表项与无头组件](#五典型场景列模板列表项与无头组件)
6. [Vue2 与 Vue3 的差异](#六vue2-与-vue3-的差异)
7. [面试可讲点](#面试可讲点)

---

## 一、内容分发模型：父组件决定内容，子组件决定位置

### 1.1 props 撑不住“结构”

假设要写一个 \`Card\` 组件。用 props 描述内容，很快就走不通：标题可以是字符串，也可以是带图标、带操作按钮的一整块结构；正文可能是富文本、表单、图表，甚至另一个组件。把这些都塞进 props，要么加一堆 \`titleIcon\`、\`titleExtra\`、\`bodySlotType\` 之类的开关，要么直接传 vnode，把调用方和框架内部实现绑死。

插槽给出的答案是：**组件只声明“这里有一个洞”，洞的形状与位置由子组件决定，洞里填什么由父组件决定**。\`Card\` 说“头部在这里、主体在这里、底部在这里”，调用方说“头部我放一个自定义标题，主体我放一张图表”。子组件不需要知道内容长什么样，父组件也不需要知道子组件的 DOM 结构，两边的耦合被压缩到“洞的名字”上。

这也解释了一个常见误解：插槽不是“子组件把数据传给父组件”的通道。默认插槽与具名插槽都不传任何数据；唯一的例外是作用域插槽，而它传的是“让父组件模板能够访问子组件内部数据的参数”，下文会展开。

### 1.2 slot 不是 props，它是渲染片段

| 维度 | props | slot |
|------|-------|------|
| 传递的东西 | 值（字符串、数字、对象、函数） | 渲染片段（一段模板 / vnode 生产者） |
| 谁决定内容 | 子组件用这个值做什么 | 父组件写什么就渲染什么 |
| 谁决定位置 | 子组件 | 子组件 |
| 书写作用域 | 子组件模板中消费 | **父组件模板中书写，父组件作用域中求值** |
| 更新驱动 | 值变化触发子组件更新 | 父数据变化触发父重渲染，子数据变化触发子重渲染 |

关键是后两行。props 是“数据下沉”，插槽是“结构上传”：父组件把模板片段交给子组件，由子组件在合适时机调用。片段在父组件渲染函数中创建，天然只能看到父作用域，看不到子组件的 \`setup\` 变量——这正是作用域插槽存在的根本原因。

### 1.3 一次完整的内容分发

\`\`\`text
父组件模板（父的作用域）                          子组件模板（子的作用域）
┌──────────────────────────────────┐          ┌──────────────────────────────────┐
│ <UserList :users="users">        │          │ <ul>                             │
│   <template #item="{ user }">    │          │   <li v-for="user in users">     │
│     <strong>{{ user.name }}</strong>       │     <slot :user="user" />        │ ← 位置由子组件决定
│   </template>                    │    ──▶   │   </li>                          │
│ </UserList>                      │          │ </ul>                            │
└──────────────────────────────────┘          └──────────────────────────────────┘
               │                                             │
               │ 编译                                         │ 编译
               ▼                                             ▼
  $slots.item = withCtx(({ user }) => [...])        renderSlot($slots, 'item', { user })
               │                                             │
               └──────────────► 子组件渲染时调用 ◄────────────┘
                                       │
                                       ▼
                           <li><strong>Alice</strong></li>
\`\`\`

图里只有两条重点：内容的**定义**在父组件，**位置**由子组件决定；两者通过 \`$slots\` 上的函数对接。

---

## 二、三类插槽：默认、具名与动态插槽名

### 2.1 默认插槽与后备内容

一个没有 \`name\` 的 \`<slot>\` 就是默认插槽。父组件里所有没有归属的模板内容（文本、元素、组件）都会进入 \`$slots.default\`。

\`\`\`vue
<!-- Card.vue -->
<script setup lang="ts">
defineProps<{ title?: string }>()
<\/script>

<template>
  <section class="card">
    <header v-if="title || $slots.header">
      <slot name="header">{{ title }}</slot>
    </header>
    <div class="card__body">
      <slot>暂无内容</slot>
    </div>
  </section>
</template>
\`\`\`

\`\`\`vue
<!-- 父组件 -->
<template>
  <Card title="最近活动">
    <p>这段没有名字的内容进入默认插槽。</p>
    <template #header>
      <h3>自定义标题</h3>
    </template>
  </Card>
</template>
\`\`\`

\`<slot>暂无内容</slot>\` 中间的“暂无内容”就是**后备内容（fallback）**：父组件没有向这个插槽提供任何内容时才渲染。它会被编译成 \`renderSlot\` 的第三个参数（一个工厂函数），只在 \`$slots.default\` 不存在时执行，因此后备内容里的表达式不会在父组件没传内容时被无谓求值。

需要区分两种“有没有传”的判断：

- \`v-if="$slots.header"\`：判断插槽**是否存在**。Vue 3 的 \`$slots.header\` 是函数或 \`undefined\`，适合决定“整个头部容器要不要渲染”。
- 后备内容：容器已经渲染，只是洞里放一个默认值。

父组件传空模板（例如只含注释）时，\`$slots.header\` 依然存在，\`v-if="$slots.header"\` 会通过并渲染空容器；需要严格判断时可检查 \`$slots.header?.().length\`。

### 2.2 具名插槽：\`#name\` 与 \`v-slot:name\`

具名插槽用于子组件有多个分发口的情况，典型是“头部 / 主体 / 侧边栏 / 底部”的布局组件。

\`\`\`vue
<!-- BaseLayout.vue -->
<template>
  <div class="layout">
    <aside class="layout__aside">
      <slot name="sidebar" :width="240">默认侧边栏</slot>
    </aside>
    <main class="layout__main">
      <slot />
    </main>
    <footer class="layout__footer">
      <slot name="footer" />
    </footer>
  </div>
</template>
\`\`\`

\`\`\`vue
<!-- 父组件 -->
<template>
  <BaseLayout>
    <template #sidebar="{ width }">
      <nav :style="{ width: width + 'px' }">目录</nav>
    </template>

    <p>主体内容，进入默认插槽。</p>

    <template v-slot:footer>
      <small>© 2026</small>
    </template>
  </BaseLayout>
</template>
\`\`\`

写法上有几条必须记牢的规则：

1. \`v-slot\` 只能用在 \`<template>\` 上，或者直接用在**组件标签**上（此时代表默认插槽）。写在普通 \`<div>\` 上无效。
2. \`#name\` 是 \`v-slot:name\` 的缩写，两者等价；默认插槽可以写 \`#default\` 或直接写 \`v-slot\`。
3. 缩写 \`#\` 后面必须跟插槽名，不能单独写一个 \`#\`；需要动态名字时写 \`#[name]\`。
4. 同一个组件上如果既有默认插槽内容又有具名插槽，默认插槽内容不建议再包一层 \`<template #default>\`，直接写即可，可读性更好。

常见追问是“具名插槽和 props 有什么区别”。可以这样答：props 传的是值，子组件决定怎么用；具名插槽传的是结构，父组件决定长什么样，子组件只决定放在哪个命名区域。需要子组件内部数据时，才升级为作用域插槽。

### 2.3 动态插槽名：\`#[name]\`

插槽名可以是变量，这在“标签页 / 列配置 / 权限驱动”的场景里很实用：

\`\`\`vue
<script setup lang="ts">
import { computed, ref } from 'vue'

type PanelName = 'summary' | 'detail' | 'log'
const active = ref<PanelName>('summary')
const slotName = computed<PanelName>(() => active.value)
<\/script>

<template>
  <PanelSwitcher>
    <template #[slotName]>
      <p>当前面板：{{ active }}</p>
    </template>
  </PanelSwitcher>

  <button @click="active = 'detail'">切到详情</button>
</template>
\`\`\`

动态插槽名会让编译器无法静态判断插槽集合，因此生成的是“动态插槽对象”，运行时用 \`_createSlots\` 组装，并用 \`_: 2 /* DYNAMIC */\` 标记。这意味着子组件每次更新时都要重新解析插槽，性能略低于静态具名插槽。面试里能补这一句，说明你不仅会用，还知道编译器的取舍。

### 2.4 三类插槽速查

| 类型 | 子组件写法 | 父组件写法 | 典型用途 |
|------|------------|------------|----------|
| 默认插槽 | \`<slot />\` | 直接写内容 | 卡片正文、弹窗内容 |
| 具名插槽 | \`<slot name="footer" />\` | \`<template #footer>\` | 布局分区、操作栏 |
| 动态具名 | \`<slot :name="key" />\` | \`<template #[key]>\` | 表格列、标签页 |
| 带后备内容 | \`<slot>默认值</slot>\` | 不传即生效 | 空状态兜底 |

---

## 三、作用域插槽：子组件把数据回传给父组件模板

### 3.1 它要解决的问题

\`UserList\` 负责数据获取、空状态、分页，但它不知道每个用户该展示成什么样：有的页面要头像加昵称，有的页面要邮箱加操作按钮，有的页面要整行可点击。如果把这些展示逻辑写成 props 开关，组件会迅速膨胀；如果让父组件自己 \`v-for\`，又失去了列表组件的复用价值。

作用域插槽的做法是：**子组件继续负责“遍历与位置”，把每一项的内部数据通过 \`<slot :user="user" />\` 交给父组件，父组件只负责“这一项长什么样”**。于是 \`UserList\` 可以一无所知地复用，展示逻辑 100% 留在调用方。

\`\`\`vue
<!-- UserList.vue -->
<script setup lang="ts">
interface User {
  id: number
  name: string
  email: string
}

defineProps<{ users: User[] }>()

defineSlots<{
  item(props: { user: User; index: number }): unknown
}>()
<\/script>

<template>
  <ul class="user-list">
    <li v-for="(user, index) in users" :key="user.id">
      <slot name="item" :user="user" :index="index">
        {{ index + 1 }}. {{ user.name }}
      </slot>
    </li>
  </ul>
</template>
\`\`\`

\`\`\`vue
<!-- 父组件 -->
<script setup lang="ts">
const users = [
  { id: 1, name: 'Alice', email: 'alice@example.com' },
  { id: 2, name: 'Bob', email: 'bob@example.com' },
]
<\/script>

<template>
  <UserList :users="users">
    <template #item="{ user, index }">
      <span class="badge">{{ index + 1 }}</span>
      <strong>{{ user.name }}</strong>
      <a :href="\`mailto:\${user.email}\`">{{ user.email }}</a>
    </template>
  </UserList>
</template>
\`\`\`

\`<slot name="item" :user="user" :index="index" />\` 上的 \`:user\`、\`:index\` 被称为**插槽 prop（slot props）**。父组件通过 \`#item="{ user, index }"\` 解构拿到它们。注意 Vue 3 里没有单独的 \`slot-scope\` 属性，解构直接写在 \`v-slot\` 的值里。

### 3.2 为什么“数据在谁手里，作用域就在谁那里”

组件实例的渲染作用域是封闭的：父组件模板里的表达式只能访问父组件的 \`setup\` 状态、\`props\`、\`$attrs\` 等；子组件模板里的表达式只能访问子组件的状态。插槽内容虽然“渲染在子组件的位置上”，但它的**源码写在父组件模板里**，编译器把它编译进了父组件的渲染函数，所以它的作用域是父组件，而不是子组件。

\`\`\`text
数据归属                          代码归属
子组件内部 user 对象   ──slot props──▶  父组件模板里的 { user }
（子 setup 的私有状态）                （编译进父 render 的表达式）

若没有 slot props：
父组件模板想写 user.name  →  编译报错 / 运行时 undefined
因为父组件作用域里根本没有 user 这个变量
\`\`\`

所以“作用域插槽”这个名字其实非常准确：它并没有把父组件的模板搬进子组件的作用域，而是**在父组件的作用域里开了一个参数入口**，让子组件把数据作为函数实参递进来。数据仍然属于子组件，求值仍然发生在父组件。理解这一点，就能理解为什么在插槽内容里能访问父组件的 \`ref\`，却必须通过 slot props 才能拿到子组件的 \`row\`。

这也带来一个实践结论：**插槽 props 是函数调用参数，不是长期有效的响应式引用**。对象本身是响应式时，属性读取仍会被追踪；但把 \`user.name\` 解构成本地字符串后，它不会自动跟随后续变化。

### 3.3 TypeScript：\`defineSlots\` 与 \`useSlots\`

Vue 3.3+ 提供了 \`defineSlots\` 宏，给插槽声明类型；Vue 3.4 进一步稳定了泛型组件，因此可以写出下面的表格组件：

\`\`\`vue
<!-- DataTable.vue -->
<script setup lang="ts" generic="T extends Record<string, unknown>">
interface Column {
  key: string
  title: string
  width?: number
}

defineProps<{ columns: Column[]; rows: T[] }>()

defineSlots<{
  [name: string]: (props: { row: T; value: unknown; index: number }) => unknown
}>()
<\/script>

<template>
  <table class="data-table">
    <thead>
      <tr>
        <th v-for="col in columns" :key="col.key" :style="{ width: col.width ? \`\${col.width}px\` : undefined }">
          {{ col.title }}
        </th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="(row, index) in rows" :key="index">
        <td v-for="col in columns" :key="col.key">
          <slot :name="col.key" :row="row" :value="row[col.key]" :index="index">
            {{ row[col.key] }}
          </slot>
        </td>
      </tr>
    </tbody>
  </table>
</template>
\`\`\`

父组件使用时，\`#status="{ value }"\` 的 \`value\` 会被推断为 \`unknown\`（因为列 key 是动态的），需要断言或收窄；如果列是有限枚举，把 \`key\` 改成联合类型，类型提示会立即精确起来。运行时读取插槽可以用 \`useSlots()\`：

\`\`\`ts
import { useSlots } from 'vue'

const slots = useSlots()
const hasActions = Boolean(slots.actions)
\`\`\`

\`$slots\` / \`useSlots()\` 返回的对象**不是响应式的**，它会在父组件重新渲染、插槽集合变化时被整体更新；因此不要在 \`watch\` 里期待它逐次触发，也不要把 \`slots.default()\` 的结果缓存到模块级变量。

---

## 四、编译视角：插槽如何变成 \`$slots\` 上的函数

### 4.1 一句话结论

Vue 3 中，**插槽就是挂在 \`$slots\` 对象上的函数**：父组件把自己的模板片段编译成 \`withCtx(() => [...])\` 形式的函数，子组件在渲染时通过 \`renderSlot\` 调用它。没有 vnode 列表的“搬运”，只有函数的调用。

\`\`\`text
父组件 render                         子组件 render
─────────────────────────────         ─────────────────────────────
$slots = {                            renderSlot($slots, 'item', props, fallback)
  item: withCtx(({ user }) => [ … ])     │
}                                       ├─ 取 $slots.item
        │                               ├─ 以 slot props 为实参调用
        └────────── 作为 vnode 的         ├─ 返回 vnode 数组
                    children 传入  ──────▶└─ 交给 patch 渲染
\`\`\`

### 4.2 父组件：template → render

输入（父组件模板）：

\`\`\`vue
<UserList :users="users">
  <template #item="{ user, index }">
    <span class="badge">{{ index + 1 }}</span>
    <strong>{{ user.name }}</strong>
    <a :href="\`mailto:\${user.email}\`">{{ user.email }}</a>
  </template>
</UserList>
\`\`\`

编译产物（简化，保留关键调用与 PatchFlags）：

\`\`\`js
import {
  createBlock as _createBlock,
  openBlock as _openBlock,
  createElementVNode as _createElementVNode,
  toDisplayString as _toDisplayString,
  withCtx as _withCtx,
} from 'vue'

function render(_ctx, _cache) {
  return (
    _openBlock(),
    _createBlock(UserList, { users: _ctx.users }, {
      item: _withCtx(({ user, index }) => [
        _createElementVNode('span', { class: 'badge' }, _toDisplayString(index + 1), 1 /* TEXT */),
        _createElementVNode('strong', null, _toDisplayString(user.name), 1 /* TEXT */),
        _createElementVNode('a', { href: \`mailto:\${user.email}\` }, _toDisplayString(user.email), 1 /* TEXT */),
      ]),
      _: 1 /* STABLE */,
    })
  )
}
\`\`\`

三个细节值得注意：

- 插槽内容不是立即求值的 vnode 数组，而是 \`withCtx\` 包裹的**函数**。函数体里才会读取 \`user.name\`、\`user.email\`，也就是说“什么时候调用，什么时候求值”。
- \`_: 1\` 表示插槽集合是静态稳定的（名字固定）。存在动态插槽名时，编译器改用 \`_createSlots\` 并在运行时组装，标记变成 \`_: 2 /* DYNAMIC */\`。
- \`1 /* TEXT */\` 是 PatchFlag，告诉运行时这个节点的文本是动态的，diff 时只需比较文本。

### 4.3 子组件：template → render

输入（子组件模板）：

\`\`\`vue
<ul class="user-list">
  <li v-for="(user, index) in users" :key="user.id">
    <slot name="item" :user="user" :index="index">
      {{ index + 1 }}. {{ user.name }}
    </slot>
  </li>
</ul>
\`\`\`

编译产物（简化）：

\`\`\`js
import {
  createElementBlock as _createElementBlock,
  createElementVNode as _createElementVNode,
  createTextVNode as _createTextVNode,
  openBlock as _openBlock,
  renderList as _renderList,
  renderSlot as _renderSlot,
  toDisplayString as _toDisplayString,
} from 'vue'

function render(_ctx, _cache) {
  return (
    _openBlock(),
    _createElementBlock('ul', { class: 'user-list' }, [
      (_openBlock(true), _createElementBlock(_Fragment, null,
        _renderList(_ctx.users, (user, index) => {
          return (
            _openBlock(),
            _createElementBlock('li', { key: user.id }, [
              _renderSlot(_ctx.$slots, 'item', { user, index }, () => [
                _createTextVNode(_toDisplayString(index + 1) + '. ' + _toDisplayString(user.name), 1 /* TEXT */),
              ]),
            ])
          )
        }), 128 /* KEYED_FRAGMENT */)
      ),
    ])
  )
}
\`\`\`

\`_renderSlot(_ctx.$slots, 'item', { user, index }, fallback)\` 做了四件事：按名字取插槽函数、把 \`{ user, index }\` 作为实参传入、把返回值规范化为 vnode 数组、插槽不存在时执行 fallback。**子组件从头到尾不关心插槽内容长什么样**，它只负责“在 \`li\` 里调用一下这个函数”。

### 4.4 \`withCtx\` 做了什么

\`withCtx\` 的核心动作是：返回一个包装函数，在调用时把 \`currentRenderingInstance\` 切换成“插槽的拥有者”（即父组件实例），执行完再恢复。

\`\`\`js
// runtime-core 中的示意实现
export function withCtx(fn, ctx = currentRenderingInstance) {
  if (!ctx) return fn

  const renderFnWithContext = (...args) => {
    const prevInstance = setCurrentRenderingInstance(ctx)
    try {
      return fn(...args)
    } finally {
      setCurrentRenderingInstance(prevInstance)
    }
  }

  renderFnWithContext._c = true        // 标记为“已包裹”，避免重复包裹
  renderFnWithContext._n = true        // 标记为“规范化过”，跳过 normalizeSlot
  return renderFnWithContext
}
\`\`\`

这个切换非常关键，它决定了三件事：

1. **作用域归属**：插槽函数体内 \`_ctx\` 的解析、\`resolveComponent\`、\`getCurrentInstance\` 都指向父组件，因此插槽内容确实运行在父组件的作用域里。
2. **依赖归属**：函数体读取响应式数据时，\`activeEffect\` 取决于当前正在执行的渲染副作用。子组件渲染时调用该函数，若读取的是父组件数据（通过 \`_ctx\`），依赖仍然登记在父组件的渲染 effect 上——因为 \`_ctx\` 的读取由父实例的代理完成，而 Vue 在访问时通过 \`instance.effect\` 关联。更准确地说：\`withCtx\` 保证 \`currentInstance\` 是父组件，从而让 \`_ctx.xxx\` 的 getter 在父组件的渲染上下文中被追踪；而通过 slot props 传入的**子组件数据**，读取发生在子组件渲染 effect 执行期间，依赖登记在子组件的 effect 上。
3. **嵌套组件归属**：插槽内创建的组件，其父实例是父组件而非子组件。

### 4.5 为什么插槽更新会触发父组件作用域的重渲染

把“谁读了数据”与“谁在渲染”分开看，就不会混乱：

\`\`\`text
场景 A：父组件数据变化（插槽内容里读了父组件的 ref）
  parent.count++ ──▶ 父组件渲染 effect 触发
                 ──▶ 父组件重新执行 render，重新生成 $slots.item 函数
                 ──▶ 子组件收到新的 slots 对象，updateSlots 后重新渲染
                 ──▶ 调用新函数，得到新 vnode，patch 到 DOM
  ⇒ 更新由父组件驱动，子组件“陪着”重渲染

场景 B：子组件数据变化（插槽内容里读了 slot props 传出的响应式数据）
  child.position.x++ ──▶ 子组件渲染 effect 触发
                      ──▶ 子组件重新执行 render
                      ──▶ 调用“已有的” $slots.item 函数，传入新的 slot props
                      ──▶ 函数内部读取新值，patch 到 DOM
  ⇒ 更新由子组件驱动，父组件的 render 不会执行

场景 C：父组件数据与插槽内容无关
  父组件重渲染 ──▶ $slots 重新生成（函数引用变化）
               ──▶ 子组件仍会更新一次（slots 被视为变更）
  ⇒ 这是插槽带来的“额外一次子组件更新”
\`\`\`

因此，“插槽更新会触发父组件重渲染”这个说法要加限定：**是插槽内容里读取的父组件数据变化，触发了父组件重渲染**，因为这段内容本身属于父组件的渲染函数。它并不是子组件“通知”父组件，而是依赖关系本来就登记在父组件上。

由此可以推出三条实战结论：

- 插槽内容里尽量只读父组件数据，避免“父组件读子组件状态”的隐式耦合；需要子组件数据就走 slot props。
- 频繁变化的子组件状态，如果通过 slot props 传给父组件模板，更新依然由子组件驱动，不会引发父组件重渲染，这正是作用域插槽的性能优势。
- 插槽函数会随父组件重渲染重新创建，函数体应保持轻量；复杂计算放进 \`computed\`。

---

## 五、典型场景：列模板、列表项与无头组件

### 5.1 表格的列模板

后台系统里最常见的需求是“同一个表格组件，不同列渲染方式不同”。用动态具名插槽可以让列配置与展示逻辑彻底解耦：组件只负责表头、行、空状态、分页，列内容交给调用方。

\`\`\`vue
<!-- 父组件 -->
<script setup lang="ts">
import { ref } from 'vue'

interface UserRow {
  id: number
  name: string
  status: 'active' | 'disabled'
}

const columns = [
  { key: 'name', title: '姓名' },
  { key: 'status', title: '状态' },
  { key: 'actions', title: '操作' },
]
const rows = ref<UserRow[]>([
  { id: 1, name: 'Alice', status: 'active' },
  { id: 2, name: 'Bob', status: 'disabled' },
])

function remove(id: number): void {
  rows.value = rows.value.filter((row) => row.id !== id)
}
<\/script>

<template>
  <DataTable :columns="columns" :rows="rows">
    <template #name="{ row }">
      <strong>{{ row.name }}</strong>
    </template>

    <template #status="{ value }">
      <span :class="['tag', value === 'active' ? 'tag--ok' : 'tag--muted']">
        {{ value === 'active' ? '在线' : '离线' }}
      </span>
    </template>

    <template #actions="{ row }">
      <button type="button" @click="remove(row.id)">删除</button>
    </template>
  </DataTable>
</template>
\`\`\`

这里 \`DataTable\` 内部是 \`<slot :name="col.key" :row="row" :value="row[col.key]" :index="index">\`，父组件用 \`#name\`、\`#status\`、\`#actions\` 一一对应。好处是：新增一列只改 \`columns\` 和加一个 \`#key\` 模板；没有提供模板的列自动走后备内容（直接输出原始值）；列渲染逻辑不再堆在表格组件内部。

### 5.2 列表项自定义渲染

列表组件的复用边界通常是“数据获取 + 遍历 + 空状态 + 加载态”，而“单项长什么样”交给调用方：

\`\`\`vue
<!-- 子组件 -->
<template>
  <ul v-if="items.length">
    <li v-for="(item, index) in items" :key="item.id">
      <slot :item="item" :index="index">{{ item.label }}</slot>
    </li>
  </ul>
  <p v-else><slot name="empty">暂无数据</slot></p>
</template>
\`\`\`

同一份数据可以配不同外观：搜索页高亮关键词、侧边栏紧凑标题、移动端卡片。组件不需要任何“展示模式”枚举，这正是插槽相较于 props 开关的核心价值。

### 5.3 无头组件（Headless）的渲染自由度

Headless 组件只封装**行为与状态**，不产出任何 UI，把状态通过作用域插槽交给调用方，由调用方决定渲染成什么。这是“作用域插槽 = 传渲染函数”这一结论最直接的产物。

\`\`\`vue
<!-- RenderlessMouse.vue：不渲染任何 UI，只提供鼠标位置 -->
<script setup lang="ts">
import { onMounted, onUnmounted, reactive } from 'vue'

const position = reactive({ x: 0, y: 0 })

function onMove(event: MouseEvent): void {
  position.x = event.clientX
  position.y = event.clientY
}

onMounted(() => window.addEventListener('mousemove', onMove))
onUnmounted(() => window.removeEventListener('mousemove', onMove))
<\/script>

<template>
  <slot :x="position.x" :y="position.y" :position="position" />
</template>
\`\`\`

\`\`\`vue
<!-- 父组件：UI 100% 自定义 -->
<template>
  <RenderlessMouse v-slot="{ x, y, position }">
    <div class="cursor-tip">
      鼠标：{{ x }}, {{ y }}
      <small>({{ position.x }}, {{ position.y }})</small>
    </div>
  </RenderlessMouse>
</template>
\`\`\`

同样的模式可以封装：下拉选择的开关状态与键盘交互、虚拟列表的可见区间、表单校验的 \`errors\` 与 \`validate\`、拖拽的 \`isDragging\` 与 \`offset\`。子组件暴露“能力”，父组件决定“皮肤”。这也解释了为什么说作用域插槽是理解高阶组件（HOC）/Render Props 的基础——React 的 Render Props 与 Vue 的作用域插槽是同一思想在不同框架里的表达：**把渲染控制权通过一个函数交还给调用方**。

---

## 六、Vue2 与 Vue3 的差异

Vue 2.6 引入了 \`v-slot\` 语法，Vue 3 在此基础上做了“归一化”：所有插槽统一为函数，\`$scopedSlots\` 被合并进 \`$slots\`，旧的 \`slot\` / \`slot-scope\` 属性被移除。

| 维度 | Vue 2 | Vue 3 |
|------|-------|-------|
| 具名插槽语法 | \`slot="header"\`（旧）/ \`v-slot:header\`（2.6+） | 只能 \`v-slot:header\` 或 \`#header\` |
| 作用域插槽语法 | \`slot-scope="props"\`（旧）/ \`v-slot:item="props"\`（2.6+） | 只能 \`v-slot:item="props"\` |
| 插槽集合 | \`$slots\` 是 vnode 数组；作用域插槽单独放在 \`$scopedSlots\`（2.6+） | 全部合并进 \`$slots\`，统一为函数；\`$scopedSlots\` 移除 |
| 读取默认插槽 | \`this.$slots.default\` 直接是 vnode 数组 | \`this.$slots.default?.()\` 返回 vnode 数组 |
| 调用作用域插槽 | \`this.$scopedSlots.item({ user })\` | \`this.$slots.item({ user })\` |
| 动态插槽名 | 2.6+ 支持 \`v-slot:[name]\` | 同名，编译为 \`_createSlots\` + \`_: 2\` |
| 插槽更新 | \`$slots\` 非响应式，需配合 \`$forceUpdate\` 等手法 | 插槽集合变化会触发子组件更新；\`$slots\` 仍非响应式 |
| 类型支持 | 无 | \`defineSlots\`（3.3+）、泛型组件（3.3+） |

\`$scopedSlots\` 合并进 \`$slots\` 是迁移时最容易出错的一点。Vue 2 里普通插槽与作用域插槽分开存放：\`$slots\` 是 vnode 数组，\`$scopedSlots\` 是函数集合；Vue 3 取消了这层区分，**所有插槽都是函数**，因此 \`this.$scopedSlots\` 直接不存在，旧代码会在运行时得到 \`undefined\`。

\`\`\`js
// Vue 2：render 函数里通过 $scopedSlots 传函数
render(h) {
  return h('UserList', {
    props: { users: this.users },
    scopedSlots: {
      item: ({ user }) => h('strong', user.name),
    },
  })
}
\`\`\`

\`\`\`ts
// Vue 3：插槽就是 $slots 上的函数
import { h } from 'vue'

export default {
  props: ['users'],
  setup(props, { slots }) {
    return () =>
      h('UserList', { users: props.users }, {
        item: ({ user }: { user: { name: string } }) => h('strong', user.name),
      })
  },
}
\`\`\`

除了 \`$scopedSlots\`，还有两处需要注意：

- \`slot\` 属性被移除。\`<template slot="header">\` 在 Vue 3 里会被当作普通属性，内容落入默认插槽，结构悄然错位——这类 bug 不报错，只能靠回归测试发现。
- \`$slots.xxx\` 从“值”变成“函数”。如果旧代码里有 \`this.$slots.default.map(...)\` 或 \`this.$slots.default[0]\`，需要改成 \`this.$slots.default?.()\` 再操作数组。

\`v-slot\` 语法自 Vue 2.6 起可用，业务模板大多能平迁；真正要逐个检查的是手写 render 函数与基于 \`$slots\` 数组结构的工具函数。

---

## 面试可讲点

### 1. 作用域插槽到底解决什么问题？

- **问题**：子组件掌握数据与遍历（分页、空状态、性能优化），父组件掌握展示（每一行长什么样），两者都想复用又都想自由。
- **方案**：子组件用 \`<slot :item="item" :index="index" />\` 把内部数据作为插槽函数的实参传出，父组件用 \`#item="{ item, index }"\` 在父作用域中取用，展示逻辑完全留在调用方。
- **取舍**：换来渲染自由与组件解耦，代价是插槽内容的依赖同时横跨父子两侧，排查更新链路时要比普通组件多问一句“这个数据是谁的”。

### 2. Vue 3 中 slot 的编译产物是什么？

- **问题**：面试官想确认你知道插槽不是“搬 vnode 数组”，而是“传函数”。
- **方案**：父组件编译为 \`$slots.item = withCtx(({ user, index }) => [...])\`，并带 \`_: 1 /* STABLE */\`；子组件编译为 \`renderSlot($slots, 'item', { user, index }, fallback)\`；动态插槽名走 \`_createSlots\` 与 \`_: 2 /* DYNAMIC */\`。
- **取舍**：函数延迟求值，插槽没被使用就不创建 vnode；但父组件每次重渲染都会生成新的函数引用，可能让子组件多更新一次，这也是插槽密集组件的性能注意点。

### 3. 具名插槽怎么用，动态名字与后备内容怎么写？

- **问题**：组件有多个分发口、插槽名由配置决定、调用方没传内容时需要兜底。
- **方案**：\`<slot name="footer" />\` 配 \`<template #footer>\`（等价 \`v-slot:footer\`）；\`<slot :name="col.key" />\` 配 \`<template #[col.key]>\`；后备内容直接写在 \`<slot>默认值</slot>\` 里，编译成 \`renderSlot\` 的 fallback 工厂函数。
- **取舍**：静态具名插槽能被编译器标记为 STABLE，更新路径最短、类型推断最好；动态插槽名灵活，但只能走运行时组装，性能和类型精度都更弱，所以列配置最好收敛成有限的联合类型。

### 4. 为什么插槽内容更新会触发父组件作用域的重渲染？

- **问题**：内容明明渲染在子组件的 DOM 位置里，为什么父组件数据一变，子组件就跟着更新？
- **方案**：插槽源码写在父组件模板里，编译进父组件的 render；\`withCtx\` 在调用时把 \`currentRenderingInstance\` 切到父实例，读取父数据时依赖登记在父组件的渲染 effect 上。父组件重渲染后生成新的插槽函数，子组件 \`updateSlots\` 后再渲染。
- **取舍**：这是“内容归属父组件”的必然结果，语义清晰、心智一致；代价是父组件的无关更新也可能带动子组件更新，高频变化的子状态应通过 slot props 传出，把更新留在子组件内部。

### 5. 作用域插槽与 props 传数据的本质区别是什么？

- **问题**：两者都能把子组件的数据交给父组件使用，为什么还需要插槽？
- **方案**：props 是值传递，位置由子组件决定、内容由子组件决定；作用域插槽传的是“渲染函数 + 调用参数”，位置与调用时机由子组件决定，内容形态由父组件决定，因此可以做到 Headless——组件只有行为，没有皮肤。
- **取舍**：插槽给调用方最大自由度，但组件契约从“数据结构”变成“渲染接口”，文档与 \`defineSlots\` 类型必须跟上；纯展示型组件用 props 更简单，强行插槽化只会增加嵌套。

### 6. Vue2 项目迁移到 Vue3，插槽要注意什么？

- **问题**：旧的 \`slot\` / \`slot-scope\` 写法、\`this.$scopedSlots\` 调用、把 \`$slots.default\` 当数组用的代码，在 Vue 3 里都会失效。
- **方案**：模板统一改为 \`v-slot\` / \`#\`；render 函数里的 \`this.$scopedSlots.foo(props)\` 改为 \`this.$slots.foo(props)\`；\`$slots.default\` 从数组变成函数，需要 \`?.()\` 调用；动态插槽名继续沿用 \`#[name]\`。
- **取舍**：\`vue/compat\` 迁移构建可以过渡，但会增大包体、掩盖真问题；一次性改干净更稳，代价是必须覆盖手写 render 函数、工具函数这类模板检查发现不了的地方。`;export{n as default};
