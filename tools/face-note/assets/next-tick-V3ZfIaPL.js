const n=`---
title: "nextTick 与异步更新队列：从批量更新到微任务"
category: "Vue"
tags: ["vue3", "nexttick", "microtask", "scheduler", "async-update"]
difficulty: "中等"
---

# nextTick 与异步更新队列：从批量更新到微任务

> **本文目标**：讲清 Vue 为什么要把渲染推迟到微任务、调度器如何用 job queue 去重与排序、nextTick 为什么本质上就是 \`Promise.then\`，以及真实项目里该怎么用、面试该怎么答。  
> **面试定位**：Vue 面试的"必问三连"（响应式 → 异步更新 → diff）的中间一环。P5 要能说出用法，P6 要能讲清 scheduler 与 flushJobs，P7 要能把它和事件循环、浏览器渲染时机串起来。

---

## 目录

1. [异步更新队列的动机](#一异步更新队列的动机)
2. [调度器实现：job queue 与 flushJobs](#二调度器实现jobqueue与flushjobs)
3. [nextTick 与微任务](#三nexttick与微任务)
4. [源码级：nextTick 为什么返回 Promise](#四源码级nexttick为什么返回promise)
5. [实战场景](#五实战场景)
6. [常见面试追问](#六常见面试追问)
7. [面试可讲点](#面试可讲点)

---

## 一、异步更新队列的动机

### 1.1 一个反直觉的现象

\`\`\`vue
<script setup lang="ts">
import { ref } from 'vue'

const count = ref(0)
const el = ref<HTMLElement | null>(null)

function increment(): void {
  count.value++
  // 数据已经是 1，但 DOM 还是 "0"
  console.log(count.value, el.value?.textContent) // 1  "0"
}
<\/script>

<template>
  <div ref="el">{{ count }}</div>
  <button @click="increment">+1</button>
</template>
\`\`\`

点击按钮后，\`count.value\` 立刻变成 1，但 \`el.textContent\` 读到的还是 \`"0"\`。这不是 bug，而是 Vue 有意为之的设计：**数据是同步的，DOM 更新是异步的**。

### 1.2 如果同步更新会怎样

假设每次 \`count.value++\` 都同步触发 patch，那么下面这段代码：

\`\`\`ts
function update(): void {
  count.value++          // 若同步：patch 一次
  count.value++          // 若同步：patch 一次
  count.value++          // 若同步：patch 一次
  loading.value = true   // 若同步：再 patch 一次
}
\`\`\`

一次用户操作就会产生 4 次完整的组件 patch。而在浏览器里，patch 只是改 DOM 对象，真正昂贵的是随后的 **style → layout → paint**；更糟的是，如果中间有代码读取 \`offsetHeight\` 之类的布局信息，浏览器会被强制提前布局（layout thrashing）。

| 方案 | 同一 tick 内改 3 次的行为 | 代价 |
|------|--------------------------|------|
| 完全同步渲染 | patch 3 次，DOM 立刻可见 | 重复 patch、强制布局、掉帧 |
| 每次改动一个微任务 | patch 3 次（微任务也排队） | 仍然重复 |
| **一个队列 + 一次 flush** | **合并成 1 次 patch** | 数据与视图之间有微任务级延迟 |

Vue 选择第三种：数据变化只是"通知依赖"（\`trigger\`），把"重新渲染"这件事包装成一个 job 丢进队列，再由一个异步任务统一消费队列。

### 1.3 关键设计：一个组件 = 一个 job

job 的粒度是**组件实例**，不是"某条数据"。所以不管你改了 \`count\` 还是 \`count2\`，只要命中的是同一个组件的渲染 effect，队列里就只有一个 job——这才是"只渲染一次"的真正原因，而不是简单的"防抖"。

\`\`\`ts
// 极简版的 trigger -> scheduler 链路
type SchedulerJob = (() => void) & { id?: number; active?: boolean }

let activeEffect: ReactiveEffect | undefined

function trigger(target: object, key: PropertyKey): void {
  const dep = targetMap.get(target)?.get(key)
  dep?.forEach((effect) => {
    if (effect === activeEffect) return // 避免自触发
    // 组件渲染 effect 的 scheduler 指向 queueJob
    effect.scheduler ? effect.scheduler() : effect.run()
  })
}

// 组件挂载时为渲染 effect 绑定调度器
const job: SchedulerJob = () => instance.update()
effect.scheduler = () => queueJob(job)
\`\`\`

**取舍**：批量更新换来了性能，代价是"数据与 DOM 不再同步"，需要额外的 \`nextTick\` 来建立时序。Vue 没有把这个延迟藏起来，而是显式地暴露成一个 API。React 18 的自动批处理（automatic batching）思路一致，同样把更新收敛到一个微任务里。

---

## 二、调度器实现：job queue 与 flushJobs

Vue 3.4+ 的调度器（\`packages/runtime-core/src/scheduler.ts\`）包含三个队列：**主队列**（组件更新）、**pre 队列**（\`watch\` 的 \`flush: 'pre'\`、\`onVnodeBeforeUpdate\` 相关回调）、**post 队列**（\`flush: 'post'\`、\`nextTick\` 回调、Teleport/Suspense 的收尾工作）。

### 2.1 queueJob：入队、去重、有序插入

\`\`\`ts
// 简化版，保留核心语义
const queue: SchedulerJob[] = []
let flushIndex = 0

function queueJob(job: SchedulerJob): void {
  // 去重：同一个 job 在一个 flush 周期内只入队一次
  if (
    !queue.length ||
    !queue.includes(
      job,
      isFlushing && job.allowRecurse ? flushIndex + 1 : flushIndex
    )
  ) {
    if (job.id == null) {
      queue.push(job) // 无 id 的匿名 job 直接放队尾
    } else {
      // 按 id 二分查找插入位置
      queue.splice(findInsertionIndex(job.id), 0, job)
    }
    queueFlush()
  }
}
\`\`\`

三个要点：

1. **去重靠 \`includes\`**：同一个组件实例的 job 是同一个函数引用（\`instance.update\` 的包装），所以能在队列里被识别出来。
2. **\`findInsertionIndex\` 二分插入**：保持队列按 \`job.id\`（即组件 \`uid\`）升序，避免每次 flush 前整体排序。
3. **\`queueFlush()\` 只排一次微任务**：用 \`isFlushPending\` 之类的标志位确保一个 tick 只安排一次 flush，而不是每次入队都 \`Promise.then\`。

### 2.2 为什么必须按 uid 排序

\`uid\` 在组件实例创建时自增，**父组件总是先于子组件创建**，所以"uid 升序"约等于"父先于子"。这一点不是美观问题，而是正确性问题：

- 父组件更新时可能因为 \`v-if\` 把子组件卸载掉，如果子组件的 job 先执行，就会去 patch 一个已经在父组件 patch 中被置为卸载状态的子树；
- 子组件的 props 来自父组件，父先更新才能保证子执行时读到的 props 是新值；
- 递归组件、动态组件、\`<KeepAlive>\` 场景下队列顺序错乱会直接触发 "Maximum recursive updates" 告警。

### 2.3 flushJobs：消费队列、清空、兜底递归

\`\`\`ts
let isFlushPending = false
let isFlushing = false
let currentFlushPromise: Promise<void> | null = null

function queueFlush(): void {
  if (!isFlushPending) {
    isFlushPending = true
    // Vue 自己不用 nextTick 排 flush，直接 then 一个微任务
    currentFlushPromise = resolvedPromise.then(flushJobs)
  }
}

function flushJobs(seen?: CountMap): void {
  isFlushPending = false
  isFlushing = true

  try {
    // 1) 主队列：按 uid 升序执行，父先于子
    for (flushIndex = 0; flushIndex < queue.length; flushIndex++) {
      const job = queue[flushIndex]
      if (job && job.active !== false) {
        job() // 组件 job 内部就是 instance.update()
      }
    }
  } finally {
    // 2) 清空并重置游标，防止内存泄漏与状态残留
    flushIndex = 0
    queue.length = 0

    // 3) post 队列：此时整棵 DOM 已 patch 完成
    flushPostFlushCbs(seen)

    isFlushing = false
    currentFlushPromise = null

    // 4) 兜底：flush 期间又有新 job 进来（典型：post 回调里改数据）
    if (queue.length || pendingPostFlushCbs.length) {
      flushJobs(seen)
    }
  }
}
\`\`\`

几个容易被追问的细节：

| 细节 | 原因 |
|------|------|
| 用 \`for\` 而不是 \`forEach\` | job 执行时可能再 \`queueJob\`，队列变长，\`for\` 能"边遍历边消费" |
| 判断 \`job.active !== false\` | 组件已卸载时 job 被置为 inactive，跳过可避免操作废弃实例 |
| \`finally\` 里清空队列 | 即使某个 job 抛错，也不能让队列脏数据留在下一次 flush |
| dev 环境统计 \`seen\` | 同一 job 执行超过 100 次会告警 "Maximum recursive updates exceeded"，是死循环保护 |
| 末尾再调一次 \`flushJobs\` | 保证"flush 过程中产生的新任务"也能在同一次刷新窗口内收尾 |

**取舍**：pre 队列在组件 patch 前执行，能拿到旧 DOM（适合在更新前记录滚动位置）；post 队列在 DOM 更新后执行，能拿到新 DOM（\`nextTick\` 回调就属于这一批）。Vue 用两段式队列换来了"既可预测、又足够灵活"的副作用时序，但也意味着 \`watch\` 的 \`flush\` 选项不能乱用，否则会出现"watch 拿到的是上一次的值"这类问题。

---

## 三、nextTick 与微任务

### 3.1 nextTick 的完整实现

Vue 3 的 \`nextTick\` 短到可以整段背下来（\`packages/runtime-core/src/scheduler.ts\`）：

\`\`\`ts
const resolvedPromise = Promise.resolve() as Promise<unknown>
let currentFlushPromise: Promise<void> | null = null

export function nextTick<T = void, R = void>(
  this: T,
  fn?: (this: T) => R
): Promise<R> {
  // 若正在排队 flush，就复用它对应的 promise；否则用已 resolve 的空 promise
  const p = currentFlushPromise || resolvedPromise
  return fn ? p.then(this ? fn.bind(this) : fn) : p
}
\`\`\`

关键就一句：**\`nextTick\` 就是 \`Promise.then\` 的一层薄封装**。它不创建定时器，不做轮询，也不依赖 \`MutationObserver\`。

- \`currentFlushPromise\` 非空时（本轮 flush 已被安排但尚未完成），\`then\` 回调排在 \`flushJobs\` 之后，所以 DOM 一定是新的；
- \`currentFlushPromise\` 为空时（还没安排 flush，或 flush 已完成），回调排在已 resolve 的 promise 后面，也就是**本轮微任务队列的末尾**，此时如果 DOM 已经更新过，读到的同样是最新值。

### 3.2 为什么微任务是最优解

浏览器事件循环的一次迭代大致是：执行一个宏任务 → 清空微任务队列 → **style / layout / paint** → 可能进入下一个宏任务。

\`\`\`
┌─ 宏任务：click handler ────────────────────────┐
│  count.value++  →  queueJob  →  Promise.then   │
└────────────────────────────────────────────────┘
        ↓ 当前宏任务结束
┌─ 微任务队列 ───────────────────────────────────┐
│  flushJobs()  →  patch 真实 DOM                │
│  nextTick 回调 →  读 DOM（已更新）             │
└────────────────────────────────────────────────┘
        ↓ 微任务清空后
┌─ 渲染 ────────────────────────────────────────┐
│  一次 style / layout / paint，用户看不到旧帧   │
└────────────────────────────────────────────────┘
\`\`\`

由此得出两条面试可以直接说的结论：

1. **DOM 更新与 nextTick 回调都发生在浏览器绘制之前**，用户不会看到"数据已变、界面未变"的中间帧；
2. **同一 tick 的多次数据变更被合并成一次 patch、一次绘制**，这正是异步更新队列的性能收益。

### 3.3 Vue2 的降级链路与 Vue3 的取舍

Vue 2 为了兼容 IE9+ 没有 \`Promise\` 的环境，写了一套 \`timerFunc\` 降级：

\`\`\`js
// Vue2 src/core/util/next-tick.js（简化）
let timerFunc

if (typeof Promise !== 'undefined' && isNative(Promise)) {
  const p = Promise.resolve()
  timerFunc = () => {
    p.then(flushCallbacks)
    if (isIOS) setTimeout(noop) // 兼容 iOS 的怪异行为
  }
  isUsingMicroTask = true
} else if (typeof MutationObserver !== 'undefined' && isNative(MutationObserver)) {
  // 通过文本节点的变更触发微任务
  let counter = 1
  const observer = new MutationObserver(flushCallbacks)
  const textNode = document.createTextNode(String(counter))
  observer.observe(textNode, { characterData: true })
  timerFunc = () => {
    counter = (counter + 1) % 2
    textNode.data = String(counter)
  }
  isUsingMicroTask = true
} else if (typeof setImmediate !== 'undefined') {
  timerFunc = () => setImmediate(flushCallbacks) // 仅 IE10+ / Node
} else {
  timerFunc = () => setTimeout(flushCallbacks, 0)
  // 最后兜底，非微任务，会有 4ms clamp 与掉帧风险
}
\`\`\`

| 降级层级 | 任务类型 | Vue3 是否保留 |
|----------|----------|--------------|
| \`Promise.then\` | 微任务 | ✅ 唯一实现 |
| \`MutationObserver\` | 微任务 | ❌ 已删除 |
| \`setImmediate\` | 宏任务（仅 IE/Node） | ❌ 已删除 |
| \`setTimeout(0)\` | 宏任务 | ❌ 已删除 |

Vue 3 只留 \`Promise.then\` 的理由很直接：

- Vue 3 的浏览器基线是支持原生 ES2015+ 的现代浏览器，**不支持 IE11**，\`Promise\` 是必选项而非可选项；
- Vue 3 自身大量使用 \`async/await\`，删掉降级分支能显著减少运行时代码；
- \`MutationObserver\` 方案本身是 hack（靠改文本节点内容触发回调），语义晦涩、额外依赖 DOM，还有 iOS WebView 的兼容坑；
- 宏任务兜底会让"DOM 更新"和"用户看到"之间隔一次渲染，体验上会出现闪烁，不是正常路径。

**取舍**：单一实现换来了更小、更可预测的运行时；代价是 Vue 3 彻底放弃了需要 polyfill 的老环境。这也是当年"Vue 3 不适合老项目"争议的技术根源之一。

---

## 四、源码级：nextTick 为什么返回 Promise

### 4.1 两种用法，同一个 promise

\`\`\`ts
import { nextTick, getCurrentInstance, ref } from 'vue'

const list = ref<string[]>([])
const listEl = ref<HTMLElement | null>(null)

// 用法一：回调式（Vue2 风格，this 会被绑定到当前实例）
const instance = getCurrentInstance()
instance?.proxy?.$nextTick(function (this: any) {
  console.log(this) // 组件代理对象
  console.log(listEl.value?.offsetHeight)
})

// 用法二：Promise 式（推荐，可 await、可链式）
async function addItem(): Promise<void> {
  list.value.push('新条目')
  await nextTick()
  listEl.value?.scrollTo({ top: listEl.value.scrollHeight })
}
\`\`\`

\`nextTick(fn)\` 的返回值是 \`p.then(fn)\` 的结果，所以它**永远是一个 Promise**，即使你不传回调：

\`\`\`ts
const p = nextTick()          // Promise<void>，在 flush 之后 resolve
await p
const v = await nextTick(() => 42) // Promise<number>，resolve 值为回调返回值
\`\`\`

这意味着两层语义：

| 调用方式 | 语义 | 何时继续 |
|----------|------|----------|
| \`nextTick()\` | 等待"当前这一轮待执行的 DOM 更新"完成 | flush 完成后 |
| \`nextTick(cb)\` | 同上，且回调在 flush 之后被调用，返回值作为 promise 结果 | 回调执行后 |
| \`await nextTick()\` 两次 | 第一次等本轮 flush，第二次等"下一次可能的 flush" | 各自本轮末尾 |

### 4.2 回调一定排在渲染之后吗

这是最容易被追问出破绽的地方。准确的说法是：**\`nextTick\` 保证"回调执行时，调用它的那一刻已经安排的 flush 已经跑完"，但不保证之后新产生的更新也完成。**

\`\`\`ts
// ✅ 正确顺序：先改数据（触发 queueFlush），再登记回调
count.value++
nextTick(() => {
  console.log(el.value?.textContent) // 新值
})

// ❌ 错误顺序：回调先挂到已 resolve 的 promise 上，flush 排在它后面
nextTick(() => {
  console.log(el.value?.textContent) // 旧值 "0"
})
count.value++ // 这里才 queueFlush，flushJobs 被排在上面的回调之后
\`\`\`

原因很简单：\`nextTick\` 只是往当前 promise 上挂 \`then\`。调用时若 \`currentFlushPromise\` 还是 \`null\`，它拿到的是已 resolve 的 \`resolvedPromise\`，回调立刻进入微任务队列；随后 \`count.value++\` 才 \`queueFlush()\` 注册 \`flushJobs\`，自然排在回调后面。

顺带说明一个常见误区：\`const p = nextTick(); count.value++; await p\` 这种写法**能**读到新 DOM，是因为 \`await\` 挂 \`then\` 的时机晚于 \`queueFlush()\`。这属于依赖实现细节的巧合，不要当成契约使用。同理，如果回调里又改了数据，需要再 \`await nextTick()\` 一次。

实际写业务代码时的稳妥姿势：

\`\`\`ts
async function safeRead(): Promise<void> {
  // 不要依赖"await 之后 DOM 必然更新"，而是在同一次 await 里读完
  count.value++
  await nextTick()
  const height = listEl.value?.clientHeight ?? 0
  // 若这里又改了数据，后面的读取要再等一次
  if (height > 500) {
    visible.value = true
    await nextTick()
    // 现在 visible 相关的 DOM 也生效了
  }
}
\`\`\`

### 4.3 flush 结束时的 \`currentFlushPromise = null\`

\`flushJobs\` 在 \`finally\` 里把 \`currentFlushPromise\` 置空，有一个容易被忽略的副作用：

- flush 结束后再调用 \`nextTick()\`，拿到的是已 resolve 的 \`resolvedPromise\`。因为 flush 已经跑完，DOM 已是最新，所以语义依然正确；
- 但此刻 \`currentFlushPromise\` 已被置空，**下一次 flush 会重新创建一条 promise 链**。如果再用回调式写法先 \`nextTick(cb)\` 再改数据，\`cb\` 会排在新 flush 之前——这就是上一节那个"读旧 DOM"陷阱的根源。所以推荐把"改数据 + await nextTick + 读 DOM"写在同一个函数里，而不是拆成两处各自 \`nextTick\`。

---

## 五、实战场景

### 5.1 DOM 更新后读尺寸、算滚动

最常见的诉求：列表追加一条后滚到底部，或者根据渲染后的高度决定是否显示"展开更多"。

\`\`\`ts
import { nextTick, ref } from 'vue'

const messages = ref<string[]>([])
const scroller = ref<HTMLElement | null>(null)

async function appendMessage(text: string): Promise<void> {
  messages.value.push(text)
  await nextTick() // 等本组件的 patch 完成

  const el = scroller.value
  if (!el) return

  // 此时 offsetHeight / scrollHeight 已是新值
  el.scrollTop = el.scrollHeight - el.clientHeight
}
\`\`\`

注意三个坑：

- \`scrollTop = scrollHeight\` 只能贴近底部，精确到底部要减去 \`clientHeight\`；
- 如果内部有图片、字体等**异步资源**撑开高度，\`nextTick\` 拿到的高度仍然不是最终值，需要配合 \`ResizeObserver\` 或图片 \`onload\`；
- 如果元素被 \`v-show="false"\` / \`display: none\` 隐藏，\`clientHeight\` 恒为 0，这与 \`nextTick\` 无关，是布局本身的限制。

### 5.2 配合 Transition 做动画

\`<Transition>\` 的进入动画依赖"元素先插入 DOM，再在下一帧加上 \`.v-enter-active\` 类"。手写这类逻辑时，\`nextTick\` 正好卡在"已插入 DOM、尚未绘制"的位置。

\`\`\`vue
<script setup lang="ts">
import { nextTick, ref } from 'vue'

const visible = ref(false)
const panel = ref<HTMLElement | null>(null)

async function open(): Promise<void> {
  visible.value = true
  await nextTick() // DOM 已插入，但还未 paint

  // 给一个初始态，随后移除，形成过渡起点
  const el = panel.value
  if (!el) return
  el.style.opacity = '0'
  el.style.transform = 'translateY(8px)'

  requestAnimationFrame(() => {
    el.style.transition = 'opacity .2s, transform .2s'
    el.style.opacity = '1'
    el.style.transform = 'translateY(0)'
  })
}
<\/script>
\`\`\`

为什么不是"\`await nextTick()\` 之后直接改样式"？因为元素刚插入时样式还没被计算过，浏览器可能把"初始态 + 目标态"合并成一次样式计算，导致过渡不触发。**要把"设置初始态"和"设置目标态"分到两个不同的绘制帧**，所以外层用 \`nextTick\`（等 DOM 存在），内层用 \`requestAnimationFrame\`（等一帧）。如果直接用 \`<Transition>\`，这个流程由组件内部封装好了，不需要自己写。

### 5.3 第三方库初始化（ECharts / 富文本 / 地图）

这类库都要求"容器已挂载且可测量尺寸"。

\`\`\`ts
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import * as echarts from 'echarts'

const chartRef = ref<HTMLDivElement | null>(null)
let chart: echarts.ECharts | null = null

onMounted(async () => {
  await nextTick() // 保证 ref 已指向真实元素，且父级布局已生效
  if (!chartRef.value) return

  chart = echarts.init(chartRef.value)
  chart.setOption({ /* ... */ })
})

onBeforeUnmount(() => {
  chart?.dispose() // 必须手动销毁，否则 canvas 与事件监听会泄漏
  chart = null
})
\`\`\`

实践中的补充：

- \`onMounted\` 默认就在 DOM 挂载后执行，**大多数情况下不需要 \`nextTick\`**；它真正有用的是"在 \`onMounted\` 里又改了数据、随后需要重新测量"的场景；
- 容器在 \`v-if\` 切换后重新创建时，必须等下一次 \`nextTick\` 才能 \`init\`；
- 容器尺寸会变化（侧边栏折叠、窗口 resize）时用 \`ResizeObserver\` + \`chart.resize()\`，不要靠 \`nextTick\`。

### 5.4 单元测试里 await nextTick

用 Vitest + \`@vue/test-utils\` 时，DOM 断言必须让调度器跑完：

\`\`\`ts
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import Counter from './Counter.vue'

it('点击后计数与 DOM 同步更新', async () => {
  const wrapper = mount(Counter)

  await wrapper.get('button').trigger('click') // trigger 内部已 await nextTick
  expect(wrapper.get('[data-test="count"]').text()).toBe('1')

  // 直接改组件内部状态时，需要手动等待
  wrapper.vm.count += 1
  await nextTick()
  expect(wrapper.get('[data-test="count"]').text()).toBe('2')
})
\`\`\`

如果被测代码里有 \`async\` 请求（\`fetch\` / \`axios\`），单个 \`nextTick\` 不够，因为 promise 链可能跨多轮微任务，这时用 \`flushPromises()\` 或者连续 \`await nextTick()\`。

### 5.5 什么时候不需要 nextTick

| 场景 | 是否需要 | 原因 |
|------|----------|------|
| \`onMounted\` 首次读 DOM | 不需要 | 挂载钩子本身在 patch 之后 |
| \`watch(..., { flush: 'post' })\` | 不需要 | post 队列在 DOM 更新后执行 |
| \`updated\` 钩子 | 不需要 | 已在本次 patch 完成后 |
| \`setup\` 里同步改数据后读 DOM | 需要 | 首次渲染尚未发生 |
| 事件回调里改数据后读 DOM | 需要 | patch 被推迟到微任务 |
| 依赖异步资源（图片/字体）的尺寸 | 需要更多手段 | \`nextTick\` 无法覆盖异步加载 |

---

## 六、常见面试追问

### 6.1 nextTick 是宏任务还是微任务？

**微任务**。Vue 3 的实现是 \`Promise.resolve().then(...)\`，\`nextTick\` 只是在这条 promise 链上挂了一个 \`then\`，回调进入的是当前宏任务结束后的微任务队列。它不会让出渲染，也不会被 \`setTimeout\` 的 4ms 最小延迟拖慢。

更准确的说法是：**nextTick 不是"一种任务"，而是"一个 promise 的 then"**——严格讲它没有自己的任务，只是复用 flush 所用的微任务。

### 6.2 为什么不用 setTimeout(fn, 0)？

| 维度 | \`Promise.then\`（微任务） | \`setTimeout(fn, 0)\`（宏任务） |
|------|--------------------------|-------------------------------|
| 执行时机 | 当前宏任务结束后立即 | 下一轮宏任务，需等待渲染与调度 |
| 是否在绘制前 | 是 | 否，可能已经绘制过一次 |
| 延迟精度 | 无最小延迟 | 嵌套 5 层后强制 ≥ 4ms |
| 顺序可控性 | 与 flush 共用同一条 promise 链 | 受其他宏任务（I/O、用户事件）插队影响 |
| 视觉表现 | 用户看不到旧帧 | 可能出现"数据已变、界面未变"的闪烁 |

用 \`setTimeout\` 会让"DOM 更新"和"读到新 DOM"之间多出一帧，滚动、动画、图表这类场景会明显抖动；同时定时器回调顺序受浏览器调度影响，不可预测。

### 6.3 nextTick 和 setTimeout 0 的本质区别？

一句话概括：**nextTick 排在本次渲染之前，setTimeout 0 排在本次渲染之后**。前者与 Vue 的 flush 共享同一条微任务链，能保证"flush 先于回调"；后者是独立宏任务，只能保证"未来某个时刻"，不保证 Vue 是否已经 flush。因此 \`setTimeout\` 也能"碰巧"读到新 DOM，但语义上没有保证，属于错误用法。

### 6.4 Vue 的更新是同步还是异步？

要拆成两半回答：

- **数据读取是同步的**：\`count.value++\` 之后立刻读 \`count.value\` 就是新值；
- **DOM 更新是异步的**：赋值只触发 \`trigger\` → \`queueJob\`，真正的 patch 在微任务里的 \`flushJobs\` 中执行；
- **因此**：\`watch\` 的回调（默认 \`flush: 'pre'\`）也在这个异步窗口里被调度，\`watchEffect\` 同理。

### 6.5 多个 nextTick 回调的执行顺序？

它们都挂在同一个 promise（或 \`currentFlushPromise\`）的 \`then\` 上，遵循标准 promise 语义：**按注册顺序执行**；如果某个回调返回 promise，链式等待会插入更多微任务层级。所以：

\`\`\`ts
nextTick(() => console.log('A'))
nextTick(() => console.log('B'))
Promise.resolve().then(() => console.log('C'))
// 输出顺序：A → B → C（A、B 先注册）
\`\`\`

注意这个顺序只在"当前没有待执行的 flush、且 nextTick 使用同一个 resolvedPromise"时成立；如果 \`currentFlushPromise\` 非空，A、B 会排在该 promise 之后、C 之前仍然成立，但相对于 flush 的顺序就要具体分析。

### 6.6 nextTick 能保证第三方异步加载后的 DOM 吗？

**不能**。\`nextTick\` 只覆盖 Vue 自己的调度队列。图片、字体、\`async\` 组件（\`defineAsyncComponent\`）、接口数据导致的二次渲染，都在 Vue 调度之外。需要针对性地用 \`onload\`、\`ResizeObserver\`、\`watch\` + \`flush: 'post'\` 等手段补足。

---

## 面试可讲点

### 1. 为什么改完数据立刻读 DOM 还是旧值？

- **问题**：同一个 tick 内多次修改状态，如果每次都同步 patch，会重复渲染并触发 layout thrashing。
- **方案**：数据变更只做 \`trigger\`，把组件渲染包装成 job 入队去重，由一次微任务 \`flushJobs\` 统一 patch，所有更新合并成一次绘制。
- **取舍**：换来批量更新的性能，代价是"数据同步、视图异步"，必须用 \`nextTick\` 显式等待，否则读到旧 DOM。

### 2. 调度器怎么保证更新正确且不重复？

- **问题**：一个 tick 内可能对同一组件触发多次更新，父子组件之间还存在依赖顺序。
- **方案**：\`queue\` 中按 job 引用去重（一个组件一个 job），按 \`uid\` 二分插入排序保证父先于子，\`flushJobs\` 用游标 for 循环消费队列，末尾兜底递归处理新任务。
- **取舍**：\`uid\` 排序把执行顺序绑定在组件创建顺序上，简单可靠但不是严格的拓扑排序；遇到异步组件、Teleport 等场景仍要靠 \`active\` 标记和递归保护兜底。

### 3. nextTick 到底做了什么？

- **问题**：开发者需要一个"在 DOM 更新之后"的钩子。
- **方案**：\`nextTick(fn)\` 返回 \`(currentFlushPromise || resolvedPromise).then(fn)\`，复用 flush 的 promise，因此回调必然排在本次 patch 之后；不传回调时返回 promise 供 \`await\`。
- **取舍**：只保证"此刻已入队的 flush 已完成"，不保证未来的更新；回调里再改数据需要再次 \`await\`，语义边界需要在团队里讲清楚。

### 4. 为什么 Vue3 去掉了 MutationObserver / setImmediate / setTimeout 降级？

- **问题**：Vue2 时代要兼容 IE9+，没有 Promise 时必须退化成宏任务。
- **方案**：Vue3 基线不支持 IE11，\`Promise\` 成为硬依赖，只保留 \`Promise.then\`，删除 \`timerFunc\` 的全部降级分支。
- **取舍**：运行时更小、时序更确定；代价是彻底告别需要 polyfill 的老浏览器，这也是老项目升级 Vue3 的主要阻力之一。

### 5. 实战中该怎么用才不出错？

- **问题**：nextTick 用错位置会出现"读到 0 高度""图表容器未挂载""测试偶发失败"。
- **方案**：把"改数据 → \`await nextTick()\` → 读 DOM/初始化第三方库"写在同一个函数里；首次挂载用 \`onMounted\`（无需 nextTick），DOM 更新后副作用用 \`watch(..., { flush: 'post' })\`，异步资源尺寸用 \`ResizeObserver\`。
- **取舍**：集中式写法可读性好但会让函数变长；拆分到多个 \`nextTick\` 则时序难以保证，需要额外的注释与测试覆盖。

---

> **更新日志**
> - 2026-12-09: 首次发布，覆盖异步更新队列、调度器实现、nextTick 微任务本质、源码实现与实战场景


`;export{n as default};
