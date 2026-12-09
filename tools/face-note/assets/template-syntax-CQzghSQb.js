const n=`---
title: "模板语法高频考点：v-if/v-show、v-model、key 与列表渲染"
category: "Vue"
tags: ["vue3", "template", "v-if", "v-show", "v-model", "key"]
difficulty: "简单"
---

# 模板语法高频考点：v-if/v-show、v-model、key 与列表渲染

> **本文目标**：把模板里最常被问到的几条指令讲透——v-if 与 v-show 的编译产物差异、v-model 从 Vue2 到 Vue3 的契约变化、key 在 diff 中的身份作用、v-for 与 v-if 的优先级陷阱，以及事件修饰符到底被编译成了什么。所有代码均为 Vue 3.4+ 可直接运行的写法。  
> **面试定位**：Vue 面试的开场题。初级要能说出"v-if 是增删节点、v-show 是切 display"；中级要能讲清 v-model 是 props + emit 的语法糖；高级要能从编译产物和 diff 算法层面解释 key，并说得出 index 作 key 的真实事故。

---

## 目录

1. [条件渲染：v-if 与 v-show 的本质差异](#一条件渲染v-if-与-v-show-的本质差异)
2. [v-model：从语法糖到组件契约](#二v-model从语法糖到组件契约)
3. [列表渲染与 key：diff 中的身份标识](#三列表渲染与-keydiff-中的身份标识)
4. [v-for 与 v-if 同标签：优先级陷阱](#四v-for-与-v-if-同标签优先级陷阱)
5. [事件修饰符速查与编译产物](#五事件修饰符速查与编译产物)
6. [面试可讲点](#面试可讲点)

---

## 一、条件渲染：v-if 与 v-show 的本质差异

### 1.1 一句话结论

v-if 控制的是**是否渲染**，v-show 控制的是**是否显示**。一个是结构层面的增删，一个是样式层面的开关。

v-if 在编译阶段被展开成三元表达式，条件为假时该位置只留一个注释占位节点，切换时走完整的 mount / unmount 流程；v-show 无论条件真假都会创建真实 DOM，编译后是一个带 \`vShow\` 指令的普通元素，切换时只改 \`el.style.display\`。

### 1.2 编译产物对比

先看模板：

\`\`\`vue
<template>
  <div>
    <p v-if="visible">A</p>
    <p v-else>B</p>
    <p v-show="visible">C</p>
  </div>
</template>
\`\`\`

对应的编译产物（简化，保留关键调用）：

\`\`\`js
// Vue 3.4 编译结果（省略 import 与缓存）
function render(_ctx) {
  return (_openBlock(), _createElementBlock('div', null, [
    // v-if：三元表达式 + 注释占位
    _ctx.visible
      ? (_openBlock(), _createElementBlock('p', { key: 0 }, 'A'))
      : (_openBlock(), _createElementBlock('p', { key: 1 }, 'B')),
    // v-show：普通元素 + 运行时指令
    _withDirectives(
      _createElementVNode('p', null, 'C'),
      [[_vShow, _ctx.visible]]
    )
  ]))
}
\`\`\`

两个细节值得记住：

- 假分支不是"什么都不渲染"，而是 \`_createCommentVNode('v-if', true)\` 生成一个注释节点。它保证了父容器子节点的位置稳定，后续兄弟节点的 patch 不会错位。
- \`vShow\` 是运行时指令：\`beforeMount\` 时把原始 \`display\` 记到 \`el._vod\` 上，更新时执行 \`el.style.display = value ? el._vod : 'none'\`。这也是为什么元素自带的 \`style="display:flex"\` 能被正确还原，而不是被写死成空字符串。

### 1.3 四个容易被追问的细节

**（1）惰性：v-if 为假时子树根本不存在**

这意味着子组件的 \`setup\`、\`onMounted\`、内部请求、\`watch\` 都不会执行。所以"默认折叠的重量级面板"用 v-if 可以真正做到零成本；反过来，如果你依赖"组件一创建就去拉数据"这个副作用，v-if 为假时它压根不会发生，这里经常出 bug。

**（2）v-else 会复用节点，导致状态残留**

\`v-if / v-else-if / v-else\` 是同一条分支链。切换时如果新旧 vnode 的 type 相同（同是 \`input\`、同是 \`Child\`）且都没有 key，patch 会认为"还是同一个节点"，于是复用同一个 DOM 与同一个组件实例。

\`\`\`vue
<template>
  <input v-if="isPhone" placeholder="手机号" />
  <input v-else placeholder="邮箱" />
</template>
\`\`\`

两个分支各输入一段文字后来回切换，会发现内容还在——DOM 被复用了。要让它真正"换一个"，给两个分支加上不同的 key：\`key="phone"\` / \`key="email"\`。这也是"为什么 v-if 切换后表单状态没重置"的标准答案。

**（3）v-show 不能写在 \`<template>\` 上**

\`<template>\` 不产生真实元素，没有 \`style\` 可以写；而 v-if 可以合法地写在 \`<template>\` 上，用来控制一组兄弟节点。

**（4）生命周期与状态**

v-if 每次切换都完整走 \`onMounted\` / \`onUnmounted\`（含子组件），组件状态默认清零；v-show 只在首次渲染时挂载一次，之后切换不触发组件生命周期，内部状态（滚动位置、已加载的图表实例、输入框光标）全部保留。需要"保留状态又要销毁开销"的中间态，可以用 \`v-if\` + \`<KeepAlive>\`。

### 1.4 选型判据

| 维度 | v-if | v-show |
| --- | --- | --- |
| 初始渲染 | 条件为假时几乎零成本 | 无论真假都创建 DOM |
| 切换成本 | unmount + mount 整棵子树 | 一次 style 赋值 |
| 组件状态 | 切换即销毁，状态丢失 | 完整保留 |
| 生命周期 | 每次切换都触发 | 仅首次触发 |
| 支持 \`<template>\` | 支持 | 不支持 |

判断顺序很简单：先看切换频率，再看初始渲染成本，最后看是否需要保留状态。

\`\`\`text
v-if（真实增删）                        v-show（display 切换）
──────────────────────                 ──────────────────────
初始 visible=false                     初始 visible=false
  └─ 不创建子树，setup 不执行             └─ 子树照样挂载，setup/生命周期跑完
切换 true                              切换 true
  └─ 挂载整棵子树（含子组件实例）          └─ el.style.display = el._vod
切换 false                             切换 false
  └─ 卸载子树、解绑事件、状态丢失          └─ el.style.display = 'none'
\`\`\`

结论：**频繁切换用 v-show；初始隐藏且渲染成本高用 v-if；需要保留内部状态用 v-show（或 v-if + KeepAlive）；涉及权限、异步数据是否存在这类"结构性"条件用 v-if。**

---

## 二、v-model：从语法糖到组件契约

### 2.1 Vue2：写死的 value + input

\`\`\`vue
<template>
  <input v-model="msg" />
  <MyInput v-model="msg" />
</template>
\`\`\`

\`\`\`js
// Vue 2 编译产物（简化）
h('input', {
  domProps: { value: msg },
  on: { input: (e) => { msg = e.target.value } }
})

h('MyInput', {
  props: { value: msg },
  on: { input: (v) => { msg = v } }
})
\`\`\`

Vue2 把契约硬编码成 \`value\` 这个 prop 加 \`input\` 这个事件。想换名字只能给组件加 \`model: { prop: 'checked', event: 'change' }\`，而且一个组件只能有一个 v-model——这是 Vue2 里被吐槽最多的限制之一。

### 2.2 Vue3：modelValue + update:modelValue

\`\`\`js
// 原生元素：走运行时指令，而不是内联 handler
_withDirectives(
  _createElementVNode('input', null, null, 8 /* NEED_PATCH */),
  [[_vModelText, msg.value]]
)

// 组件：退回最朴素的 props + emit 约定
_createVNode(MyInput, {
  modelValue: msg.value,
  'onUpdate:modelValue': ($event) => (msg.value = $event)
})
\`\`\`

原生元素之所以用 \`vModelText\` 指令而不是模板里直接写 \`@input\`，是因为它要统一处理 IME 中文输入法的 \`compositionstart / compositionend\`（避免拼音阶段就写回）、\`.lazy / .number / .trim\` 三种修饰符、以及 \`el.value\` 与组件内部赋值函数 \`el._assign\` 的同步。这些逻辑放进运行时只写一份，比每个模板各生成一遍划算。

### 2.3 组件上的多个 v-model

Vue3 把默认 prop 从 \`value\` 换成了 \`modelValue\`，事件从 \`input\` 换成了 \`update:modelValue\`；而 \`v-model:xxx\` 就是允许你自定义这个"名字"。

\`\`\`vue
<template>
  <UserForm v-model:name="form.name" v-model:age.number="form.age" />
</template>
\`\`\`

\`\`\`js
_createVNode(UserForm, {
  name: form.name,
  'onUpdate:name': ($event) => (form.name = $event),
  age: form.age,
  'onUpdate:age': ($event) => (form.age = $event),
  ageModifiers: { number: true }
})
\`\`\`

规则一句话：\`v-model:foo\` → prop 名 \`foo\` + 事件名 \`update:foo\` + 修饰符对象 \`fooModifiers\`。不写参数时的 \`foo\` 就是 \`modelValue\`，修饰符对象就是 \`modelModifiers\`。

### 2.4 子组件该怎么写（含 3.4 的 defineModel）

3.4 之前的显式写法，也是面试时最该能背出来的形态：

\`\`\`vue
<script setup lang="ts">
const props = defineProps<{
  modelValue: string
  modelModifiers?: { trim?: boolean }
}>()

const emit = defineEmits<{ 'update:modelValue': [value: string] }>()

function onInput(event: Event) {
  let value = (event.target as HTMLInputElement).value
  if (props.modelModifiers?.trim) value = value.trim()
  emit('update:modelValue', value)
}
<\/script>

<template>
  <input :value="modelValue" @input="onInput" />
</template>
\`\`\`

3.4 起可以直接用编译宏，语义完全等价，只是省掉了样板代码：

\`\`\`vue
<script setup lang="ts">
// 默认 modelValue；解构出的 modifiers 是修饰符对象
const [model, modifiers] = defineModel<string>({
  set: (value) => (modifiers.trim ? value.trim() : value)
})

// 命名 v-model：对应 v-model:title
const [title] = defineModel<string>('title', { default: '' })
<\/script>

<template>
  <input v-model="model" />
  <input v-model="title" />
</template>
\`\`\`

\`defineModel()\` 展开后依然是 \`modelValue\` prop + \`update:modelValue\` emit，所以它不改变原理，只是把"约定"封装成了宏。注意它要求组件开启 \`defineModel\` 支持（3.4 已稳定，3.3 需要实验性开关）。

### 2.5 三个修饰符与一个常见误解

- \`.lazy\`：把监听事件从 \`input\` 换成 \`change\`，输入过程中不写回，失焦或回车才同步，适合"少一些中间态更新"的搜索框。
- \`.number\`：用 \`looseToNumber\` 转换，空串或非数字会保留原字符串，而不是变成 \`NaN\`。
- \`.trim\`：写回前去首尾空白。

**误解**：把 \`.trim\`、\`.number\` 写在自定义组件上，以为框架会自动帮你处理。实际不会——修饰符只是被打包成 \`modelModifiers\` / \`xxxModifiers\` 传进组件，处理与否完全由组件自己决定。这是追问率很高的一题。

---

## 三、列表渲染与 key：diff 中的身份标识

### 3.1 key 在 diff 里到底做什么

同层比较时，Vue 走的是 \`patchKeyedChildren\`：先同步头尾指针处理"只增只删"的常见情况，中间乱序部分用 Map 建立 \`key → index\` 索引，找出可复用的旧节点，再用最长递增子序列（LIS）算出最少移动次数，最后处理新增与删除。

复用的前提是 \`isSameVNodeType(n1, n2)\`：**type 相同且 key 相同**。所以 key 不是"给数组用的装饰"，而是 vnode 的身份标识——它决定"这个位置上的节点还是不是原来那个节点"。

### 3.2 反例一：未受控的 DOM 状态错位

\`\`\`vue
<script setup lang="ts">
import { ref } from 'vue'

const rows = ref(['前端', '后端', '测试'])
<\/script>

<template>
  <ul>
    <li v-for="(row, index) in rows" :key="index">
      <input type="checkbox" />
      {{ row }}
      <button @click="rows.splice(index, 1)">删除</button>
    </li>
  </ul>
</template>
\`\`\`

操作步骤：勾选第二行"后端" → 删除第一行。你会看到勾选**留在了第一行**，而第一行现在显示的是"后端"。原因是复选框的勾选状态存在 DOM 自身（未受控），而 \`:key="index"\` 告诉 diff"位置 0 还是原来那个节点"，于是 DOM 被原地复用，状态跟着位置走、而不是跟着数据走。

### 3.3 反例二：组件内部状态串行

这个更隐蔽，因为数据本身看起来是对的：

\`\`\`vue
<!-- RowItem.vue -->
<script setup lang="ts">
import { ref } from 'vue'

const props = defineProps<{ label: string }>()
const editing = ref(false)
const draft = ref(props.label)
<\/script>

<template>
  <div>
    <input v-if="editing" v-model="draft" />
    <span v-else>{{ label }}</span>
    <button @click="editing = !editing">{{ editing ? '取消' : '编辑' }}</button>
  </div>
</template>
\`\`\`

\`\`\`vue
<!-- 父组件：错误写法 -->
<template>
  <ul>
    <RowItem v-for="(row, index) in rows" :key="index" :label="row" />
  </ul>
</template>
\`\`\`

点击第一行进入编辑态 → 删除第一行。结果是"编辑态"迁移到了下一行，而且 \`draft\` 里还是被删掉那条的内容。因为 RowItem 实例没有被销毁，只换了 \`label\` 这个 prop，内部的 \`editing\` 与 \`draft\` 原封不动。

修复只要一行：\`:key="row.id"\`。前提是数据有稳定唯一 id——后端没有就请补，或者前端在数据进入列表时生成一次并随对象持久保存，绝不能在模板里现算。

### 3.4 key 复用流程与三条实践规则

\`\`\`text
旧列表 A(1) B(2) C(3)   新列表 C(3) A(1) B(2)

【无 key / index 作 key】按位置 patch
  pos 0: A → C   类型相同 → 复用 A 的 DOM 与实例，只改 props/text
  pos 1: B → A   复用 B 的 DOM 与实例
  pos 2: C → B   复用 C 的 DOM 与实例
  结果：3 次 patch，0 次移动；组件内部状态留在原位 → 错位

【稳定 id 作 key】按身份 patch
  build map: { 1→0, 2→1, 3→2 }
  C 在旧列表中存在 → 标记复用，记录新位置
  A、B 相对顺序未变 → 命中最长递增子序列，不移动
  结果：0 次新建/销毁，1 次移动；DOM 跟着数据走，状态跟着实例走
\`\`\`

实践规则：

1. 用稳定唯一值：数据库 id、一次性生成的 uuid。
2. 不要用 \`Math.random()\`、\`Date.now()\`、\`JSON.stringify(item)\` 这类每次渲染都可能变化的表达式——那等于每次全量重建，性能与状态双输，还会打断过渡动画。
3. \`<template v-for>\` 时 key 写在 \`<template>\` 上，内部子元素不要再写 key，否则会覆盖外层身份。
4. key 也可以主动用来"强制重建"：\`<router-view :key="$route.fullPath" />\` 让同组件不同参数时重新初始化；切换 Tab 时重置表单也是这个套路。

---

## 四、v-for 与 v-if 同标签：优先级陷阱

### 4.1 两个大版本的优先级是反的

**Vue2**：v-for 优先级高于 v-if。\`<li v-for="item in list" v-if="item.done">\` 是能跑的，\`item\` 可用；但每次渲染都会把整张列表构造出来再逐项判断删掉，白白多遍历一遍、多创建一批 vnode。

**Vue3**：v-if 优先级高于 v-for。同一行代码里，v-if 的表达式会在 v-for 的作用域之外求值，\`item\` 不可见。dev 环境下你会看到 \`Property "item" was accessed during render but is not defined on instance\`，或者直接 \`Cannot read properties of undefined (reading 'done')\`。这正是 Vue2 项目升级 Vue3 时最典型的模板报错来源——同一份代码，语义翻转了。

更关键的是语义问题：v-if 被提到外层后，它判断的是"整个列表要不要渲染"，而不是"某一项要不要渲染"。你在里面写的 \`item.done\` 既拿不到值，也起不到过滤作用；而那个条件表达式依然会在每次组件重渲染时被重新求值，列表本身还是要完整地 v-for 一遍，做了两件互相矛盾的事。

ESLint 的 \`vue/no-use-v-if-with-v-for\` 规则就是专门拦这个的，建议开启。

### 4.2 三种正确写法

**写法一：computed 预过滤（首选）**

\`\`\`vue
<script setup lang="ts">
import { computed, ref } from 'vue'

interface Task {
  id: number
  title: string
  done: boolean
}

const tasks = ref<Task[]>([])
const doneTasks = computed(() => tasks.value.filter((task) => task.done))
<\/script>

<template>
  <ul>
    <li v-for="task in doneTasks" :key="task.id">{{ task.title }}</li>
  </ul>
</template>
\`\`\`

好处：过滤逻辑可单测、依赖追踪精确（只有 \`done\` 变化才重算）、模板只剩一行 v-for。数据量大时还可以把过滤下沉到接口参数。

**写法二：整表开关提到外层容器**

\`\`\`vue
<template>
  <section v-if="tasks.length">
    <ul>
      <li v-for="task in tasks" :key="task.id">{{ task.title }}</li>
    </ul>
  </section>
  <p v-else>暂无任务</p>
</template>
\`\`\`

**写法三：确实要逐项条件，就用 \`<template>\` 包一层**

\`\`\`vue
<template>
  <template v-for="task in tasks" :key="task.id">
    <li v-if="task.done">{{ task.title }}</li>
  </template>
</template>
\`\`\`

此时 v-for 的宿主是 \`<template>\`，v-if 落在其内部，\`task\` 在作用域内，能正常工作；但它在语义上仍是"先遍历再判断"，性能不如 computed 预过滤，只在需要给每个匹配项加不同结构时才用。

---

## 五、事件修饰符速查与编译产物

### 5.1 编译产物

\`\`\`vue
<template>
  <form @submit.prevent="onSubmit">
    <button @click.stop="select">选中</button>
    <button @click.once="track">上报</button>
    <div @scroll.passive="onScroll" />
    <input @keyup.enter="search" />
    <li @click.self="close" />
    <div @click.capture="log" />
  </form>
</template>
\`\`\`

\`\`\`js
// 简化编译产物
_createElementVNode('form', {
  onSubmit: _withModifiers(onSubmit, ['prevent'])
})
_createElementVNode('button', { onClick: _withModifiers(select, ['stop']) })
_createElementVNode('button', { onClickOnce: track })      // 后缀进事件名
_createElementVNode('div', { onScrollPassive: onScroll })  // 同上
_createElementVNode('input', { onKeyup: _withKeys(search, ['enter']) })
_createElementVNode('li', { onClick: _withModifiers(close, ['self']) })
_createElementVNode('div', { onClickCapture: log })
\`\`\`

分两类记：

- \`.stop / .prevent / .self\` 和系统键（\`.ctrl / .shift / .alt / .meta / .exact\`）→ \`withModifiers(handler, [...])\`，运行时在真正调用 handler 之前逐个执行守卫。
- \`.once / .passive / .capture\` → 编译器把修饰符拼到事件属性名后缀上（\`onClickOnce\`、\`onScrollPassive\`、\`onClickCapture\`），真实运行时的 \`parseName\` 再把后缀拆出来，变成 \`addEventListener\` 的 \`options\`。因为它们对应的是浏览器 API 的能力，而不是"调用前的判断"。

### 5.2 几个语义细节

- \`.self\` 用的是 \`e.target !== e.currentTarget\` 就跳过，子元素冒泡上来的点击会被直接丢弃，**不是**"停止冒泡"。
- \`.passive\` 不要和 \`.prevent\` 同用：passive 向浏览器承诺"不阻止默认行为"，\`preventDefault\` 会被忽略，Vue 在 dev 下会给出警告。滚动容器里想提升滚动性能，用 \`.passive\`；想阻止表单提交，用 \`.prevent\`。
- 修饰符顺序有意义：\`.self.prevent\` 在 self 检查失败时不会再执行 prevent，而 \`.prevent.self\` 无论是否 self 都会先 prevent。
- 内联语句也会被编译成函数并缓存：\`@click="count++"\` → \`onClick: ($event) => (count++)\`，带 \`_cache\` 复用，但不要在里面塞多行逻辑。

---

## 面试可讲点

### 1. v-model 到底是什么？

- **问题**：面试官常问"v-model 的原理"，很多人只答"双向绑定"，答不出具体约定。
- **方案**：v-model 是语法糖。Vue2 编译成 \`value\` prop + \`input\` 事件（组件可用 \`model\` 选项改写）；Vue3 编译成 \`modelValue\` prop + \`update:modelValue\` 事件，命名写法 \`v-model:foo\` 对应 \`foo\` + \`update:foo\`，修饰符打包成 \`modelModifiers\` 传下去。原生元素的 v-model 走 \`vModelText\` 运行时指令，额外负责 IME 与修饰符。
- **取舍**：把契约统一成 props + emit 之后，组件可以完全不感知"被 v-model 绑定了"，使用者也能拿到完整控制权；代价是子组件必须自己实现 \`emit('update:modelValue')\`，忘了就会"只读不可写"，这是新手最常见的 v-model 失效原因。

### 2. key 为什么不能用 index？

- **问题**：用 index 当 key 在静态列表里看不出问题，一旦有插入、删除、排序，就会出"状态错位"，且数据本身往往还是对的，排查成本极高。
- **方案**：index 表达的是"位置"，key 应该表达"身份"。位置不变身份变（头插）时，diff 按位置复用 DOM 与组件实例，内部状态（输入框内容、勾选态、展开态）就留在原位。改用稳定唯一 id 后，diff 按身份匹配、配合最长递增子序列只做必要移动，状态跟着实例走。
- **取舍**：稳定 id 需要数据层配合，纯净的字符串数组可能没有 id，这时宁可在数据进入列表时生成一次 uuid 并随对象保存，也不要现算随机数；随机 key 每次都不同，等于放弃复用，性能和动画都会变差。

### 3. v-if 和 v-show 怎么选？

- **问题**：两者都能"隐藏"，但成本模型完全相反，选错会在滚动列表或大表单里暴露性能问题。
- **方案**：v-if 是真实的挂载/卸载，假值时零成本、切换时重建子树；v-show 总是渲染，切换只改 \`display\`。频繁切换（Tab、折叠面板、hover 浮层）用 v-show；初始隐藏且子树重（图表、富文本、大列表）用 v-if；必须保留内部状态用 v-show 或 \`v-if + KeepAlive\`。
- **取舍**：v-show 的前期渲染成本无法避免，首屏如果有一堆默认隐藏的重组件，会把首屏拖慢；v-if 省了首屏却把成本转移到每次切换，还可能丢失状态，需要按实际交互频率取舍，而不是背口诀。

### 4. 为什么不建议 v-for 和 v-if 写在同一个标签上？

- **问题**：Vue2 与 Vue3 优先级相反，同一行代码在两个版本里行为不同；Vue3 中 \`v-if\` 先求值，拿不到 \`item\`，直接报错。
- **方案**：把"是否渲染"和"渲染什么"拆开。按条件过滤用 computed 预过滤，模板里只留 v-for；整表开关用外层容器包住；确实需要逐项判断时用 \`<template v-for>\` 包住内层 \`v-if\`，并开启 \`vue/no-use-v-if-with-v-for\`。
- **取舍**：computed 多一个变量，但可测试、依赖精确、模板更干净；\`<template>\` 包一层虽然能跑，语义上还是"先遍历再判断"，列表大时仍是浪费。

### 5. 事件修饰符被编译成了什么？

- **问题**：\`.passive\` 为什么不能和 \`.prevent\` 共存，\`.self\` 为什么不是阻止冒泡，靠背 API 很容易记混。
- **方案**：分两类看编译产物。\`.stop/.prevent/.self\` 是"调用前守卫"，编译成 \`withModifiers(handler, [...])\`；\`.once/.passive/.capture\` 是"注册时的浏览器选项"，编译进事件名后缀（\`onClickOnce\`），运行时 \`parseName\` 解析成 \`addEventListener\` 的 options。键盘修饰符走 \`withKeys\`。
- **取舍**：守卫方式让逻辑清晰、可以在任何事件上叠加，但它发生在事件已经到达元素之后；\`.passive\` 这类选项能影响浏览器层面的滚动/默认行为，代价是与 \`.prevent\` 互斥，需要提前决定"到底要不要阻止默认行为"。
`;export{n as default};
