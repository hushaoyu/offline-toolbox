const n=`---
title: "Vue3 编译优化：静态提升、PatchFlags 与 Block Tree"
category: "Vue"
tags: ["vue3", "compiler", "patchflags", "block-tree", "hoist"]
difficulty: "高"
---

# Vue3 编译优化：静态提升、PatchFlags 与 Block Tree

> **本文目标**：从编译器的视角拆解 Vue3 的更新加速手段，弄清静态提升（hoistStatic）、预字符串化、PatchFlags 位标记、Block Tree 与事件缓存分别解决了什么问题，并能用编译产物佐证结论。  
> **面试定位**：高级前端高频考点，区分「背过结论」和「读过产物」的候选人，通常与响应式原理、diff 算法、模板 vs JSX 一起追问。

---

## 目录

1. [优化动机：为什么全量 diff 是浪费](#一优化动机为什么全量-diff-是浪费)
2. [编译流水线：从模板到 render 函数](#二编译流水线从模板到-render-函数)
3. [静态提升与预字符串化](#三静态提升与预字符串化)
4. [PatchFlags：用位运算给 diff 划重点](#四patchflags用位运算给-diff-划重点)
5. [Block Tree：把递归比树变成遍历数组](#五block-tree把递归比树变成遍历数组)
6. [cacheHandler：内联事件的缓存](#六cachehandler内联事件的缓存)
7. [面试可讲点](#面试可讲点)

---

## 一、优化动机：为什么全量 diff 是浪费

要理解 Vue3 的编译优化，先要接受一个前提：**模板中的大部分内容是永远不会变的**。一个典型页面里，静态标签、静态 class、静态文本、嵌套结构占绝大多数，真正随状态变化的只有插值、绑定属性、动态列表这几处。而以 Vue2 为代表的运行时 diff，对此一视同仁。

Vue2 的更新流程可以概括为：组件数据变化 → 重新执行 render → 生成新的 vnode 树 → 用 \`patch(oldVnode, newVnode)\` 从头递归比对。\`patch\` 里会对每个节点做 \`sameVnode\` 判断、比较 \`children\`、执行 \`updateChildren\` 的双端比对。问题在于：

- **静态节点被反复创建**：\`render\` 每执行一次，\`h('div', { class: 'static' }, 'hello')\` 就新造一个 vnode 对象，哪怕它的内容永远不会变。
- **静态节点被反复比对**：即使新旧 vnode 完全一样，\`patch\` 也要逐层走进去，比较 tag、key、props、children，最后得出「不用动」的结论。
- **信息在运行时已经丢失**：编译器其实早就知道「这段是静态的」「这个 div 只有 class 会变」，但它把这些信息扔掉了，运行时只能靠值比较重新推断。

Vue3 的思路是把这句话反过来：**编译期已知的信息，就应该在编译期固化下来，别留给运行时猜**。于是优化被拆成两层：

1. **减少创建**：静态内容不在 render 中重复创建（静态提升），连续静态节点直接变成一段 HTML 字符串（预字符串化）。
2. **减少比对**：给动态节点打上 PatchFlags，diff 时用位运算判断「只需要更新哪一部分」；用 Block Tree 把动态节点收集成一个扁平数组，diff 时直接遍历数组，不再递归整棵树。

一个直观的量级对比：一个 100 层、1000 个节点的静态页面树，只有 3 处文本插值。Vue2 一次更新要做上千次节点比较，Vue3 在理想情况下只需遍历 3 个动态节点。这不是微优化，而是把复杂度从「结构规模」降到了「动态点规模」。

但也要清楚它的边界：**编译优化只对模板（SFC / template 选项）生效**。手写 render 函数或用 JSX 时，编译器拿不到静态结构，PatchFlags 与 Block Tree 都无从生成，退化回接近 Vue2 的运行时行为。这正是「模板 vs JSX」讨论的真正落点。

---

## 二、编译流水线：从模板到 render 函数

Vue3 的模板编译分三个阶段，与 Vue2 的 \`parse → optimize → generate\` 一脉相承，但把「optimize」从打 \`static\` 标记扩展成了完整的静态分析与代码生成。源码位于 \`@vue/compiler-core\`，SFC 场景由 \`@vue/compiler-sfc\` 统一编排。

\`\`\`text
template 字符串
      │
      ▼
┌──────────────────────────────────────────────┐
│ 1. parse   @vue/compiler-core/parser.ts      │
│    HTML 词法 / 语法分析 → AST                │
│    节点类型：ELEMENT / TEXT / INTERPOLATION  │
└──────────────────────────────────────────────┘
      │  AST（含 source 位置信息，便于报错）
      ▼
┌──────────────────────────────────────────────┐
│ 2. transform   nodeTransforms +             │
│    directiveTransforms                       │
│    · transformIf / transformFor 改写结构     │
│    · transformElement 计算 PatchFlags        │
│    · hoistStatic 提升静态节点                │
│    · transformText 合并连续文本              │
│    · cacheStatic / cacheHandler             │
└──────────────────────────────────────────────┘
      │  带静态标注的 AST（hoists / helpers / codegenNode）
      ▼
┌──────────────────────────────────────────────┐
│ 3. generate   codegen.ts                     │
│    → render 函数源码字符串                   │
│    → 提取 runtime helper 的 import 语句      │
└──────────────────────────────────────────────┘
      │
      ▼
new Function(...) 或 SFC 编译产物（module 代码）
\`\`\`

三个阶段的职责边界很清晰：\`parse\` 只关心「这是什么结构」，\`transform\` 才是所有优化发生的地方，\`generate\` 只负责把 AST 序列化成可执行代码。理解这一点，就能明白为什么所有优化都能在产物里被「看见」——它们是 AST 上的字段，最终变成代码。

用 \`@vue/compiler-sfc\` 可以直接观察产物，这是面试时最有说服力的手段：

\`\`\`javascript
import { compileTemplate } from '@vue/compiler-sfc'

const { code } = compileTemplate({
  id: 'demo',
  filename: 'Demo.vue',
  source: \`
    <div class="box">
      <h1>静态标题</h1>
      <p>{{ msg }}</p>
      <span :class="cls">{{ msg }}</span>
    </div>
  \`
})

console.log(code)
\`\`\`

产物大致如下（省略了部分细节）：

\`\`\`javascript
import { createElementVNode as _createElementVNode, toDisplayString as _toDisplayString, createTextVNode as _createTextVNode, openBlock as _openBlock, createElementBlock as _createElementBlock } from "vue"

const _hoisted_1 = { class: "box" }
const _hoisted_2 = /*#__PURE__*/_createElementVNode("h1", null, "静态标题", -1 /* HOISTED */)

export function render(_ctx, _cache) {
  return (_openBlock(), _createElementBlock("div", _hoisted_1, [
    _hoisted_2,
    _createElementVNode("p", null, _toDisplayString(_ctx.msg), 1 /* TEXT */),
    _createElementVNode("span", { class: _ctx.cls }, _toDisplayString(_ctx.msg), 3 /* TEXT, CLASS */)
  ]))
}
\`\`\`

对照模板逐行读，几乎每一个优化点都能对上号：

- \`_hoisted_1\` 是静态 props 对象，被提到了 render 之外；
- \`_hoisted_2\` 是那个静态 \`<h1>\` 节点，只创建一次，并在注释里标了 \`-1 /* HOISTED */\`；
- \`<p>\` 后面的 \`1 /* TEXT */\` 表示这个节点只有文本会变；
- \`<span>\` 后面的 \`3 /* TEXT, CLASS */\` 就是 \`1 | 2\` 的位运算结果；
- 整个根节点被 \`_openBlock()\` / \`_createElementBlock()\` 包裹，这是 Block Tree 的入口。

**面试表达建议**：不要只背「Vue3 有静态提升和 PatchFlags」，而是说「我用 \`@vue/compiler-sfc\` 编译过一段模板，产物里能看到 \`_hoisted_1\`、\`1 /* TEXT */\` 这些痕迹，它们对应三种不同的优化」。这种回答的可信度远高于名词罗列。

## 三、静态提升与预字符串化

### 3.1 hoistStatic：只创建一次

静态提升由 \`hoistStatic\` transform 完成，它遍历 AST，把「不含任何动态绑定、不属于组件、不在 v-if/v-for 内部」的节点标记为静态，并提升到 render 函数作用域之外，成为一个模块级常量。因为常量在整个模块生命周期里只求值一次，后续每次 render 都复用同一个 vnode 对象。

\`\`\`javascript
// 编译前
// <div><span class="logo">Vue3</span><p>{{ msg }}</p></div>

// 编译后（简化）
const _hoisted_1 = /*#__PURE__*/_createElementVNode(
  "span",
  { class: "logo" },
  "Vue3",
  -1 /* HOISTED */
)

export function render(_ctx, _cache) {
  return (_openBlock(), _createElementBlock("div", null, [
    _hoisted_1,
    _createElementVNode("p", null, _toDisplayString(_ctx.msg), 1 /* TEXT */)
  ]))
}
\`\`\`

这段代码带来两个收益，很多人只答第一个：

1. **少创建**：静态子树的 vnode 不再每次 render 都新建，对象分配与 GC 压力下降。
2. **少比对**：新旧 vnode 是**同一个对象引用**，\`patch\` 开头的 \`if (n1 === n2) return\` 直接短路返回，整棵子树连 \`sameVnode\` 都不用判断。

除了提升整节点，Vue 3.2+ 还会把纯静态的 props 对象单独提取成常量，例如 \`_hoisted_1 = { class: "box" }\`。这样即使节点本身因为存在动态属性无法提升，它的静态属性对象也不必每次重建，diff 时也能确定「除了动态那几个键，其余属性没变」。

### 3.2 提升的边界条件

面试常追问「什么节点不能被提升」，答案要落到具体判定条件上：

- **含动态绑定**：插值、\`:prop\`、\`v-bind\`、动态 key 等一律不提升。
- **组件节点**：组件 vnode 携带实例、slots、props 的响应式关系，复用会有状态污染风险，因此不提升。
- **结构性指令内部**：\`v-if\` / \`v-for\` 的节点可能被销毁重建，其 vnode 必须每次重新生成（\`v-for\` 的 item 更是每次不同）。
- **编译模式开关**：\`hoistStatic\` 属于 \`transform\` 阶段的默认优化，但如果使用 \`runtime-only\` 之外的动态模板、或开启了 \`@vue/compiler-sfc\` 的 \`inline: true\`，产物形态会不同，原理却不变。

### 3.3 预字符串化：createStaticVNode

当一个静态子树足够大时，逐个创建 vnode 仍然有成本。Vue 3.2 引入了**静态字符串化**（stringifyStatic）：把连续、无绑定的静态兄弟节点序列化成一段 HTML 字符串，交给 \`createStaticVNode\` 一次性生成。

\`\`\`text
// 编译前：一个含 20+ 节点的静态列表
<ul>
  <li><span>1</span></li>
  <li><span>2</span></li>
  ...
  <li><span>20</span></li>
</ul>

// 编译后
const _hoisted_1 = /*#__PURE__*/_createStaticVNode(
  "<li><span>1</span></li><li><span>2</span></li>…<li><span>20</span></li>",
  20
)

_createElementVNode("ul", null, [_hoisted_1])
\`\`\`

第二个参数是这段字符串包含的顶层节点数，运行时据此把一段 HTML 拆成多个 vnode 占位，保证节点层级与 \`ref\`、样式作用域等信息不丢。关键收益是把「N 次 \`createElementVNode\` 调用」压缩成「1 次 \`innerHTML\` 解析」，在首次挂载时效果明显。

代价与限制同样明确：**它只在能安全使用 \`innerHTML\` 的构建里启用**（浏览器 DOM 渲染器），并且要求内容是纯静态的（含绑定的节点会被切分成静态段与动态段分别生成）。服务端渲染、自定义渲染器、\`runtime-core\` 场景下不会走这条路径。所以这是一个「有条件才生效的加速带」，而不是通用优化。

顺带复习一个常见追问：预字符串化后为什么样式还能生效？因为 SFC 的 \`scopeId\` 在编译期已经写进字符串的 class 里，与运行时无关；而 \`ref\` 等实例级别的引用需要在字符串化时被排除，编译器会根据 \`ref\` / \`v-bind\` 等标记决定是否放弃字符串化。

## 四、PatchFlags：用位运算给 diff 划重点

### 4.1 标志位设计

静态提升解决的是「不动的节点」，PatchFlags 解决的是「动的节点里，只有哪一部分在动」。编译器在 \`transformElement\` 阶段分析每个节点的绑定，得出一个整数标记，挂在 vnode 的 \`patchFlag\` 字段上。之所以用整数而不是字符串数组，是因为位运算一次就能判断多个条件，且标记本身可以被合并。

| 标志 | 值 | 含义 | 典型来源 |
| --- | --- | --- | --- |
| \`TEXT\` | 1 | 只有文本子节点会变 | \`{{ msg }}\` |
| \`CLASS\` | 2 | 只有 class 会变 | \`:class="cls"\` |
| \`STYLE\` | 4 | 只有 style 会变 | \`:style="s"\` |
| \`PROPS\` | 8 | 只有部分 prop 会变 | \`:id="id"\` |
| \`FULL_PROPS\` | 16 | prop 集合不确定，需全量 diff | \`v-bind="obj"\`、动态 key |
| \`NEED_HYDRATION\` | 32 | 客户端需补水该节点（3.4 前叫 \`NEED_PATCH\`） | SSR 产物 |
| \`STABLE_FRAGMENT\` | 64 | 子节点顺序稳定 | 普通 \`v-for\` / 多根 |
| \`KEYED_FRAGMENT\` | 128 | 带 key 的列表片段 | \`v-for\` + \`:key\` |
| \`UNKEYED_FRAGMENT\` | 256 | 无 key 列表片段 | \`v-for\` 无 key |
| \`NEED_PATCH\` | 512 | 只需打补丁，无需 diff props（ref、自定义指令） | \`ref="x"\`、\`v-focus\` |
| \`DYNAMIC_SLOTS\` | 1024 | 动态插槽 | \`<slot :name="n">\` |

多个标记用按位或合并。上面的 \`<span :class="cls">{{ msg }}</span>\` 同时有文本与 class 两个动态点，产物里就是 \`1 | 2 = 3\`，注释写成 \`3 /* TEXT, CLASS */\`。

### 4.2 patchElement 里的位运算

\`patchElement\` 是整个优化落地的位置，它的逻辑可以浓缩成一段伪代码：

\`\`\`javascript
const patchElement = (n1, n2) => {
  const el = (n2.el = n1.el)
  const { patchFlag, dynamicChildren, dynamicProps } = n2
  const oldProps = n1.props || {}
  const newProps = n2.props || {}

  if (patchFlag > 0) {
    if (patchFlag & PatchFlags.FULL_PROPS) {
      patchProps(el, oldProps, newProps)          // 兜底：props 集合不可知
    } else {
      if (patchFlag & PatchFlags.CLASS) {
        if (oldProps.class !== newProps.class) hostPatchProp(el, 'class', null, newProps.class)
      }
      if (patchFlag & PatchFlags.STYLE) {
        hostPatchProp(el, 'style', oldProps.style, newProps.style)
      }
      if (patchFlag & PatchFlags.PROPS) {
        for (const key of dynamicProps) {         // 只看编译期记录的那几个键
          if (oldProps[key] !== newProps[key]) hostPatchProp(el, key, oldProps[key], newProps[key])
        }
      }
    }
    if (patchFlag & PatchFlags.TEXT) {
      if (n1.children !== n2.children) hostSetElementText(el, n2.children)
    }
  } else if (!optimized && dynamicChildren == null) {
    patchProps(el, oldProps, newProps)            // 手写 render / JSX 走这里
  }

  if (dynamicChildren) patchBlockChildren(n1, n2) // Block 内部走数组遍历
  else if (!optimized) patchChildren(n1, n2)      // 非优化路径走完整 diff
}
\`\`\`

这里有三个值得在面试里点出来的细节：

1. **\`patchFlag > 0\` 是快慢路径的分水岭**。动态节点才带正数标记，静态节点是 \`-1 /* HOISTED */\` 或 \`-2 /* BAIL */\`，手写 render 生成的是 \`0\`（未定义）。标记为 0 且没有被 Block 收集的节点，只能退回全量 \`patchProps\` 与 \`patchChildren\`。
2. **\`FULL_PROPS\` 是理性妥协**。\`v-bind="obj"\` 的键集合要到运行时才知道，编译器无法预知具体键名，于是标记为「全量比对 props」，但仍能省掉 children 的递归。
3. **\`dynamicProps\` 是字符串数组的旁路**。\`PROPS\` 只说明「有 prop 动态」，具体是哪些键，编译器另外生成 \`dynamicProps: ["id", "title"]\`，运行时直接遍历这个短数组，避开了 \`Object.keys(newProps)\` 的分配与遍历。

### 4.3 编译前后差异示例

\`\`\`javascript
// 模板
// <div class="card" :class="active" :style="style" :id="id" :data-x="x">
//   <h2>{{ title }}</h2>
//   <p>固定说明文字，永不变</p>
// </div>

// 编译前：运行时只能「全量比」
// 逐层递归 → 比较 4 个 props → 比较 children → 递归 h2 → 递归 p → 发现 p 没变

// 编译后：运行时按标记「只比该比的」
const _hoisted_1 = { class: "card" }
const _hoisted_2 = /*#__PURE__*/_createElementVNode("p", null, "固定说明文字，永不变", -1 /* HOISTED */)

_createElementBlock("div", _hoisted_1, [
  _createElementVNode("h2", null, _toDisplayString(_ctx.title), 1 /* TEXT */),
  _hoisted_2
], 10 /* CLASS, STYLE, PROPS */, ["id", "data-x"])
\`\`\`

对比可见：\`p\` 节点因提升而完全不参与 diff；\`h2\` 只做一次文本比较；外层 \`div\` 用 \`10 = 2 | 4 | 8\` 精确表达「class、style、props 都要看」，并通过 \`dynamicProps\` 只比较 \`id\` 与 \`data-x\` 两个键。\`class\` 与 \`style\` 单独成标志，是因为它们合并语义特殊，需要走 \`patchClass\` / \`patchStyle\` 的专用逻辑而非普通 attribute 赋值。

## 五、Block Tree：把递归比树变成遍历数组

### 5.1 收集过程

PatchFlags 只回答了「这个节点要 patch 哪部分」，还需要解决「怎么快速找到所有需要 patch 的节点」。如果仍从根节点递归查找，即使每个节点都能秒判「不用改」，遍历本身的开销依然与整棵树规模成正比。Block Tree 就是为此设计的索引结构。

核心机制只有两个运行时函数：

- \`openBlock()\`：开辟一个新的收集容器，把 \`currentBlock\` 指向一个空数组，并压栈保存外层。
- \`createElementBlock()\`：创建 vnode 后，把该 vnode 作为当前 block 的根，\`setupBlock\` 将数组挂到它的 \`dynamicChildren\` 上，再恢复外层的 \`currentBlock\`。

在 \`createVNode\` 过程中，只要当前存在收集容器，且 vnode 满足「带 PatchFlags」或「是组件 / Suspense」，就会被 push 进当前数组。于是 render 一次执行完，根 vnode 上就得到了一份**扁平的动态节点清单**。

\`\`\`text
render() 执行期间（currentBlock 收集栈）

  openBlock()                      currentBlock = []          ← 新建容器
      │
  createElementBlock("div")        压栈，成为 block 根
      │
      ├── _hoisted_1  静态 HOISTED ──► 跳过，不收集
      ├── span  patchFlag=1  ────────► push  ✓
      ├── v-if 分支 block  ──────────► push  ✓（block 本身算动态子节点）
      │       └── 分支内部各自 openBlock，收集互不干扰
      ├── p     patchFlag=8  ────────► push  ✓
      └── ul    预字符串化  ─────────► 跳过，不收集
      │
  setupBlock(vnode)   dynamicChildren = [span, vIfBlock, p]
      │
  恢复外层 currentBlock

对比 diff 方式
  Vue2 : patch(div) ─┬─ span   比
                     ├─ section 比 + 递归整棵
                     ├─ ul      比 + 递归整棵（静态也走）
                     └─ p       比
  Vue3 : patchBlockChildren(prev.dynamicChildren, next.dynamicChildren)
         for (i = 0; i < len; i++) patch(prev[i], next[i])
         ↑ 只遍历 3 个元素，且按下标对应，无需 key 匹配
\`\`\`

### 5.2 为什么可以按下标 diff

普通 \`patchChildren\` 面对未知数量的子节点，必须借助 key 与双端指针完成移动、复用、删除的推断。而 \`dynamicChildren\` 的生成过程与模板结构一一对应：模板不编译变化，收集顺序就不变，同一位置的元素必然是同一种动态节点。顺序稳定 + 语义稳定，使得 \`patchBlockChildren\` 可以直接按下标调用 \`patch\`，跳过整个 key 匹配流程。

这也解释了为什么 Block 的收集对象里包含**组件 vnode**：组件是更新的天然边界，父组件 diff 到组件节点时，只需判断是否需要更新该组件（\`shouldUpdateComponent\`），具体的子树比对交给组件自身的渲染流程。于是「组件级更新 + 节点级标注」两层粒度叠加，父组件不会深入子组件的模板里。

### 5.3 v-if / v-for 为什么会「打断」block

结构化指令会改变节点数量与顺序，编译器必须为它们单独开 block，否则父 block 的 \`dynamicChildren\` 下标对应关系就会被破坏：

- **v-if**：两个分支分别生成 \`(_openBlock(), _createElementBlock(...))\`，父 block 只收集到「当前选中的那个分支 block」。分支切换时，新旧 block 的 tag / key 不同，\`sameVnode\` 失败，整棵分支子树重建——这本来就是正确语义，但也意味着 v-if 内部的动态节点不再被父级扁平数组直接管理。
- **v-for**：列表长度与顺序由运行时决定，编译器生成 Fragment block 并调用 \`openBlock(true)\` 关闭收集，把列表整体交给 \`renderList\` 与 keyed diff。若开启收集，增删一项就会让后续所有下标错位。
- **多根 / \`<template v-if>\`**：编译器用 Fragment 包裹，并以 \`STABLE_FRAGMENT\` / \`KEYED_FRAGMENT\` / \`UNKEYED_FRAGMENT\` 标记，从而在「结构可变」的前提下重新获得一个可收集的动态数组，这就是「用普通 Fragment 恢复收集」的含义。

由此可以推出 Block Tree 的局限：**动态节点越多，扁平数组越长，优势越小**；如果整个模板都是插值与绑定，Block 只是把递归换成了数组，收益趋近于零。它优化的是「静态占多数」的真实页面，而不是把 diff 变成 O(1)。

## 六、cacheHandler：内联事件的缓存

模板里的事件绑定，编译器会生成一个箭头函数作为 props 传入：

\`\`\`javascript
// 编译前：<button @click="increment">add</button>

// 未开事件缓存
_createElementVNode('button', { onClick: () => _ctx.increment() }, 'add')

// 开启 cacheHandlers 后（SFC 模板编译的默认路径）
_createElementVNode('button', {
  onClick: _cache[0] || (_cache[0] = (...args) => (_ctx.increment && _ctx.increment(...args)))
}, 'add', 8 /* PROPS */, ['onClick'])
\`\`\`

\`_cache\` 是 render 函数调用时注入的**实例级数组**（\`instance.renderCache\`），随组件实例存活，跨多次渲染复用。第一次执行把箭头函数存进 \`_cache[0]\`，之后每次 render 取到的都是同一个函数引用。

为什么这件事重要？因为 \`shouldUpdateComponent\` 判断子组件是否需要更新时，核心是比较新旧 props：值不相等（\`!==\`）就更新。函数每次 render 都是新对象，即使逻辑完全一样，浅比较也必然为 \`false\`，导致子组件被标记为需要更新，进而重跑子组件 render。事件缓存把引用稳定下来，等价于手工做了一次 \`useCallback\`，而且是编译器自动完成的。

两个常见追问要能接住：

- **为什么缓存的是 \`(...args) => (_ctx.increment && _ctx.increment(...args))\`，而不是直接缓存 \`_ctx.increment\`？** 因为 render 作用域里的 \`_ctx\` 是响应式代理，方法可能来自 \`setup\`、\`methods\` 或 \`props\`，编译期不确定。延迟到调用时再取，既保证 \`this\` / 上下文正确，也避免缓存到过期引用。
- **为什么不用模块级常量？** 内联事件闭包依赖具体组件实例，提升到模块作用域会导致多实例之间共享同一份上下文，语义错误。\`_cache\` 的生命周期与实例绑定，正是这个约束的产物。

同一机制还服务于 \`v-once\`：\`_cache[1] || (_cache[1] = _createElementVNode(...))\`，只创建一次 vnode。区别在于 \`v-once\` 缓存的是节点，事件缓存缓存的是函数。代价是每个实例多一份缓存数组、缓存内容不会被 GC 提前回收，属于用少量内存换更新路径稳定的典型取舍。

---

## 面试可讲点

### 1. Vue3 在编译期做了哪些优化？

- **问题**：Vue2 每次更新都要重建整棵 vnode 树并全量递归 diff，静态内容也参与比对。
- **方案**：编译器在 \`transform\` 阶段完成静态分析——\`hoistStatic\` 把静态节点提到 render 外、\`stringifyStatic\` 把大段静态内容变成 \`createStaticVNode\`、\`transformElement\` 给动态节点打 PatchFlags、Block 收集动态子节点、\`cacheHandlers\` 缓存内联事件。
- **取舍**：优化全部前置到编译期，运行时负担最轻，但只对模板生效；手写 render 或 JSX 时这些标记不会生成，会退回到接近 Vue2 的运行时行为。

### 2. 静态提升解决什么问题，同一个 vnode 反复复用为什么不会出错？

- **问题**：静态子树每次 render 都重新创建 vnode，既产生对象分配，又要在 diff 中逐层证实「没有变化」。
- **方案**：把静态 vnode 提升为模块级常量，只创建一次；新旧 vnode 是同一引用，\`patch\` 开头的 \`if (n1 === n2) return\` 直接短路，连 \`sameVnode\` 都不执行。
- **取舍**：牺牲一点常驻内存换取稳定的更新成本；提升会保留整棵静态子树的引用，超大静态页面需要评估内存，且含绑定或组件的节点不满足提升条件。

### 3. PatchFlags 是怎么加速 diff 的？

- **问题**：即使知道某个节点是动态的，运行时仍不知道它「哪儿动了」，只能全量比较 props 与 children。
- **方案**：编译期把动态点编码成位标记（TEXT=1、CLASS=2、STYLE=4、PROPS=8…），多个标记按位或合并；\`patchElement\` 用 \`flag & PatchFlags.PROPS\` 之类的判断只处理对应部分，PROPS 再配合 \`dynamicProps\` 只遍历已知键名。
- **取舍**：遇到 \`v-bind="obj"\` 这类键集合不可知的写法只能降级为 \`FULL_PROPS\`；手写 render 无标记，\`patchFlag\` 为 0，直接走全量分支。

### 4. Block Tree 为什么需要 v-if / v-for 特殊处理？

- **问题**：动态节点需要被扁平收集成数组才能避免递归，但结构化指令会改变节点数量与顺序，破坏下标对应关系。
- **方案**：\`v-if\` 的每个分支单独开 block，父级只收集分支 block 本身；\`v-for\` 用 \`openBlock(true)\` 关闭收集，交给 Fragment 与 keyed diff；多根模板用 Fragment block 重新恢复「可收集的数组」。
- **取舍**：换来按下标 diff 的稳定顺序，代价是分支切换时整棵子树重建、列表内部无法享受父级扁平化；模板动态节点占比极高时，Block 的收益会明显衰减。

### 5. 事件缓存为什么能减少子组件更新？

- **问题**：内联事件每次 render 都生成新箭头函数，props 浅比较必然不相等，子组件被误判为需要更新。
- **方案**：编译器把箭头函数写入实例级 \`_cache\` 数组，后续 render 复用同一引用；函数内部延迟访问 \`_ctx\`，保证实例上下文正确。
- **取舍**：用少量常驻内存换取引用稳定，相当于编译器自动加了 \`useCallback\`；但缓存与实例绑定，无法提升为模块常量，多实例场景仍各存一份。

### 6. 为什么说 Vue 的更新粒度比 React 更细？

- **问题**：两者都用虚拟 DOM，为什么「父组件更新导致子组件重渲染」在 Vue 里并不必然发生？
- **方案**：Vue 的更新粒度是「组件级 + 编译期标注的节点级」——响应式依赖决定哪个组件重渲染，PatchFlags 与 Block Tree 决定该组件内部只 patch 哪几个节点；React 的默认粒度是「组件级重渲染」，父组件执行即重建子元素，只能靠 \`memo\` 与引用稳定手动剪枝。
- **取舍**：这是模板可静态分析带来的结构性优势，定位更精准、开发者心智负担更小；但前提是使用模板，且优化效果依赖编译器的静态判定。JSX 的表达力更强，代价是把优化责任交还给开发者（以及未来的 React Compiler）。
`;export{n as default};
