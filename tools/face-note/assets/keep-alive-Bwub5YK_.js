const n=`---
title: "keep-alive 与动态组件：缓存原理、激活钩子与应用场景"
category: "Vue"
tags: ["vue3", "keep-alive", "component", "lru", "cache"]
difficulty: "中等"
---

# keep-alive 与动态组件：缓存原理、激活钩子与应用场景

> **本文目标**：讲清 \`<KeepAlive>\` 这个"看不见的组件"到底缓存了什么、缓存 key 怎么生成、\`max\` 触发的 LRU 如何淘汰、\`include/exclude\` 匹配的是谁，以及 \`activated/deactivated\` 与 \`mounted/unmounted\` 的触发时序；最后落到路由按需缓存的工程写法与常见坑。  
> **面试定位**：Vue 组件层高频考点。P5 要能说出"用 keep-alive 包住组件就不会销毁重建"，P6 要能讲清缓存 Map、key 生成与 include 匹配规则，P7 要能把它讲成一次"以空间换状态"的取舍，并说清缓存泄漏、状态不刷新这些线上问题的成因与解法。

---

## 目录

1. [场景驱动：从动态组件到"缓存"的诉求](#一场景驱动从动态组件到缓存的诉求)
2. [基本原理：一个"没有壳"的抽象组件](#二基本原理一个没有壳的抽象组件)
3. [缓存 key 的生成规则](#三缓存-key-的生成规则)
4. [LRU 淘汰：max 上限与最久未访问](#四lru-淘汰max-上限与最久未访问)
5. [include / exclude 的匹配规则](#五include--exclude-的匹配规则)
6. [生命周期差异：mounted、activated 与 unmounted](#六生命周期差异mountedactivated-与-unmounted)
7. [与路由联动：meta.keepAlive 的工程写法](#七与路由联动metakeepalive-的工程写法)
8. [面试可讲点](#面试可讲点)

---

## 一、场景驱动：从动态组件到"缓存"的诉求

### 1.1 动态组件：\`<component :is>\` 是"销毁再重建"

先看一个最常见的 tab 切换。左侧是三个页签，右侧用动态组件渲染对应的面板：

\`\`\`vue
<script setup lang="ts">
import { ref, type Component } from 'vue'
import ProfileForm from './ProfileForm.vue'
import SecurityForm from './SecurityForm.vue'
import NoticeForm from './NoticeForm.vue'

type TabKey = 'profile' | 'security' | 'notice'

const tabs: Array<{ key: TabKey; label: string }> = [
  { key: 'profile', label: '基本资料' },
  { key: 'security', label: '安全设置' },
  { key: 'notice', label: '消息通知' }
]

const current = ref<TabKey>('profile')
const panels: Record<TabKey, Component> = {
  profile: ProfileForm,
  security: SecurityForm,
  notice: NoticeForm
}
<\/script>

<template>
  <div class="tabs">
    <button
      v-for="tab in tabs"
      :key="tab.key"
      :class="{ active: current === tab.key }"
      @click="current = tab.key"
    >
      {{ tab.label }}
    </button>
  </div>

  <component :is="panels[current]" />
</template>
\`\`\`

这段代码能跑，但有一个反直觉的结果：**每切一次 tab，被切走的组件就被卸载了**。\`<component :is>\` 只是把"用哪个组件"变成一个动态值，它并不改变 Vue 的挂载语义——当前的 vnode 类型变了，patch 就会走 \`unmount\` 旧子树、\`mount\` 新子树这一条路径。于是：

- 组件内部 \`ref\` 里的输入值全部丢失，切回来是空表单；
- 已经展开的折叠面板、已加载的分页数据全部重置；
- 第三方实例（富文本编辑器、Canvas、图表）被销毁，切回来要重新初始化，闪烁一次；
- \`setup\` 重新执行，\`onMounted\` 里的接口请求再打一次，接口压力翻倍。

很多人第一反应是"把状态提到父组件或 Pinia"。这当然可行，但它是**用数据缓存换组件缓存**：所有临时状态都要外置，富文本实例、滚动位置、DOM 内的选中态根本提不出去，成本反而更高。这时需要的是另一条路——缓存组件实例本身。

### 1.2 列表 → 详情 → 返回：状态与滚动位置

第二个场景更贴近真实业务：商品列表页有搜索关键词、筛选条件、页码，点击某一项进入详情，返回后用户期望"还在原来的位置"。

如果不做处理，返回列表时组件重新创建：筛选条件清空、回到第一页、滚动条回到顶部。产品会提"返回要保留现场"，前端常见的三种解法：

| 方案 | 做法 | 代价 |
|------|------|------|
| 状态外置 | 筛选条件、页码存 Pinia / URL query | 状态越多越繁琐，DOM 状态（滚动、展开）无法覆盖 |
| 路由缓存 | 用 \`<KeepAlive>\` 缓存列表页组件 | 组件实例与 DOM 常驻内存，需要淘汰策略 |
| 手动快照 | 离开时记录状态，进入时恢复 | 每个页面都要写一遍，容易漏字段 |

\`<KeepAlive>\` 属于第二种，它缓存的是**组件实例 + 真实 DOM**，所以连滚动容器内部的 DOM 状态都能原样保留（注意：\`window\` 的滚动位置不属于组件，仍要单独处理，后文会讲）。

### 1.3 路由页缓存：后台系统的多标签页

后台管理系统里，用户会打开十几个菜单标签来回切换。产品要求"切回来不重新加载、不丢查询条件"，同时"关掉标签要释放内存"。

这正好对应 \`<KeepAlive>\` 的两个能力：\`include\` 控制"哪些页面进入缓存"，\`max\` 控制"最多缓存多少个"。缓存的生命周期与标签页的生命周期并不天然一致，所以工程上还需要一层"标签关闭 → 从 include 移除该页面"的联动逻辑，这是第七章的重点。

一句话总结这三个场景的共性：**用户希望"离开再回来"等价于"隐藏再显示"，而 Vue 默认的语义是"卸载再挂载"。\`<KeepAlive>\` 就是把后者改造成前者的官方开关。**

---

## 二、基本原理：一个"没有壳"的抽象组件

### 2.1 抽象组件：不产生自己的 DOM

\`<KeepAlive>\` 是 Vue 内置的**抽象组件（abstract component）**。抽象意味着两件事：

1. 它自己不会创建一个包裹用的真实 DOM 节点。你在 \`<KeepAlive>\` 外面加 \`class\`、\`style\` 没有意义，因为它渲染出来的就是子节点本身；
2. 它不参与父组件的"正常渲染流程"，只在 patch 阶段对子树做一次**拦截**。

它接收一个默认插槽，并且要求插槽里**只有一个**组件 vnode（写多个也没有意义，只有第一个会被处理）。所以它在模板里看起来像"透明的包装纸"，实际上是整条挂载链路上的一个"劫持点"。

### 2.2 缓存的是什么：\`Map<key, vnode>\`

KeepAlive 内部维护的核心数据结构非常朴素：一个 \`Map\`，键是缓存 key，值是**组件的 vnode**。

\`\`\`ts
// 概念示意，取自 Vue 3 源码结构
type CacheKey = string | number | symbol | object

const cache = new Map<CacheKey, VNode>()
const keys = new Set<CacheKey>()
\`\`\`

\`cache\` 负责"key → vnode"的映射，\`keys\` 记录插入顺序，\`max\` 淘汰时靠它找到最久未访问的条目。

为什么存 vnode 而不是存"组件实例"？因为 vnode 上挂着两样关键的东西：

- \`vnode.component\`：组件实例（包含 \`subTree\`、响应式数据、生命周期数组等）；
- \`vnode.el\`：组件的根 DOM 元素。

把 vnode 存下来，等于把"实例 + DOM + 状态"整包留住了。下次渲染同一个 key 时，KeepAlive 把缓存里的 \`vnode.component\` 和 \`vnode.el\` 赋给新的 vnode，patch 阶段就会发现"这个 vnode 已经有实例了"，于是跳过创建实例、跳过 \`setup\`、跳过 \`mount\`，只做一次 DOM 搬运。

### 2.3 简化版实现

下面用几十行代码还原核心思路（真实源码还要处理 Suspense、Teleport、async 组件、当前渲染标记等）：

\`\`\`ts
// 简化版 KeepAlive：只保留"命中缓存 / 未命中"两条分支
// include / exclude 过滤、max 淘汰、Suspense 等逻辑从略
import { type Slots, type VNode, type Component } from 'vue'

type CacheKey = string | number | symbol | object

const cache = new Map<CacheKey, VNode>()

export default {
  name: 'KeepAlive',
  __isKeepAlive: true,
  props: {
    include: [String, RegExp, Array],
    exclude: [String, RegExp, Array],
    max: [String, Number]
  },
  setup(_props: unknown, { slots }: { slots: Slots }) {
    return () => {
      const vnode = slots.default?.()[0] as VNode | undefined
      if (!vnode) return null

      const key = vnode.key ?? (vnode.type as Component)

      // 命中缓存：复用实例与 DOM，patch 时只做 activate
      const cached = cache.get(key)
      if (cached) {
        vnode.el = cached.el
        vnode.component = cached.component
        return vnode
      }

      // 未命中：标记"这个子树需要被缓存"，patch 后由 KeepAlive 登记
      cache.set(key, vnode)
      return vnode
    }
  }
}
\`\`\`

真实源码里，登记动作不是直接在 \`render\` 里做的，而是通过内部变量 \`pendingCacheKey\` 配合 \`onMounted / onUpdated\` 完成：渲染时先记下本次的 key，等子树 patch 完毕、实例真正创建出来之后，再把 vnode 写进 \`cache\`。这样能保证缓存里存的 vnode 一定已经带有 \`component\` 和 \`el\`。

### 2.4 命中缓存时，"不卸载"具体怎么实现

这里有个容易讲错的细节：**命中缓存时 KeepAlive 自身会重新执行 render，但被缓存的子组件不会重新 render，更不会重新挂载**。Vue 在 \`unmount\` 和 \`patch\` 里为 KeepAlive 的子树准备了两个特殊分支：

- \`deactivate(vnode)\`：组件被切走时，不是销毁，而是把它的根 DOM **移动到屏幕外的隐藏容器**（源码里叫 \`storageContainer\`），然后触发 \`onDeactivated\`。组件的响应式数据、事件监听、子组件树全部原样保留；
- \`activate(vnode, container, anchor)\`：组件切回来时，把 DOM 从隐藏容器**移回原位**，把 \`instance.isDeactivated\` 置为 \`false\`，然后触发 \`onActivated\`。

所以"缓存"的准确表述是：**DOM 被寄存、实例被保留、渲染被跳过、钩子被替换**。用表格对比一次切回前后的开销：

| 环节 | 无 KeepAlive | 命中 KeepAlive 缓存 |
|------|--------------|---------------------|
| 创建组件实例 | 重新创建 | 复用缓存 vnode 上的实例 |
| 执行 \`setup\` | 会执行 | 不执行 |
| 首次 \`render\` | 会执行 | 不执行（仅父级 KeepAlive 自身 render） |
| 创建真实 DOM | 会创建 | 复用隐藏容器里的 DOM |
| \`onMounted\` | 会触发 | 不触发 |
| \`onActivated\` | 不存在 | 触发 |
| 内部 \`ref\` / 表单值 | 丢失 | 保留 |

这也解释了一个常见困惑："为什么我用了 keep-alive，组件里的 \`onMounted\` 还是只执行一次？"——因为它压根没有被重新挂载，你要监听的是 \`onActivated\`。

---

## 三、缓存 key 的生成规则

### 3.1 只有一行判断

KeepAlive 决定"用哪个槽位"的逻辑，压缩后只有一行：

\`\`\`ts
const key: CacheKey = vnode.key == null ? vnode.type : vnode.key
\`\`\`

含义很直接：**模板上写了 \`:key\` 就用你的 key，没写就把组件定义对象本身当 key**。

这带来一个很重要的推论：同一个组件类型，如果没有显式 key，在 KeepAlive 里永远只有一个缓存槽。因为组件定义对象在模块作用域里是同一个引用，\`Map\` 的 key 比较又是"同一引用"（SameValueZero）。

### 3.2 同类型多实例：没有 key 就会互相覆盖

最容易踩的写法是用 \`v-for\` 渲染多个同类型组件：

\`\`\`vue
<!-- 错误示例：三个 DetailPanel 共用一个缓存槽 -->
<KeepAlive>
  <DetailPanel v-for="tab in openedTabs" :key="tab.id" :id="tab.id" />
</KeepAlive>
\`\`\`

注意这里的 \`:key="tab.id"\` 是给 \`v-for\` 做 diff 用的，它确实会体现在 vnode.key 上，看似没问题；但 KeepAlive 的插槽只处理**第一个子节点**，多子节点本身就不是它支持的用法。正确做法是外层只放一个动态组件，把 key 显式交给它：

\`\`\`vue
<!-- 正确示例：一个动态组件 + 显式 key，每个 id 一个缓存槽 -->
<KeepAlive>
  <component :is="DetailPanel" :key="activeId" :id="activeId" />
</KeepAlive>
\`\`\`

另一种更隐蔽的坑是"一个实例换 props"：

\`\`\`vue
<KeepAlive>
  <component :is="DetailPanel" :id="route.params.id" />
</KeepAlive>
\`\`\`

key 退化成组件 type，切换 \`id\` 时命中同一个缓存槽：实例被复用、props 被更新，但组件内部的 \`ref\`、已加载的评论列表、滚动位置**不会重置**，用户看到的是"新 id 的标题配旧 id 的内容"。这时必须把 id 拼进 key，或者改用 \`watch(() => props.id)\` 手动重置内部状态。

### 3.3 几个容易忽略的细节

- key 的类型是 \`string | number | symbol | object\`，\`Map\` 对 \`1\` 和 \`'1'\` 认为是两个不同的槽，数字 id 与字符串 id 混用会产生双份缓存；
- 路由场景很多人写 \`:key="route.fullPath"\`，好处是 query 变化也能区分，坏处是"筛选一次就多一个缓存槽"，很容易把 \`max\` 挤爆，把真正需要的页面淘汰掉；
- 修改 key 等价于"换一个缓存槽"，可以让组件重新创建，但**旧槽不会自动清除**。用"改 key 强制刷新"的写法时，一定要配合 \`max\` 或主动清理，否则就是慢性内存泄漏。

---

## 四、LRU 淘汰：max 上限与最久未访问

### 4.1 为什么必须有 max

被缓存的组件并不会"消失"，它的 DOM 被移到隐藏容器里、实例被 \`Map\` 持有、响应式数据与事件监听全部存活。缓存 3 个页面没什么感觉，缓存 30 个后台页就是 30 份完整 DOM 树 + 30 份组件状态，内存曲线会一路上扬。

\`max\` 就是官方给的兜底：**缓存槽数量上限**。超过上限时按 LRU（Least Recently Used，最近最少使用）淘汰。注意它限制的是"个数"，不是"内存字节数"，一个大表格页和一个小卡片页算一个槽。

### 4.2 用 Map 的插入顺序实现 LRU

\`Map\` 有一个非常适合做 LRU 的特性：**迭代顺序等于插入顺序**。于是只要在"命中"时先把 key 删掉再重新插入，这个 key 就会跑到末尾；队首自然就是"最久没有被访问"的那个。

\`\`\`ts
class LRUCache<K, V> {
  private readonly cache = new Map<K, V>()

  constructor(
    private readonly max: number,
    private readonly onEvict?: (key: K, value: V) => void
  ) {}

  get(key: K): V | undefined {
    const value = this.cache.get(key)
    if (value === undefined) return undefined

    // 命中即刷新热度：删除后重插，落到 Map 末尾
    this.cache.delete(key)
    this.cache.set(key, value)
    return value
  }

  set(key: K, value: V): void {
    this.cache.delete(key)
    this.cache.set(key, value)

    if (this.cache.size <= this.max) return

    // 队首即最久未访问
    const oldest = this.cache.keys().next().value as K
    const evicted = this.cache.get(oldest) as V
    this.cache.delete(oldest)
    this.onEvict?.(oldest, evicted)
  }

  delete(key: K): void {
    this.cache.delete(key)
  }

  get size(): number {
    return this.cache.size
  }
}
\`\`\`

三次操作都是 O(1)（\`Map\` 的删除与插入是常数级），这就是"用哈希表 + 插入序"实现 LRU 的经典写法，不需要额外的双向链表。

### 4.3 被淘汰时，组件经历了什么

KeepAlive 的 \`pruneCacheEntry\` 做三件事：

1. 从 \`cache\` 与 \`keys\` 中移除该 key；
2. \`resetShapeFlag(vnode)\`：把 vnode 上"应当被缓存"的标记清掉；
3. 如果这个缓存组件**不是当前正在渲染的那一个**，直接 \`unmount(cachedVNode)\`，走 \`onBeforeUnmount → onUnmounted\`；如果它正好在屏上，则只清标记，等下次切走时不再激活、直接卸载。

也就是说，"被淘汰"的组件不会立刻从屏幕上消失，只是失去了"下次还能复活"的资格。对于已经离场的缓存组件，它的 \`onDeactivated\` 早已触发过，淘汰时不会再补一次。

---

## 五、include / exclude 的匹配规则

### 5.1 匹配的是组件的 name

这是最常被答错的一点：\`include\` / \`exclude\` 匹配的是**组件选项里的 \`name\`**，不是路由的 \`name\`，不是文件名，更不是文件路径。

源码里的匹配函数非常短：

\`\`\`ts
// Vue 3 源码 matches 的简化版
function matches(
  pattern: string | RegExp | Array<string | RegExp>,
  name: string
): boolean {
  if (Array.isArray(pattern)) {
    return pattern.some((item) => matches(item, name))
  }
  if (pattern instanceof RegExp) {
    return pattern.test(name)
  }
  // 字符串支持逗号分隔，如 "UserList,OrderList"
  return pattern.split(',').includes(name)
}
\`\`\`

由此可以推出三种写法的行为：

| 写法 | 示例 | 说明 |
|------|------|------|
| 字符串 | \`include="UserList"\` | 精确匹配，支持逗号分隔多个 |
| 正则 | \`:include="/^User/"\` | 对组件 name 做 \`test\`，适合批量前缀 |
| 数组 | \`:include="['UserList', /^Order/]"\` | 混合匹配，任意一项命中即可 |

判断"要不要缓存"的逻辑是：

\`\`\`ts
// 未命中 include，或命中了 exclude，都不缓存
const shouldCache =
  (!include || (name && matches(include, name))) &&
  !(exclude && name && matches(exclude, name))
\`\`\`

两个边界值得记住：**\`include\` 存在但组件没有 name 时，组件不会被缓存**；\`exclude\` 的优先级高于 \`include\`。

### 5.2 \`<script setup>\` 的 name 从哪里来

Vue 3.2.34+ 为 \`<script setup>\` 增加了 name 推导：编译器会用**文件名**生成 \`__name\`，\`UserList.vue\` 的组件 name 就是 \`UserList\`。所以下面的写法在多数情况下能工作：

\`\`\`vue
<!-- UserList.vue -->
<script setup lang="ts">
// 文件名 UserList.vue → 组件 name 为 "UserList"
<\/script>

<template>
  <div class="user-list">...</div>
</template>
\`\`\`

但工程上有两类翻车现场：

1. 文件叫 \`index.vue\`，推导出的 name 是 \`index\`。多个路由页面都叫 \`index\`，\`include\` 里写路由名永远对不上；
2. 构建工具或压缩插件改写了文件名，或者用 \`defineComponent\` 手写 name 与文件不一致，缓存规则会随构建结果漂移。

稳妥做法是显式声明（Vue 3.3+ 支持 \`defineOptions\`）：

\`\`\`vue
<script setup lang="ts">
defineOptions({ name: 'UserList' })
<\/script>
\`\`\`

更稳的工程约定是：**路由记录的 \`name\`、组件的 \`name\`、\`include\` 白名单里的字符串三者保持一致**，并在 code review 里当作规范检查。

### 5.3 动态修改 include：缓存会被实时修剪

\`include\` / \`exclude\` 是响应式的。KeepAlive 内部 \`watch\` 了这两个 prop，值变化时会对已有缓存执行 \`pruneCache\`：不再匹配的条目被移出缓存并卸载。

这正是"关闭标签页就释放内存"的实现基础——不需要访问 KeepAlive 的内部 \`Map\`，只需要把要关闭的路由名从 \`include\` 数组里删掉：

\`\`\`ts
const cachedViews = ref<string[]>(['UserList', 'OrderList'])

function closeTab(name: string): void {
  cachedViews.value = cachedViews.value.filter((item) => item !== name)
  // watch 触发 pruneCache → 对应组件 unmount → 内存释放
}
\`\`\`

顺带一个正则的坑：如果 \`include\` 用的是带 \`g\` 标志的正则（如 \`/User/g\`），\`RegExp.prototype.test\` 会受 \`lastIndex\` 影响，连续匹配时结果在 true/false 之间跳变，表现为"缓存时灵时不灵"。给 \`include\` 用的正则不要加 \`g\`。

---

## 六、生命周期差异：mounted、activated 与 unmounted

### 6.1 四条路径的时序图

\`\`\`text
时间轴 ──────────────────────────────────────────────────────────────────►

              首次进入          切走              再次切回        淘汰 / 父级销毁
                 │                │                  │                │
组件实例         创建 ──────────► 保留 ───────────► 复用 ──────────► 销毁
真实 DOM         创建并插入       移入隐藏容器       移回原位         移除
setup()          执行             不执行             不执行           —
onMounted        触发             不触发             不触发           —
onActivated      触发             不触发             触发             不触发
onDeactivated    不触发           触发               不触发           此前已触发
onUnmounted      不触发           不触发             不触发           触发
\`\`\`

可以再看一眼状态机，四个钩子的边界会更清楚：

\`\`\`text
mount ──► activated ──► deactivated ──► activated ──► ... ──► unmounted
  ▲           ▲               │              │                    ▲
  └───────────┘               └── 只寄存 DOM，不销毁 ──┘           │
                                                     淘汰 / exclude / 父级卸载
\`\`\`

### 6.2 几条容易讲错的结论

- **首次进入时 \`onActivated\` 也会触发**，且排在 \`onMounted\` 之后。所以"激活即刷新数据"的写法在首次进入时会和 \`onMounted\` 重复请求一次；
- **\`onDeactivated\` 不等于卸载**。它只是"暂时离场"，实例、数据、DOM 都还在，所以不要在这里做 \`store.$reset()\` 之类的销毁性清理；
- **被 \`exclude\` 排除或 \`max\` 淘汰时走的是 \`onUnmounted\`**，不会补一次 \`onDeactivated\`；
- 这两个钩子**只能写在被缓存组件的内部**。写在 \`<KeepAlive>\` 外层组件里不会触发，因为它们是通过 \`instance.a\` / \`instance.da\` 数组注册到被缓存实例上的。

### 6.3 实战中怎么用这三个钩子

\`\`\`vue
<script setup lang="ts">
import { onActivated, onDeactivated, onMounted, onUnmounted, ref } from 'vue'

const list = ref<Array<{ id: number; title: string }>>([])
const timer = ref<number | null>(null)

async function fetchList(): Promise<void> {
  const res = await fetch('/api/orders')
  list.value = (await res.json()) as Array<{ id: number; title: string }>
}

function stopPolling(): void {
  if (timer.value !== null) {
    window.clearInterval(timer.value)
    timer.value = null
  }
}

onMounted(fetchList) // 首次进入拉一次
onActivated(() => {
  // 再次进入：刷新数据、恢复滚动、重算图表尺寸
  console.log('页面被激活')
})
onDeactivated(stopPolling) // 离场：停掉轮询，避免后台空转
onUnmounted(stopPolling)
<\/script>
\`\`\`

最常见的线上事故是"缓存后数据永远不更新"：列表页只在 \`onMounted\` 里请求，第二次进入走的是 \`onActivated\`，接口根本没发。修复方式二选一——在 \`onActivated\` 里补一次请求（用一个 \`isFirstEnter\` 标志位避免首次重复），或者把"是否强制刷新"作为 key 的一部分，让需要新数据的场景换一个缓存槽。

---

## 七、与路由联动：meta.keepAlive 的工程写法

### 7.1 正确姿势：\`router-view\` 的插槽 + 动态组件

\`<RouterView>\` 支持作用域插槽，把"当前匹配到的组件"以 \`Component\` 的形式交出来。这是唯一正确的组合方式：

\`\`\`vue
<!-- App.vue -->
<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useTabsStore } from '@/stores/tabs'

const route = useRoute()
const tabsStore = useTabsStore()

// 缓存 key：优先用路由 name，保证"一个路由一个缓存槽"
const viewKey = computed(() => String(route.name ?? route.path))
// 白名单：由标签页 store 维护，关闭标签时同步移除
const cachedViews = computed(() => tabsStore.cachedViews)
<\/script>

<template>
  <RouterView v-slot="{ Component }">
    <Transition name="fade" mode="out-in">
      <KeepAlive :include="cachedViews" :max="10">
        <component :is="Component" :key="viewKey" />
      </KeepAlive>
    </Transition>
  </RouterView>
</template>
\`\`\`

三个细节：

- **\`Transition\` 在 \`KeepAlive\` 外层**。顺序反了会导致 \`KeepAlive\` 拿到的是 \`Transition\` 的 vnode，缓存槽永远只有一个；
- \`:key="viewKey"\` 让每个路由 name 独占一个缓存槽。若同一个组件被多个路由复用（如 \`/user/1\`、\`/user/2\` 共用一个 \`UserDetail.vue\`），而你又希望它们各自保留状态，就得把 \`route.params.id\` 拼进 key，同时接受缓存槽数量上涨；
- \`:max="10"\` 是兜底，防止标签页越开越多把内存拖垮。

### 7.2 用路由 meta 声明"这个页面要缓存"

\`\`\`ts
// router/index.ts
import type { RouteRecordRaw } from 'vue-router'

const routes: RouteRecordRaw[] = [
  {
    path: '/users',
    name: 'UserList',
    component: () => import('@/views/UserList.vue'),
    meta: { keepAlive: true }
  },
  {
    path: '/users/:id',
    name: 'UserDetail',
    component: () => import('@/views/UserDetail.vue'),
    meta: { keepAlive: false }
  }
]
\`\`\`

白名单的维护分两条路线：

| 路线 | 做法 | 适用 |
|------|------|------|
| 静态推导 | \`computed\` 遍历 \`router.getRoutes()\`，筛出 \`meta.keepAlive\` 的 name | 缓存页面固定、不需要"关标签释放" |
| 动态维护 | 标签页 store 里保存 \`cachedViews\`，打开标签时 push、关闭时 filter | 后台系统多标签页，需要按关闭释放内存 |

静态推导的代码很短，适合简单项目：

\`\`\`ts
import { computed } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()

const cachedViews = computed(() =>
  router
    .getRoutes()
    .filter((record) => record.meta.keepAlive && typeof record.name === 'string')
    .map((record) => record.name as string)
)
\`\`\`

动态维护的 store 大致如下。注意 \`openTab\` 要在路由真正渲染之前调用（建议在 \`beforeEach\` 或点击菜单时），否则首次进入的那一次不会被缓存：

\`\`\`ts
// stores/tabs.ts
import { ref } from 'vue'
import { defineStore } from 'pinia'

export const useTabsStore = defineStore('tabs', () => {
  const cachedViews = ref<string[]>([])

  function openTab(name: string, keepAlive: boolean): void {
    if (!keepAlive || cachedViews.value.includes(name)) return
    cachedViews.value.push(name)
  }

  function closeTab(name: string): void {
    // 移除后 KeepAlive 的 watch 会 pruneCache，对应组件随即 unmount
    cachedViews.value = cachedViews.value.filter((item) => item !== name)
  }

  return { cachedViews, openTab, closeTab }
})
\`\`\`

### 7.3 五个真实踩过的坑

**坑一：缓存不更新。** 页面只在 \`onMounted\` 拉数据，第二次进入走 \`onActivated\`，接口不发、列表还是旧的。解法是在 \`onActivated\` 里补一次刷新，并用标志位跳过首次，或者 \`watch(() => route.params.id)\` 重新请求。

**坑二：内存持续增长。** 每个缓存项都持有完整 DOM 与实例，标签开一天不关就是几十份页面。必须有 \`max\`，并且"关标签"要真的从 \`include\` 里移除，而不是只把标签从 UI 上删掉。

**坑三：想手动清掉某一个页面的缓存。** KeepAlive 没有暴露 \`deleteCache(key)\` 之类的 API。可行的办法只有两个：改 \`include\` 让 \`pruneCache\` 生效，或改该页面的 \`key\` 换一个缓存槽（旧槽仍在，需配合 \`max\`）。

**坑四：滚动位置没恢复。** 组件内部滚动容器的 \`scrollTop\` 会随 DOM 一起被缓存；但 \`window\` 级别的滚动不属于组件，需要 \`router.scrollBehavior\` 配合 \`savedPosition\`，或在 \`onDeactivated\` 记录、\`onActivated\` 还原。

**坑五：把 \`RouterView\` 直接塞进 \`KeepAlive\`。**

\`\`\`vue
<!-- 错误：缓存的是 RouterView 自己 -->
<KeepAlive>
  <RouterView />
</KeepAlive>
\`\`\`

这样 \`key\` 恒为 \`RouterView\` 的组件类型，所有路由共用一个缓存槽，切换时不会卸载旧页面，最终表现为"页面内容串台、\`onActivated\` 里的逻辑对不上路由"。必须用 \`v-slot\` 把真正的页面组件取出来再交给 \`KeepAlive\`。

---

## 面试可讲点

### 1. keep-alive 到底缓存了什么？为什么"不重新 setup"？

- **问题**：默认情况下组件 vnode 类型一变，patch 就卸载旧实例、挂载新实例，\`ref\`、DOM、第三方实例全丢。
- **方案**：KeepAlive 用 \`Map<key, vnode>\` 保存组件 vnode，命中时把 \`cached.component\`、\`cached.el\` 赋给新 vnode 并打上 \`COMPONENT_KEPT_ALIVE\` 标记，patch 走 \`activate\` 分支，只把 DOM 从隐藏容器搬回原位，不创建实例、不执行 \`setup\`、不重新 \`mount\`。
- **取舍**：换来"状态零成本保留"，代价是实例与 DOM 常驻内存，必须靠 \`max\`、\`include\` 和标签关闭逻辑管理生命周期，否则就是内存泄漏。

### 2. 缓存 key 怎么生成？什么时候会串数据？

- **问题**：同类型组件多实例、或同一实例切换 props 时，如果都落到同一个缓存槽，就会出现"内容错位""还是上一条详情"。
- **方案**：源码规则是 \`vnode.key ?? vnode.type\`，没写 key 就退化成组件定义对象，一个类型只有一个槽。需要区分实例时显式给 key，如 \`<component :is="Comp" :key="route.params.id" />\`。
- **取舍**：key 越细，状态隔离越彻底，但缓存槽数量随之上升，必须与 \`max\` 和白名单策略一起设计；\`route.fullPath\` 做 key 最省心也最费内存。

### 3. activated / deactivated 什么时候触发？

- **问题**：很多人以为"缓存后切走会触发 unmounted"，于是把清理逻辑写错位置，导致定时器、监听器泄漏。
- **方案**：首次进入是 \`onMounted → onActivated\`；切走只触发 \`onDeactivated\`，DOM 被移入隐藏容器；切回触发 \`onActivated\`，不再触发 \`onMounted\`；只有被 \`max\` 淘汰、被 \`exclude\` 排除或父级销毁时才走 \`onBeforeUnmount → onUnmounted\`。
- **取舍**：钩子语义从"生命周期"变成了"可见性"，适合做数据刷新、轮询开关、图表 resize；但不适合做销毁性清理，否则切回来组件就是残废状态。

### 4. max 的 LRU 怎么淘汰？

- **问题**：缓存无上限时，后台系统开几十个标签就等于常驻几十份 DOM。
- **方案**：\`Map\` 的迭代顺序就是插入顺序，命中时 \`delete\` 再 \`set\` 把 key 移到末尾，超限时删除 \`cache.keys().next().value\` 这个队首元素，并对其 \`unmount\`；三步都是 O(1)，不需要双向链表。
- **取舍**：LRU 假设"最近用过的还会再用"，对固定高频的几个页面友好；但对"打开就放在那、偶尔看一眼"的标签页会误伤，所以工程上常把 \`max\` 设为标签上限的 1.5 倍左右，并优先用 \`include\` 精确控制。

### 5. include / exclude 匹配的是谁？

- **问题**：写了 \`include\` 却完全不生效，或者一个页面被缓存后所有同类页面都串了。
- **方案**：匹配的是组件的 \`name\`，支持字符串（可逗号分隔）、正则、数组；\`<script setup>\` 在 3.2.34+ 会从文件名推导 name，\`index.vue\` 会得到 \`index\`，需要用 \`defineOptions({ name: 'UserList' })\` 显式声明。\`include\` 存在但组件无 name 时不缓存，\`exclude\` 优先级更高。
- **取舍**：用 name 匹配对构建产物友好、可读性高，但要求"路由 name / 组件 name / 白名单"三处一致，属于团队规范问题；用正则可以批量匹配，但要避开带 \`g\` 标志导致的 \`lastIndex\` 抖动。

### 6. 路由按需缓存怎么落地？什么时候不该用？

- **问题**：\`<KeepAlive><RouterView /></KeepAlive>\` 看起来能缓存，实际所有路由挤在一个槽；或者缓存了但关标签不释放。
- **方案**：\`<RouterView v-slot="{ Component }">\` 取出真正的页面组件，交给 \`<KeepAlive :include="cachedViews" :max="10">\`，白名单由路由 \`meta.keepAlive\` 或标签页 store 维护，关闭标签时从 \`include\` 移除触发 \`pruneCache\`。
- **取舍**：这是"以空间换状态"的典型案例，适合列表页、表单页、带滚动位置的详情页；不适合一次性页面、内存敏感页面（大表格、地图、视频），以及需要每次进入都拿最新数据的页面——那些场景更应该用状态外置或 URL 参数，而不是缓存整棵组件树。

---

> **更新日志**
> - 2026-12-09: 首次发布，覆盖抽象组件与 vnode 缓存、key 生成、LRU 淘汰、include/exclude 匹配、生命周期时序与路由工程实践
`;export{n as default};
