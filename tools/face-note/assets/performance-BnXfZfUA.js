const n=`---
title: "Vue 性能优化清单：从响应式开销到打包体积"
category: "Vue"
tags: ["vue3", "performance", "optimization", "virtual-list", "bundle"]
difficulty: "中等"
---

# Vue 性能优化清单：从响应式开销到打包体积

> **本文目标**：把"Vue 项目怎么做性能优化"这句空话拆成可执行的清单——怎么用工具定位瓶颈、响应式与更新粒度上有哪些低成本开关、大数据列表怎么撑住、长任务怎么让出主线程、首屏和包体积怎么压。  
> **面试定位**：性能题几乎是中高级前端的必答题。P5 能说出懒加载、虚拟列表这些名词；P6 要能讲清每个手段省在哪一层、代价是什么；P7 要给得出「定位 → 手段 → 量化」的完整闭环，并解释为什么没选别的方案。

---

## 目录

1. [先定位再优化：用数据锁定瓶颈](#一先定位再优化用数据锁定瓶颈)
2. [响应式层：少一次代理，少一次追踪](#二响应式层少一次代理少一次追踪)
3. [更新粒度：让每次渲染只碰必要的组件](#三更新粒度让每次渲染只碰必要的组件)
4. [大数据列表：虚拟列表的最小实现](#四大数据列表虚拟列表的最小实现)
5. [长任务与高频计算：把主线程让出来](#五长任务与高频计算把主线程让出来)
6. [加载层：首屏是怎么被拖慢的](#六加载层首屏是怎么被拖慢的)
7. [打包层：体积就是首屏时间](#七打包层体积就是首屏时间)
8. [面试可讲点](#面试可讲点)

---

## 一、先定位再优化：用数据锁定瓶颈

先讲一个很常见的翻车现场：候选人一口气背出二十条优化手段，从 \`v-if\` 和 \`v-show\` 的区别讲到 CDN，但被追问"你怎么知道你的项目慢在哪儿"，就答不上来了。性能优化不是清单背诵，而是**定位能力**。Vue 应用的卡顿至少有五个完全不同的来源，解法互不通用：

| 瓶颈层 | 典型现象 | 观测位置 | 首选手段 |
|--------|----------|----------|----------|
| 响应式 | 改一个字段，整张表都重算 | Vue Devtools / Performance 的 render 段 | \`shallowRef\`、\`markRaw\`、\`computed\` |
| 更新粒度 | 输入框每敲一个字都卡一下 | 组件 render 次数与耗时 | 拆组件、\`v-memo\`、稳定 props 引用 |
| 节点数量 | 首屏渲染一万行直接白屏 2 秒 | 首次渲染脚本耗时、DOM 节点数 | 虚拟列表、分页 |
| 主线程计算 | 滚动时掉帧、点击后 300ms 才响应 | Long Task、INP | Web Worker、\`requestIdleCallback\`、防抖 |
| 资源与体积 | 首屏 4 秒才看到内容 | LCP、Network 瀑布图、包分析 | 懒加载、按需引入、拆 chunk |

### 1.1 三把尺子，量三种东西

**Chrome Performance 面板**回答"主线程被谁占住了"。录制一次交互，先看 Frames 有没有长条，再看 Main 轨道里超过 50ms 的 **Long Task**——只要有一个 200ms 的任务，这一帧必然掉。展开火焰图，Vue 的渲染调用会落在 \`componentEffect\` 或 \`renderComponentRoot\` 下面，能直接看到哪个组件的 patch 花了 80ms；滚动问题再打开 paint instrumentation，看是 Layout 还是 Paint 超时。

**Vue Devtools** 回答"哪个组件在无意义地重渲染"。开发环境在入口加上 \`app.config.performance = true\`，Devtools 的 Performance 面板就会给每次组件渲染打上时间戳，能直接排序出"渲染次数最多"和"单次最慢"的组件。这个开关只对 dev build 生效，且本身有测量开销，测完记得关掉。

**Lighthouse / Web Vitals** 回答"用户体感怎么样"：**LCP** ≤ 2.5s、**INP** ≤ 200ms、**CLS** ≤ 0.1。LCP 差多半是资源问题，INP 差多半是主线程被长任务堵住，CLS 差基本是图片没写宽高或字体替换。注意必须跑生产构建，dev 模式下 Vue 带着警告和 devtools 钩子，分数没有参考价值。

### 1.2 方法论：先归因，再动刀，最后验证

\`\`\`text
            现象：卡顿 / 白屏 / 首屏慢 / 点击无响应
                          │
                          ▼
        ┌──────────────────────────────────────┐
        │ 1. 定位：Long Task 在哪？谁在 render？ │
        │    Performance + Vue Devtools + LH    │
        └──────────────────────────────────────┘
                          │
                          ▼
              判断瓶颈落在哪一层
     ┌────────────┬────────────┬────────────┬────────────┐
     │ 响应式/更新 │ 节点数量   │ 主线程计算 │ 资源与体积 │
     └────────────┴────────────┴────────────┴────────────┘
                          │
                          ▼
        ┌──────────────────────────────────────┐
        │ 2. 手段：选改动面最小、可回滚的那一个 │
        └──────────────────────────────────────┘
                          │
                          ▼
        ┌──────────────────────────────────────┐
        │ 3. 验证：同一份数据、同一环境，改前   │
        │    改后各跑 5 次取中位数             │
        └──────────────────────────────────────┘
\`\`\`

最后一步最容易被跳过，也最能体现水平。没有前后对比数字的优化，在面试官眼里只是一个"听说有效"的猜测。我的习惯是：用固定的 8000 行数据录一次 Performance，记下"首屏渲染 1260ms、输入延迟 180ms"，改完再跑一遍，把数字写进 PR 描述。哪怕收益只有 30%，也比"优化了一堆"有说服力。

---

## 二、响应式层：少一次代理，少一次追踪

Vue 3 的 \`reactive\` 是惰性代理：访问到嵌套对象时才把它包装成 Proxy。这比 Vue 2 的递归劫持好很多，但"惰性"不等于"免费"——每读一层属性就走一次 \`track\`，每写一次就走一次 \`trigger\`，十万条数据的深层对象依旧会产生可观的初始化与依赖收集开销。

### 2.1 shallowRef / shallowReactive：只关心引用

\`shallowRef\` 只追踪 \`.value\` 的替换，不代理内部字段；\`shallowReactive\` 同理，只追踪第一层属性。对"一次性整体替换"的列表数据，这是性价比最高的一刀：

\`\`\`ts
import { shallowRef, triggerRef } from 'vue'

interface Order {
  id: string
  amount: number
  status: 'paid' | 'unpaid'
}

const orders = shallowRef<Order[]>([])

async function load(): Promise<void> {
  // 整体替换，引用变化 → 触发依赖
  orders.value = await fetchOrders()
}

function patchOne(id: string, status: Order['status']): void {
  const target = orders.value.find((item) => item.id === id)
  if (!target) return
  target.status = status
  // 嵌套修改不会被追踪，必须手动通知
  triggerRef(orders)
}
\`\`\`

代价是必须记住"深层改动不会自动更新"，漏写 \`triggerRef\` 就是一个难查的 bug。团队里要约定：\`shallowRef\` 只用于"整体替换"或"改动后显式通知"的数据，其余老实用 \`ref\`。另外，十万级数组里 \`find\` 是 O(n)，高频更新时应再建一个 \`Map<string, Order>\` 做索引。

### 2.2 markRaw：让不可变的大对象彻底退出响应式系统

地图实例、图表实例、表格列配置、字典常量，这些东西一旦被放进 \`reactive\`，Proxy 会去代理它们庞大的内部结构，既浪费内存又可能触发奇怪的副作用（例如 ECharts 内部对实例做 \`===\` 判断失败）：

\`\`\`ts
import { markRaw, reactive } from 'vue'
import * as echarts from 'echarts'

const state = reactive({
  // 实例永远不需要响应式，markRaw 让 reactive 直接跳过它
  chart: markRaw(echarts.init(document.getElementById('chart')!)),
  columns: markRaw([
    { key: 'name', title: '名称', width: 180 },
    { key: 'amount', title: '金额', width: 120 }
  ]),
  rows: [] as Order[]
})
\`\`\`

\`markRaw\` 的语义是"永久标记，之后被 \`reactive\` 包装时直接返回原对象"。适合用在：第三方实例、纯静态配置、超大只读字典。不适合用在"将来可能需要改"的数据上——标记是不可逆的。

### 2.3 v-memo：跳过整棵子树

\`v-memo\` 接受一个依赖数组，数组里每个值都和上次相等时，直接复用旧 VNode，跳过这个元素（或组件）及其子树的 diff。它最常见的用法是配合 \`v-for\`：

\`\`\`vue
<template>
  <ul>
    <li
      v-for="row in rows"
      :key="row.id"
      v-memo="[row.id, row.status, row.selected]"
    >
      <span class="title">{{ row.title }}</span>
      <span class="status">{{ row.status }}</span>
      <input type="checkbox" :checked="row.selected" />
    </li>
  </ul>
</template>
\`\`\`

依赖数组必须**覆盖所有影响渲染的变量**，漏一个就会出现"数据变了但界面不动"的灵异现象，而且 Vue 不会给任何警告。所以我的建议是：只在性能分析明确指向某个列表项渲染过重时使用，不要把它当默认写法到处撒。

### 2.4 computed 替代模板里的复杂表达式

模板里的表达式每次重渲染都会重新求值，而 \`computed\` 有缓存、有依赖追踪：

\`\`\`vue
<!-- 反例：每次渲染都重新过滤 + 排序 -->
<li v-for="item in list.filter((i) => i.active).sort((a, b) => b.score - a.score)" :key="item.id">
  {{ item.name }}
</li>

<!-- 正例：依赖不变就不重算 -->
<li v-for="item in activeSorted" :key="item.id">{{ item.name }}</li>
\`\`\`

\`\`\`ts
const activeSorted = computed(() =>
  list.value
    .filter((item) => item.active)
    .sort((a, b) => b.score - a.score)
)
\`\`\`

注意 \`sort\` 会原地修改数组，\`list\` 若是原数组会被污染，应先 \`[...list.value]\` 再排序。

### 2.5 别在模板里造新对象

这是最隐蔽的一类性能问题，因为代码看起来完全正常：

\`\`\`vue
<!-- 反例：每次父组件渲染都会生成新对象/新数组/新函数 -->
<ChartPanel :option="{ series, xAxis }" :style="{ height: height + 'px' }" />
<FilterBar :rules="['name', 'status']" @change="(v) => onFilter(v)" />
\`\`\`

子组件的 \`props\` 引用每次都变，\`shouldUpdateComponent\` 就会判定"props 变了"，哪怕内容一模一样也会重渲染整个子树。改成 \`computed\` 或 \`shallowRef\` 保持引用稳定，子组件就能在父组件重渲染时被跳过：

\`\`\`ts
const chartOption = computed(() => ({ series: series.value, xAxis: xAxis.value }))
const panelStyle = computed(() => ({ height: \`\${height.value}px\` }))
const filterRules = shallowRef(['name', 'status']) // 常量数组不要每次新建
\`\`\`

事件处理函数同理：\`@change="(v) => onFilter(v)"\` 在模板里每次都是新函数，写成 \`@change="onFilter"\` 即可。只有当需要额外传参时才用内联箭头函数，且要接受它带来的重渲染代价。

---

## 三、更新粒度：让每次渲染只碰必要的组件

Vue 的更新粒度是**组件**，不是节点。一次 \`trigger\` 会通知所有依赖了这个响应式数据的组件重新执行 \`render\`，然后对新旧 VNode 做 patch。所以"拆组件"不是架构洁癖，而是最直接的性能手段：把频繁变化的状态关在一个小组件里，父组件和其他兄弟组件就完全不受影响。

### 3.1 组件是更新的边界

设想一个页面：顶部有搜索框，中间是筛选栏，下面是 500 行数据的表格。如果这三块写在一个组件里，用户每敲一个字符，整个 500 行表格的 VNode 都要重新生成、重新 diff。拆成三个组件后，搜索词 \`ref\` 只被 \`SearchBox\` 依赖，表格组件根本不会进入更新队列。

准确的边界是：父组件重渲染时，子组件**不一定会**重渲染。编译器为子组件 VNode 打上 PatchFlags 和动态 props 列表，\`shouldUpdateComponent\` 只比较这些动态 prop；引用和插槽都没变，子组件的更新会被跳过。所以"父组件渲染 = 子组件全量渲染"是错的，但"父组件传了新引用 = 子组件必渲染"是对的——这就是强调稳定引用的原因。

### 3.2 v-once 与静态内容的编译优化

\`v-once\` 让元素或组件只渲染一次，之后永久复用。适合放页脚、法规说明、内嵌的静态 SVG 这类永不变化的内容：

\`\`\`vue
<footer v-once>
  <p>{{ copyright }}</p>
  <p>{{ icp }}</p>
</footer>
\`\`\`

它和编译器的"静态提升"不同：后者把不含动态绑定的 VNode 提到渲染函数外，避免每次重建；\`v-once\` 连"检查是否更新"都省掉。它标在动态内容上会让内容真的"冻结"，这既是手段也是陷阱。

### 3.3 函数式组件：省的是实例，不是渲染

Vue 3 的函数式组件就是一个普通函数，没有组件实例、没有生命周期、没有 \`setup\`：

\`\`\`ts
import { h, type FunctionalComponent } from 'vue'

interface CellProps {
  label: string
  value: number
}

const StatCell: FunctionalComponent<CellProps> = (props) => {
  return h('div', { class: 'cell' }, [
    h('span', { class: 'label' }, props.label),
    h('b', { class: 'value' }, String(props.value))
  ])
}

StatCell.props = ['label', 'value']
\`\`\`

它省掉的是组件实例、状态容器和生命周期钩子的内存与创建开销，渲染几千个纯展示小组件时收益可观测。代价是不能持有状态、拿不到 DOM ref、Devtools 里没有实例。我的标准是：只有**确定无状态**且**渲染数量大**才函数式化，其余写 \`<script setup>\`，可读性更值钱。

### 3.4 拆分的反面：组件碎成一地也会慢

每个组件都有独立的 render effect、VNode 和 patch 调用，拆成几十个只包一层 \`div\` 的组件反而增加 diff 与内存开销。判断标准不是"行数少就拆"，而是"**更新频率和依赖的数据是否与邻居不同**"。

---

## 四、大数据列表：虚拟列表的最小实现

### 4.1 一万行为什么会卡

假设每行 5 个 DOM 节点，一万行就是 5 万个节点：首次渲染要创建 1 万个 VNode、挂载 5 万个真实节点，主线程轻松出现 1 秒以上的长任务；之后滚动虽不重渲染，Layout 和 Paint 仍要处理这 5 万个节点，帧率直接崩。

虚拟列表的思路只有一句话：**只渲染视口里能看到的那几十行，用一个撑满高度的占位元素维持滚动条**。

### 4.2 结构：可见区 + 上下缓冲区

\`\`\`text
┌──────────────────────────── 滚动容器 viewport（高度 H，overflow-y: auto）────────────────────────────┐
│                                                                                                      │
│   ▲ 上缓冲区 buffer 行：已渲染但不可见，减少快速上滚时的白屏                                            │
│   │                                                                                                  │
│   ├──────────────────────────────────────────────────────────────────────────────                    │
│   │  可见区 visible = ceil(H / itemHeight) 行                                        ← 渲染窗口       │
│   │  startIndex = max(0, floor(scrollTop / itemHeight) - buffer)                                     │
│   │  endIndex   = min(total, floor(scrollTop / itemHeight) + ceil(H / itemHeight) + buffer)           │
│   ├──────────────────────────────────────────────────────────────────────────────                    │
│   ▼ 下缓冲区 buffer 行                                                                                │
│                                                                                                      │
│   占位层 height = totalHeight = items.length × itemHeight（只撑高度，不放内容）                        │
│   渲染层 position: absolute; transform: translateY(startIndex × itemHeight)                          │
│                                                                                                      │
└──────────────────────────────────────────────────────────────────────────────────────────────────────┘
\`\`\`

关键点有三个：容器内必须有一个高度为 \`totalHeight\` 的占位块，否则滚动条长度不对；渲染出来的行要绝对定位并整体 \`translateY\` 偏移到正确位置；\`buffer\` 给 3 到 8 行，用来吸收快速滚动的惯性。

### 4.3 最小实现

\`\`\`vue
<!-- VirtualList.vue -->
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'

interface Row {
  id: number | string
  label: string
}

const props = withDefaults(
  defineProps<{
    items: Row[]
    itemHeight?: number
    buffer?: number
  }>(),
  { itemHeight: 44, buffer: 4 }
)

const viewport = ref<HTMLDivElement | null>(null)
const scrollTop = ref(0)
const viewportHeight = ref(0)

const totalHeight = computed(() => props.items.length * props.itemHeight)

const startIndex = computed(() =>
  Math.max(0, Math.floor(scrollTop.value / props.itemHeight) - props.buffer)
)

const endIndex = computed(() => {
  const firstVisible = Math.floor(scrollTop.value / props.itemHeight)
  const visibleCount = Math.ceil(viewportHeight.value / props.itemHeight)
  return Math.min(props.items.length, firstVisible + visibleCount + props.buffer)
})

const visibleItems = computed(() =>
  props.items.slice(startIndex.value, endIndex.value)
)

const offsetY = computed(() => startIndex.value * props.itemHeight)

function onScroll(): void {
  scrollTop.value = viewport.value?.scrollTop ?? 0
}

let observer: ResizeObserver | null = null

onMounted(() => {
  if (!viewport.value) return
  viewportHeight.value = viewport.value.clientHeight
  observer = new ResizeObserver(() => {
    viewportHeight.value = viewport.value?.clientHeight ?? 0
  })
  observer.observe(viewport.value)
})

onUnmounted(() => observer?.disconnect())
<\/script>

<template>
  <div ref="viewport" class="virtual-list" @scroll.passive="onScroll">
    <div class="virtual-list__phantom" :style="{ height: \`\${totalHeight}px\` }" />
    <div class="virtual-list__panel" :style="{ transform: \`translateY(\${offsetY}px)\` }">
      <div
        v-for="row in visibleItems"
        :key="row.id"
        class="virtual-list__item"
        :style="{ height: \`\${itemHeight}px\` }"
      >
        {{ row.label }}
      </div>
    </div>
  </div>
</template>

<style scoped>
.virtual-list {
  position: relative;
  height: 100%;
  overflow-y: auto;
}
.virtual-list__phantom {
  width: 100%;
  pointer-events: none;
}
.virtual-list__panel {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  will-change: transform;
}
</style>
\`\`\`

几个细节值得在面试里展开：\`@scroll.passive\` 告诉浏览器这个监听不会 \`preventDefault\`，滚动线程不必等主线程；偏移用 \`transform\` 而不是 \`top\`，避免触发 Layout；\`ResizeObserver\` 处理容器尺寸变化，比监听 \`window.resize\` 更准确。**动态行高**是这套方案的天花板——行高不固定时无法用乘法算偏移，必须维护位置缓存并做测量，工程量陡增，这时候优先考虑 \`@tanstack/vue-virtual\` 或 \`vue-virtual-scroller\` 而不是自己硬造。

### 4.4 数据层配合 shallowRef，以及分页兜底

虚拟列表解决的是"渲染多少"，不解决"数据本身多大"。一万条数据如果每条都是深层响应式对象，初始化依旧慢。用 \`shallowRef\` 存整个数组、整块替换，或者干脆用 \`markRaw\` 标记从接口拿到的原始数据：

\`\`\`ts
import { shallowRef } from 'vue'

const rows = shallowRef<Row[]>([])

async function loadPage(page: number): Promise<void> {
  const next = await fetch(\`/api/orders?page=\${page}&size=200\`).then((r) => r.json())
  rows.value = next.list // 整块替换，触发一次更新
}
\`\`\`

如果业务允许，最省事的兜底仍是分页或"滚动到底加载"。虚拟列表适合"必须一次性展示且用户会跳转定位"的日志、通讯录；纯瀑布流式浏览，分页的实现成本更低。

---

## 五、长任务与高频计算：把主线程让出来

主线程同时负责 JS 执行、样式计算、布局和绘制。一个 300ms 的计算任务，用户看到的就是"点了没反应"。Vue 的响应式再快也救不了这类问题，必须把计算搬走或切碎。

### 5.1 Web Worker：把纯计算挪出主线程

Worker 里没有 DOM、没有 \`window\`、也没有 Vue 的响应式，只能收发结构化克隆的数据。这反而形成了好的约束：能被放进 Worker 的，一定是纯函数式的大计算——大数组聚合、CSV 解析、Diff、加密、图片压缩。

\`\`\`ts
// composables/useWorker.ts
import { onUnmounted, ref } from 'vue'

export function useWorker<TIn, TOut>(factory: () => Worker) {
  const result = ref<TOut | null>(null)
  const pending = ref(false)
  const worker = factory()

  worker.onmessage = (event: MessageEvent<TOut>) => {
    result.value = event.data
    pending.value = false
  }

  function run(payload: TIn, transfer: Transferable[] = []): void {
    pending.value = true
    worker.postMessage(payload, transfer)
  }

  onUnmounted(() => worker.terminate())

  return { result, pending, run }
}
\`\`\`

\`\`\`ts
/// <reference lib="webworker" />
// workers/aggregate.worker.ts
self.onmessage = (event: MessageEvent<Float64Array>) => {
  const data = event.data
  let sum = 0
  for (let i = 0; i < data.length; i += 1) sum += data[i]
  self.postMessage({ sum, avg: sum / data.length })
}
\`\`\`

\`\`\`ts
// OrderStats.vue 中使用
const { result, pending, run } = useWorker<Float64Array, { sum: number; avg: number }>(
  () => new Worker(new URL('../workers/aggregate.worker.ts', import.meta.url), {
    type: 'module'
  })
)

function calc(buffer: Float64Array): void {
  // 第二个参数把 ArrayBuffer 所有权转移过去，避免大数组被复制一份
  run(buffer, [buffer.buffer])
}
\`\`\`

代价要说清楚：Worker 有启动开销（几十毫秒），通信是结构化克隆（Transferable 除外），所以它适合"单次计算 > 50ms、数据能序列化"的场景；把小组件的小计算都丢进 Worker，只会让总耗时更长。

### 5.2 requestIdleCallback：只在空闲时干活

埋点上报、预取下一页数据、预计算不急着用的派生数据，这类任务没有时限，应该排在浏览器空闲帧：

\`\`\`ts
function scheduleIdle(task: () => void, timeout = 2000): void {
  if ('requestIdleCallback' in window) {
    window.requestIdleCallback(() => task(), { timeout })
    return
  }
  // Safari 等环境兜底
  window.setTimeout(task, 1)
}
\`\`\`

\`timeout\` 是保底：即使浏览器一直不空闲，超时后也会强制执行，避免任务饿死。空闲回调里不能再塞长任务，否则一样掉帧。

### 5.3 防抖节流与输入搜索

搜索框这类高频输入，正确做法是**防抖 + 请求取消**，而不是每敲一个字发一次请求：

\`\`\`ts
import { onUnmounted, ref, watch } from 'vue'

const keyword = ref('')
const loading = ref(false)
const list = ref<Row[]>([])
let timer: ReturnType<typeof setTimeout> | null = null
let controller: AbortController | null = null

watch(keyword, (value) => {
  if (timer) clearTimeout(timer)
  timer = setTimeout(async () => {
    controller?.abort()
    controller = new AbortController()
    loading.value = true
    try {
      list.value = await fetchSearch(value, controller.signal)
    } catch (error) {
      if ((error as Error).name !== 'AbortError') throw error
    } finally {
      loading.value = false
    }
  }, 300)
})

onUnmounted(() => {
  if (timer) clearTimeout(timer)
  controller?.abort()
})
\`\`\`

滚动、\`resize\` 这类高频事件用节流（\`requestAnimationFrame\` 里读一次位置即可），输入用防抖。两者都只是"降低触发频率"，不能替代虚拟列表或 Worker——如果单次处理本身就要 100ms，降频只是让卡顿变稀疏。

### 5.4 顺手消灭 layout thrashing

同一个 tick 里"读布局 → 写样式 → 再读布局"，浏览器会被迫同步重排多次，Vue 里常见于在循环中读 \`offsetHeight\`。解法是读写分批：\`nextTick\` 后统一读、再统一写。

---

## 六、加载层：首屏是怎么被拖慢的

回到最常见的面试题："首屏怎么压？" 先拆首屏时间：HTML 下载、JS 下载与解析、Vue 初始化、首屏渲染、接口返回、图片加载。任何一项串行等待都会叠加。

### 6.1 路由懒加载与组件异步加载

路由级懒加载是最低成本的收益，把首屏不需要的页面从主包里拆出去：

\`\`\`ts
// router/index.ts
const routes: RouteRecordRaw[] = [
  { path: '/', component: () => import('../views/Home.vue') },
  { path: '/report', component: () => import('../views/Report.vue') }
]
\`\`\`

页面内部的重组件（富文本编辑器、图表、地图）用 \`defineAsyncComponent\` 按需加载，并配好加载态和超时兜底：

\`\`\`ts
import { defineAsyncComponent, h } from 'vue'

const HeavyReport = defineAsyncComponent({
  loader: () => import('./HeavyReport.vue'),
  loadingComponent: () => h('div', { class: 'skeleton' }, '加载中…'),
  delay: 200,
  timeout: 10000,
  suspensible: false
})
\`\`\`

\`delay: 200\` 的意义是避免"加载很快时闪一下骨架屏"，体验上比秒开秒闪更稳。不要给所有组件都包一层异步，拆得太碎会产生大量小请求，反而拉长关键路径。

### 6.2 keep-alive：省的是重渲染，花的是内存

列表页 ⇄ 详情页这种高频往返，用 \`keep-alive\` 缓存组件实例，回来时直接复用 DOM 和状态，省掉重新请求和重新渲染：

\`\`\`vue
<router-view v-slot="{ Component, route }">
  <keep-alive :include="cachedViews" :max="8">
    <component :is="Component" :key="route.path" />
  </keep-alive>
</router-view>
\`\`\`

代价必须讲：每个被缓存的实例都持有响应式状态、虚拟节点和真实 DOM，\`max\` 只是 LRU 上限，不是内存回收。缓存了一个带十万条数据的表格页，内存会一直涨。规范做法是在 \`onDeactivated\` 里释放大对象：

\`\`\`ts
import { onDeactivated } from 'vue'

onDeactivated(() => {
  rows.value = [] // 释放大数组，滚动位置等轻量状态保留
})
\`\`\`

### 6.3 图片与静态资源

首屏图片是 LCP 的最大变量。三件事按优先级做：给 \`<img>\` 写明确的 \`width\` / \`height\`（或 \`aspect-ratio\`）消除 CLS；非首屏图片加 \`loading="lazy"\` 和 \`decoding="async"\`；所有图片走 CDN 并按容器尺寸取合适档位，别拿 2000px 原图塞进 300px 的缩略图位置。

\`\`\`vue
<img :src="cover" :alt="title" width="960" height="540" loading="lazy" decoding="async" />
\`\`\`

首屏主图反过来要抢优先级：\`fetchpriority="high"\`，并确认它没有被 \`loading="lazy"\` 误伤——把 LCP 图片设成懒加载是典型自伤操作。

### 6.4 骨架屏与预取

首屏接口慢时，骨架屏不能让数据变快，但能把 LCP 从"白屏"变成"有内容"，同时显著改善体感。预取则要克制：\`<link rel="prefetch">\` 只在"用户大概率会去下一页"时才有正收益，无脑给所有路由加预取，等于把懒加载的收益又还回去了。

---

## 七、打包层：体积就是首屏时间

### 7.1 组件库按需引入

全量引入 Element Plus 或 Ant Design Vue，主包轻松多出几百 KB。\`unplugin-vue-components\` 在编译期把模板里用到的组件自动转成按需 import，连手动注册都省了：

\`\`\`ts
// vite.config.ts
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import Components from 'unplugin-vue-components/vite'
import { ElementPlusResolver } from 'unplugin-vue-components/resolvers'

export default defineConfig({
  plugins: [
    vue(),
    Components({
      resolvers: [ElementPlusResolver()],
      dts: 'src/components.d.ts'
    })
  ]
})
\`\`\`

注意样式也要跟着按需：\`ElementPlusResolver({ importStyle: 'css' })\`，否则组件 JS 摇掉了、整包 CSS 还在。函数式调用的 API（\`ElMessage\`、\`ElLoading\`）不会被模板扫描到，需要单独 \`import 'element-plus/es/components/message/style/css'\` 或在入口按需注册。

### 7.2 tree-shaking 生效的三个条件

很多人以为"用了 Vite 就自动摇树"，其实要同时满足：

1. **产物是 ESM**：\`import\` / \`export\` 静态语法，CommonJS 的 \`require\` 无法静态分析；
2. **包声明了 \`"sideEffects": false\`**（或列出有副作用的文件）：否则打包器不敢删任何"看起来没用"的模块；
3. **没有破坏静态结构的写法**：\`import * as lib\` 后整体挂到对象上、动态拼接路径、barrel 文件（\`export * from './a'\` 串一大片）都会让摇树失效。

排查方法很直接：用 \`rollup-plugin-visualizer\` 出体积报告，看主包里到底躺着哪些模块。我遇到最多的情况是"只用了 \`debounce\`，却把整个 lodash 打进来"——换成 \`lodash-es\` 并按具名导入，一行改动省下 60KB。

### 7.3 manualChunks：把不变的依赖单独切出来

第三方依赖变动频率远低于业务代码。把它们拆成独立 chunk，用户第二次访问时业务 chunk 变了、vendor 还能命中缓存：

\`\`\`ts
// vite.config.ts
export default defineConfig({
  build: {
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined
          if (id.includes('echarts')) return 'vendor-echarts'
          if (id.includes('element-plus')) return 'vendor-element'
          return 'vendor'
        }
      }
    }
  }
)
\`\`\`

粒度要克制：拆成几十个 chunk，HTTP/1.1 下请求数会拖垮首屏；即便 HTTP/2 多路复用，过多的 chunk 也会增加解析与调度开销。经验做法是"框架 + 大组件库 + 业务"三到五块，\`echarts\`、\`monaco\` 这类巨型库单独切。

### 7.4 压缩与传输

gzip 是底线，brotli 在文本资源上通常再小 15%～25%。静态资源交给 Nginx 预压缩（\`brotli_static on\`）或构建期插件生成 \`.br\`，别在运行时现压。同时确认服务端开了长缓存 + 内容哈希文件名，让"体积优化"真正转化为"第二次访问零下载"。

\`\`\`ts
import compression from 'vite-plugin-compression'

export default defineConfig({
  plugins: [compression({ algorithm: 'brotliCompress', threshold: 10240 })]
})
\`\`\`

---

## 面试可讲点

### 1. Vue 项目性能优化怎么答才不像背书？

- **问题**：性能优化点太多，逐条罗列既记不住，也无法证明自己真的做过。
- **方案**：先给方法论——Performance 面板找 Long Task、Devtools 找重渲染组件、Lighthouse 看 LCP/INP/CLS，把问题归到"响应式、更新粒度、节点数量、主线程计算、资源体积"五层，再针对命中的那一层给手段。
- **取舍**：这套框架回答慢一点、不如背清单"流畅"，但它能接住任何追问；真正的加分项是补一句"我在 xx 项目里用同一份数据测过改前改后"。

### 2. 大数据列表怎么处理？

- **问题**：一万行 \`v-for\` 会生成数万个 DOM，首次挂载就是秒级长任务，滚动时 Layout/Paint 也扛不住。
- **方案**：虚拟列表只渲染"可见区 + 上下缓冲区"，用 \`totalHeight\` 占位撑滚动条，渲染层 \`translateY\` 定位；数据层用 \`shallowRef\` 整块替换，再不行就分页/滚动加载兜底。
- **取舍**：虚拟列表牺牲了"整页可搜索、可打印、Ctrl+F 能找到"的能力，且固定行高才好算偏移；动态高度要么上成熟库，要么接受测量缓存带来的复杂度。

### 3. 响应式层有哪些低成本优化？

- **问题**：\`reactive\` 会递归代理嵌套对象，大对象、第三方实例被代理后既费内存又可能出副作用。
- **方案**：整体替换的列表用 \`shallowRef\` + \`triggerRef\`；图表、地图实例和静态配置用 \`markRaw\` 退出响应式；模板里的复杂表达式改成 \`computed\`；传给子组件的对象、数组、函数保持引用稳定。
- **取舍**：\`shallowRef\` 让"深层改动自动更新"这条心智模型失效，漏写 \`triggerRef\` 就是隐性 bug；\`markRaw\` 不可逆，标错了就得换对象重来。这些都要靠团队约定兜住。

### 4. 首屏怎么压？

- **问题**：首屏时间 = HTML + JS 下载解析 + 应用初始化 + 渲染 + 接口 + 图片，任何一段串行都会拖慢 LCP。
- **方案**：路由懒加载和 \`defineAsyncComponent\` 砍掉首屏不需要的代码；组件库按需引入、\`manualChunks\` 拆 vendor、brotli 压缩砍体积；图片写宽高、LCP 图 \`fetchpriority="high"\`、其余 \`loading="lazy"\`；接口慢就上骨架屏。
- **取舍**：懒加载会引入额外的请求往返，拆得过碎首屏反而更慢；\`keep-alive\` 省重渲染但吃内存，必须配 \`max\` 和 \`onDeactivated\` 释放；预取只对高概率路径有正收益，滥用等于抵消懒加载。

### 5. 主线程被长任务堵住怎么办？

- **问题**：300ms 的纯计算任务会让点击、输入全部延迟，INP 直接爆表，而这类问题加缓存、拆组件都无效。
- **方案**：可序列化的大计算搬进 Web Worker（Vue 里封装成 \`useWorker\`，用 Transferable 避免复制）；无时限任务用 \`requestIdleCallback\` 切片执行；高频输入做防抖 + \`AbortController\` 取消旧请求；读写 DOM 分批，避免 layout thrashing。
- **取舍**：Worker 有启动和通信成本，只适合单次超过 50ms 的计算；\`requestIdleCallback\` 在部分浏览器要兜底，且空闲回调里塞长任务照样掉帧。判断标准始终是"这个任务到底有多重"，不是"用了 Worker 就更高级"。

---

> **一句话总结**：性能优化是一个闭环，不是一份清单——**用数据定位瓶颈 → 选改动面最小的手段 → 用同一份数据验证收益**。面试里讲清一个真实案例的这三步，胜过背二十条优化点。
`;export{n as default};
