const n=`---
title: "组合式 API 完全指南：ref/reactive/computed/watch 与生命周期"
category: "Vue"
tags: ["vue3", "composition-api", "ref", "reactive", "watch", "setup"]
difficulty: "中等"
---

# 组合式 API 完全指南：ref/reactive/computed/watch 与生命周期

> **本文目标**：把 Composition API 的核心 API 讲成一个可落地的体系：为什么这样设计、每个 API 的精确语义、常见坑与选型依据，全部配可运行代码。  
> **面试定位**：Vue3 岗位的必考模块，面试官通常从"ref 和 reactive 怎么选"切入，逐步追问到响应式原理、生命周期时机与逻辑复用。

---

## 目录

1. [Options API 与 Composition API 的取舍](#一optionsapi与compositionapi的取舍)
2. [响应式基础：ref 与 reactive](#二响应式基础ref与reactive)
3. [派生与侦听：computed 与 watch](#三派生与侦听computed与watch)
4. [生命周期对照与 setup 的执行时机](#四生命周期对照与setup的执行时机)
5. [逻辑复用实战：从 mixin 到 composable](#五逻辑复用实战从mixin到composable)
6. [面试可讲点](#面试可讲点)

---

## 一、Options API 与 Composition API 的取舍

### 1.1 问题：Options API 在复杂组件里会"散架"

Options API 用**选项类型**给代码分房间：数据放 \`data\`，方法放 \`methods\`，派生值放 \`computed\`，副作用放 \`watch\`，生命周期放钩子。组件小的时候很整齐，但一个业务模块的代码会被拆到 5 个地方：

\`\`\`javascript
// Options API：一个"搜索列表"功能被拆散在四个选项里
export default {
  data() {
    return { keyword: '', list: [], page: 1, loading: false };
  },
  computed: {
    isEmpty() { return !this.loading && this.list.length === 0; },
  },
  watch: {
    keyword() { this.page = 1; this.fetchList(); },
    page() { this.fetchList(); },
  },
  mounted() { this.fetchList(); },
  methods: {
    async fetchList() {
      this.loading = true;
      try {
        this.list = await api.search(this.keyword, this.page);
      } finally {
        this.loading = false;
      }
    },
  },
};
\`\`\`

问题有三个：

1. **逻辑分散**：改一个功能要在 4 个选项间来回跳，组件超过 300 行后维护成本陡增。
2. **复用只能靠 mixin**：\`this\` 上的隐式依赖导致命名冲突、数据来源不明（第五章展开）。
3. **类型推断弱**：\`this\` 的类型是 Vue 对选项做类型体操推导出来的，泛型、联合类型、复杂返回值经常退化为 \`any\`。

### 1.2 机制：把"选项"换成"函数"

Composition API 的入口是 \`setup\`（或 \`<script setup>\`），它本质上是一个**在组件实例创建前执行的普通函数**，返回值暴露给模板：

\`\`\`vue
<!-- Composition API：同一功能的代码聚在一起 -->
<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue';

const keyword = ref('');
const list = ref<string[]>([]);
const page = ref(1);
const loading = ref(false);

const isEmpty = computed(() => !loading.value && list.value.length === 0);

async function fetchList() {
  loading.value = true;
  try {
    list.value = await api.search(keyword.value, page.value);
  } finally {
    loading.value = false;
  }
}

// 关键词变化时才重置页码，页码变化时才请求，职责边界清晰
watch(keyword, () => { page.value = 1; });
watch(page, fetchList);
onMounted(fetchList);
<\/script>
\`\`\`

关键点在于这些 API 都是**普通函数**，因此它们可以被抽到 \`.ts\` 文件里组合、可以被条件调用、可以被 TypeScript 完整推导。这是"组合式"三个字的实质：不是换了写法，而是把"组件能力"从 \`this\` 上解耦成了可组合的函数。

### 1.3 取舍：不是二选一，而是场景匹配

| 维度 | Options API | Composition API |
|------|-------------|-----------------|
| 逻辑组织 | 按选项类型分块 | 按业务功能聚合 |
| 逻辑复用 | mixin（隐式、易冲突） | composable（显式、可组合） |
| TypeScript | 依赖 \`this\` 推导，较弱 | 原生推导，友好 |
| 上手成本 | 低，模板化明显 | 需理解响应式与生命周期注册 |
| 适合场景 | 展示型小组件、老项目 | 中大型组件、复杂业务、逻辑复用 |

实践建议：新组件一律 \`<script setup lang="ts">\`；团队约定"一个 composable 一个文件、显式 return 对象、不返回 \`this\` 风格的大对象"；老项目不必强行重写，先在需要复用的逻辑上引入 composable。

---

## 二、响应式基础：ref 与 reactive

### 2.1 问题：为什么必须有 ref 和 \`.value\`

Vue3 用 \`Proxy\` 实现响应式，而 **Proxy 只能代理对象**。\`number\`、\`string\`、\`boolean\` 这类基本值没有属性访问、也没有引用，对它们做任何拦截都无从下手——"变量被重新赋值"这个动作在 JavaScript 层面无法被监听。

Vue 的解法很直接：把基本值**装箱**成一个对象 \`{ value }\`，对这个对象做代理。所以 \`ref\` 不是"多此一举的包装"，而是让基本值获得可拦截的 \`get\`/\`set\` 的唯一办法。

### 2.2 机制：依赖收集发生在 \`.value\` 上

\`ref()\` 返回一个 \`RefImpl\` 实例（简化如下），追踪与触发都绑定在 \`value\` 存取器上：

\`\`\`typescript
class RefImpl<T> {
  private _value: T;
  public dep: Set<Effect> = new Set();

  constructor(value: T) {
    // 对象类型的值会顺手用 reactive 包一层，实现深层响应
    this._value = isObject(value) ? reactive(value) : value;
  }

  get value() {
    trackRefValue(this);        // 读取时收集依赖
    return this._value;
  }

  set value(newVal: T) {
    if (hasChanged(newVal, this._value)) {
      this._value = isObject(newVal) ? reactive(newVal) : newVal;
      triggerRefValue(this);    // 变更时触发依赖
    }
  }
}
\`\`\`

由此得到两个必须记住的结论：

- **必须通过 \`.value\` 读写**，因为拦截点就在存取器上；Vue 的模板编译和 \`reactive\` 对象的 \`get\` 里会帮你 \`unref\`，所以模板里可以省略。
- **ref 装对象时也能深层响应**：\`useUser().profile.name = 'x'\` 会触发更新，因为对象值被 \`reactive\` 包裹了。

\`\`\`vue
<script setup lang="ts">
import { ref } from 'vue';

const count = ref(0);
const user = ref({ name: 'Ada', tags: [] as string[] });

function addTag(tag: string) {
  user.value.tags.push(tag); // ✅ 深层响应，模板会更新
}

function reset() {
  count.value = 0; // ✅ 必须走 .value
  // count = 10;   // ❌ 只是把局部绑定指向新数字，原 ref 不受影响
}
<\/script>
\`\`\`

### 2.3 reactive：能用，但有三个硬性限制

\`reactive(obj)\` 返回对象的 Proxy，对嵌套对象**惰性代理**（访问到才代理），因此性能优于 Vue2 的初始化递归。它有三个限制：

\`\`\`typescript
import { reactive } from 'vue';

// 限制 1：只能传对象/数组/Map/Set，基本值无效
// reactive(0) // ❌ 返回 0，不是响应式

// 限制 2：整体替换会丢失响应性（模板仍持有旧的 Proxy 引用）
let state = reactive({ count: 0 });
// state = reactive({ count: 1 }) // ❌ 视图不再更新

// 限制 3：解构会丢响应性（取出来的是当时的普通值）
const { count } = state; // ❌ count 是 number，不再追踪
\`\`\`

保留响应性的正确解构方式是 \`toRef\` / \`toRefs\`：

\`\`\`typescript
import { reactive, toRef, toRefs } from 'vue';

const form = reactive({ username: '', age: 0 });

// toRef：单个 key 生成一个"转发器"，读写都回到源对象
const age = toRef(form, 'age');
age.value = 18; // 等价于 form.age = 18

// toRefs：对所有 key 批量生成，适合整体解构给模板/子逻辑
const { username, age: ageRef } = toRefs(form);
username.value = 'ada';
ageRef.value = 20;
\`\`\`

\`\`\`vue
<script setup lang="ts">
import { toRef } from 'vue';

// 高频用法：解构 props，既保留响应又能写（谨慎）
const props = defineProps<{ title: string }>();
const title = toRef(props, 'title');
<\/script>
\`\`\`

\`toRef\` 生成的 \`ObjectRefImpl\` 本质是 \`get() { return source[key] }\` / \`set(v) { source[key] = v }\` 的转发，所以它**没有独立状态、不会产生额外依赖源**，写回会直接修改源对象。

### 2.4 shallowRef / shallowReactive：只要"整体替换"的响应性

\`shallowRef\` 只把 ref 自身当作响应式边界，不对 \`value\` 内部做深层代理；\`shallowReactive\` 同理，只代理第一层属性。

\`\`\`typescript
import { shallowRef, shallowReactive, triggerRef } from 'vue';
import type { ECharts } from 'echarts';

// 场景 1：一棵很大、且只整体替换的树（如接口返回的全量配置）
const tree = shallowRef({ deep: { n: 0 } });

tree.value = { deep: { n: 1 } }; // ✅ 整体替换，触发更新
tree.value.deep.n++;             // ❌ 深层修改不触发
triggerRef(tree);                // ✅ 确实要改深层时，手动触发

// 场景 2：只关心第一层字段变化
const config = shallowReactive({ theme: 'dark', nested: { size: 12 } });
config.theme = 'light';    // ✅ 第一层，触发
config.nested.size = 14;   // ❌ 嵌套层，不触发

// 场景 3：第三方实例（ECharts / 地图），不应被 Proxy 包住
const chart = shallowRef<ECharts | null>(null);
\`\`\`

适用判断标准：**数据只整体替换 → shallowRef；数据要被深度修改 → ref/reactive**。前者能省掉大量 Proxy 创建与依赖追踪，是大型列表、只读配置、图表实例的常用优化手段。

### 2.5 自动解包规则：模板与 JS 是两套规则

这是面试中最容易翻车的细节，规则可以压缩成三句话：

1. **模板里只有顶层 ref 自动解包**，\`{{ count }}\` 等价于 \`count.value\`。
2. **\`reactive\` 对象的属性如果是 ref，访问时自动解包**；但数组、\`Map\`/\`Set\` 的元素**不会**解包。
3. **JS 代码里任何地方都不会自动解包**，必须手写 \`.value\`。

\`\`\`vue
<script setup lang="ts">
import { ref, reactive } from 'vue';

const count = ref(10);
const state = reactive({ count });      // 属性是 ref
const list = [ref(1), ref(2)];          // 数组元素是 ref
const map = reactive(new Map([['a', ref(1)]]));
<\/script>

<template>
  <p>{{ count }}</p>        <!-- 10：顶层解包 -->
  <p>{{ state.count }}</p>  <!-- 10：reactive 属性解包 -->
  <p>{{ list[0] }}</p>      <!-- RefImpl 对象：数组元素不解包 -->
  <p>{{ map.get('a') }}</p> <!-- RefImpl 对象：集合元素不解包 -->
</template>
\`\`\`

### 2.6 取舍：默认 ref，reactive 只用于"字段集合"

| 需求 | 推荐 | 理由 |
|------|------|------|
| 单个值 / 需要整体替换 / 需要跨函数传递 | \`ref\` | 语义统一，不会因解构或替换丢响应性 |
| 一组紧密相关的表单字段 | \`reactive\` | 少写 \`.value\`，字段聚合清晰 |
| 只整体替换的大对象、第三方实例 | \`shallowRef\` | 跳过深层代理，性能更好 |
| 解构 \`props\` 或 \`reactive\` | \`toRef\` / \`toRefs\` | 保留与源的响应式连接 |

工程上最省心的约定是：**全项目统一用 ref，只有在表单对象这一类"字段集合"上用 reactive，并且禁止解构和整体替换**。统一风格带来的可读性收益，远大于少写几个 \`.value\`。

---

## 三、派生与侦听：computed 与 watch

### 3.1 问题：算出一个值，还是做一件事

这三个 API 常被混用，判断标准只有一条：**你要的是"值"还是"副作用"**。

- 需要从现有状态推导出一个值（过滤、拼接、统计）→ \`computed\`
- 需要在状态变化时执行动作（请求、打点、写缓存、操作 DOM）→ \`watch\` / \`watchEffect\`
- 在 \`computed\` 里发请求、在 \`watch\` 里维护派生状态，是两类典型反模式。

### 3.2 computed：带缓存的惰性派生

\`computed\` 内部是一个特殊的 effect，带有 \`dirty\` 标记与缓存值：依赖未变化时重复读取直接返回缓存，**不会重新计算**；依赖变化时只把 effect 标记为脏，等下一次被读取才重新求值。这带来两个特性：**有缓存**、**惰性求值**（没被模板或代码用到就不会算）。

默认是只读的，需要双向绑定时用 \`get\`/\`set\`：

\`\`\`typescript
import { ref, computed } from 'vue';

const firstName = ref('Ada');
const lastName = ref('Lovelace');

const fullName = computed({
  get: () => \`\${firstName.value} \${lastName.value}\`,
  set: (val: string) => {
    const [first, ...rest] = val.split(' ');
    firstName.value = first;
    lastName.value = rest.join(' ');
  },
});

fullName.value = 'Alan Turing'; // 写会自动拆回两个源 ref
\`\`\`

两个约束：**不要在 getter 里做副作用**（缓存会让执行次数不可预期，且可能在渲染期间触发状态变更）；**不要依赖非响应式数据**（如普通变量、\`Date.now()\`，不会触发重算）。

### 3.3 watch：显式声明源，能拿到旧值

\`watch(source, cb, options)\` 的源可以是 ref、getter 函数、reactive 对象或它们的数组；回调参数是 \`(newVal, oldVal, onCleanup)\`。选项中最关键的是 \`deep\`、\`immediate\`、\`flush\`。

\`\`\`typescript
import { ref, watch } from 'vue';

const keyword = ref('');
const results = ref<string[]>([]);
const error = ref<unknown>(null);

watch(
  keyword,
  async (kw, _old, onCleanup) => {
    const controller = new AbortController();
    onCleanup(() => controller.abort()); // 新一次触发前，取消上一次请求

    if (!kw.trim()) {
      results.value = [];
      return;
    }
    try {
      const res = await fetch(\`/api/search?q=\${encodeURIComponent(kw)}\`, {
        signal: controller.signal,
      });
      results.value = await res.json();
    } catch (e) {
      if ((e as Error).name !== 'AbortError') error.value = e;
    }
  },
  { flush: 'post' } // 组件更新后再执行，回调里可安全读取最新 DOM
);
\`\`\`

几个高频坑：

- **旧值陷阱**：侦听对象/数组时，新旧值是同一个引用，回调里打印看起来"没变"。需要对比时自己快照，如 \`watch(() => ({ ...form }), cb, { deep: true })\`。
- **\`deep\` 不是万能**：侦听 reactive 对象默认就是深度侦听；侦听 ref 装的对象才需要显式 \`deep: true\`。深度侦听大对象开销显著，能用 getter 精确到字段就别开 deep。
- **\`flush\` 的时机**：默认 \`'pre'\`（组件更新前）；要读更新后的 DOM 用 \`'post'\`；\`'sync'\` 同步触发，容易引发重复渲染，只在特殊场景使用。

### 3.4 watchEffect：自动收集依赖，没有旧值

\`watchEffect\` 会**立即执行一次**，并在同步执行过程中自动把所有读取过的响应式数据收集为依赖；返回值是停止函数。

\`\`\`typescript
import { watchEffect, ref } from 'vue';

type User = { id: number; name: string };

const userId = ref(1);
const user = ref<User | null>(null);
const loading = ref(false);

const stop = watchEffect((onCleanup) => {
  loading.value = true;
  const controller = new AbortController();
  onCleanup(() => controller.abort());

  // 这里读到的 userId.value 会被自动收集为依赖
  fetch(\`/api/users/\${userId.value}\`, { signal: controller.signal })
    .then((res) => res.json() as Promise<User>)
    .then((data) => (user.value = data))
    .catch((e) => {
      if ((e as Error).name !== 'AbortError') throw e;
    })
    .finally(() => (loading.value = false));
});

// 组件卸载或手动调用时停止
// stop();
\`\`\`

它的优势是"少写依赖数组"，代价是**依赖隐式**：条件分支会让依赖集合随运行时而变化，\`await\` 之后的读取不会被收集（只收集同步阶段）。因此需要精确控制依赖、需要旧值、需要 \`immediate\` 或 \`flush\` 配置时，优先 \`watch\`。

### 3.5 取舍：一张选型表

| 需求 | 选择 | 原因 |
|------|------|------|
| 过滤/拼接/统计，模板直接使用 | \`computed\` | 有缓存、声明式、不会重复计算 |
| 需要旧值 / 竞态清理 / 异步请求 | \`watch\` | 显式源 + \`onCleanup\` + \`flush\` 控制 |
| 简单副作用，依赖即所用 | \`watchEffect\` | 自动收集，代码最短 |
| 首次执行且要区分新旧值 | \`watch\` + \`immediate\` | \`watchEffect\` 拿不到旧值 |

一句话总结：**能用 computed 表达的派生状态，绝不用 watch 去"同步"**——后者会引入两次状态写入和一次多余渲染。

---

## 四、生命周期对照与 setup 的执行时机

### 4.1 问题：setup 到底在哪个阶段跑

很多人把 \`setup\` 当成 \`created\` 的替代，这并不准确。\`setup\` 的执行时机是：**组件实例已创建、\`props\` 已解析、\`attrs\`/\`slots\`/\`emit\` 都可用，但 \`data\`、\`methods\`、\`computed\` 尚未初始化**，因此它早于 \`beforeCreate\`。

\`\`\`typescript
// setup 的签名：拿不到 this，只能通过参数访问实例能力
setup(props, { attrs, slots, emit, expose }) {
  // 此处访问 this 是 undefined（<script setup> 中同样不要用 this）
}
\`\`\`

\`watch\` / \`computed\` / \`ref\` 这些 API 不依赖 \`this\`，所以能在 \`setup\` 中直接使用；而 Options API 的 \`beforeCreate\`/\`created\` 在 \`setup\` 返回之后才被调用，此时 \`data\` 才挂到实例上。

### 4.2 机制：钩子注册依赖"当前实例"

\`onMounted\` 等钩子函数的实现，是把回调推进 \`currentInstance\` 的生命周期队列。这意味着它必须**在 \`setup\` 同步执行阶段被调用**，否则拿不到当前实例：

\`\`\`typescript
import { onMounted, onUnmounted, ref } from 'vue';

const el = ref<HTMLDivElement | null>(null);
let timer: number | undefined;

onMounted(() => {
  // 此时 DOM 已挂载，模板 ref 可用
  timer = window.setInterval(() => console.log(el.value?.offsetHeight), 1000);
});

onUnmounted(() => {
  window.clearInterval(timer); // 清理副作用，避免内存泄漏
});

// ❌ 反例：await 之后 currentInstance 已被清空，会警告 "no active component instance"
// async function bootstrap() {
//   await loadConfig();
//   onMounted(() => {});
// }
\`\`\`

### 4.3 Vue2 与 Vue3 钩子对照表

| Vue2（Options API） | Vue3（Composition API） | 执行时机 |
|---------------------|--------------------------|----------|
| \`beforeCreate\` | \`setup()\` | 实例创建后、选项初始化前 |
| \`created\` | \`setup()\` | 选项初始化完成、未挂载 |
| \`beforeMount\` | \`onBeforeMount\` | 首次渲染前 |
| \`mounted\` | \`onMounted\` | DOM 挂载完成（可访问 DOM） |
| \`beforeUpdate\` | \`onBeforeUpdate\` | 数据变化、DOM 更新前 |
| \`updated\` | \`onUpdated\` | DOM 更新完成 |
| \`beforeDestroy\` | \`onBeforeUnmount\` | 卸载前（清理定时器/监听器） |
| \`destroyed\` | \`onUnmounted\` | 卸载完成 |
| \`activated\` / \`deactivated\` | \`onActivated\` / \`onDeactivated\` | keep-alive 缓存激活/停用 |
| \`errorCaptured\` | \`onErrorCaptured\` | 捕获后代组件错误 |
| —（仅调试） | \`onRenderTracked\` / \`onRenderTriggered\` | 渲染依赖追踪（开发环境） |

挂载与卸载的**跨组件顺序**也需要记住：

\`\`\`
挂载：父 setup → 子 setup → 子 onMounted → 父 onMounted
卸载：父 onBeforeUnmount → 子 onBeforeUnmount → 子 onUnmounted → 父 onUnmounted
\`\`\`

### 4.4 代码：把钩子放在相关逻辑旁边

组合式 API 的钩子可以写在 composable 内部，注册时会自动绑定到调用它的组件实例，这正是"逻辑聚合"的体现：

\`\`\`typescript
// composables/useInterval.ts
import { onMounted, onUnmounted } from 'vue';

export function useInterval(callback: () => void, delay = 1000) {
  let timer: number | undefined;
  onMounted(() => { timer = window.setInterval(callback, delay); });
  onUnmounted(() => { window.clearInterval(timer); });
}
\`\`\`

### 4.5 取舍

- **钩子就近放置**：与相关状态、方法写在一起，而不是全部堆在文件底部；阅读时一个功能的完整生命周期在一屏内。
- **注册时机是硬约束**：只能同步调用，不要放进条件分支、\`setTimeout\` 或 \`await\` 之后；确实需要延迟，应等到实例恢复方案（或将逻辑移出 setup）。
- **SSR 差异**：\`onMounted\` 在服务端不会执行，依赖 DOM 的操作要放在钩子里并做好空值判断；数据请求更适合放在 \`setup\` 顶层配合 \`Suspense\`，或使用 \`onServerPrefetch\`。

---

## 五、逻辑复用实战：从 mixin 到 composable

### 5.1 问题：mixin 的四个结构性缺陷

下面是一个典型的 Vue2 鼠标位置 mixin：

\`\`\`javascript
// mouseMixin.js
export const mouseMixin = {
  data() {
    return { x: 0, y: 0 };
  },
  mounted() {
    window.addEventListener('mousemove', this.handleMouseMove);
  },
  beforeDestroy() {
    window.removeEventListener('mousemove', this.handleMouseMove);
  },
  methods: {
    handleMouseMove(e) {
      this.x = e.pageX;
      this.y = e.pageY;
    },
  },
};
\`\`\`

组件里只要写 \`mixins: [mouseMixin]\`，模板就能用 \`x\`、\`y\`。看似方便，但存在四个问题：

1. **来源不明**：模板里的 \`x\`/\`y\` 凭空出现，阅读代码无法判断来自哪个 mixin，需要全局搜索。
2. **命名冲突**：两个 mixin 都有 \`x\` 或 \`handleMouseMove\` 时，后者静默覆盖前者，没有报错；而生命周期钩子却会全部合并执行，容易出现"数据被覆盖、副作用被叠加"的诡异现象。
3. **隐式依赖 \`this\`**：mixin 里的方法调用 \`this.someComponentMethod\` 时，必须假设宿主组件存在该方法，耦合无法通过类型检查发现。
4. **无法传参、无法组合**：想让监听节流 200ms，只能再写一个 mixin 或在组件里重写；两个功能都依赖 mixin 时，无法表达"A 的输出喂给 B"。

### 5.2 重构成 composable

Composition API 的做法是把逻辑写成一个**函数**，状态在函数内部创建，生命周期在函数内部注册，返回值由调用方显式接收：

\`\`\`typescript
// composables/useMouse.ts
import { ref, onMounted, onUnmounted } from 'vue';

export function useMouse() {
  const x = ref(0);
  const y = ref(0);

  function update(event: MouseEvent) {
    x.value = event.pageX;
    y.value = event.pageY;
  }

  onMounted(() => window.addEventListener('mousemove', update));
  onUnmounted(() => window.removeEventListener('mousemove', update));

  return { x, y };
}
\`\`\`

\`\`\`vue
<!-- MouseTracker.vue -->
<script setup lang="ts">
import { useMouse } from '@/composables/useMouse';

const { x, y } = useMouse();          // 来源清晰：import 可见
const { x: panelX, y: panelY } = useMouse(); // 可重命名，两个实例互不干扰
<\/script>

<template>
  <p>光标：{{ x }} / {{ y }}</p>
  <p>面板坐标：{{ panelX }} / {{ panelY }}</p>
</template>
\`\`\`

对比 mixin，四个问题逐一消失：来源由 \`import\` 显式可见；命名由调用方解构时决定，重名不再冲突；没有 \`this\`，依赖通过闭包与参数显式传入；每个调用产生**独立的一份状态**，不会互相污染。

### 5.3 组合与传参：一个带清理的请求封装

composable 真正的价值在于"可嵌套组合"。下面的 \`useRequest\` 自己管理 loading/error 与竞态取消，并可在组件卸载时自动中止：

\`\`\`typescript
// composables/useRequest.ts
import { ref, onUnmounted } from 'vue';

export function useRequest<T>(fetcher: (signal: AbortSignal) => Promise<T>) {
  const data = ref<T | null>(null);
  const loading = ref(false);
  const error = ref<unknown>(null);
  let controller: AbortController | null = null;

  async function run() {
    controller?.abort();                 // 取消上一次未完成的请求
    controller = new AbortController();
    loading.value = true;
    error.value = null;
    try {
      data.value = await fetcher(controller.signal);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') error.value = e;
    } finally {
      loading.value = false;
    }
  }

  onUnmounted(() => controller?.abort()); // 生命周期钩子写在 composable 内部
  return { data, loading, error, run };
}
\`\`\`

\`\`\`typescript
// 在组件中使用
import { useRequest } from '@/composables/useRequest';

type User = { id: number; name: string };

const { data: users, loading, error, run } = useRequest((signal) =>
  fetch('/api/users', { signal }).then((r) => r.json() as Promise<User[]>)
);

run(); // 手动触发；也可以配合 watch 或 onMounted
\`\`\`

### 5.4 取舍：composable 不是零成本

| 维度 | mixin | composable |
|------|-------|------------|
| 数据来源 | 隐式，靠搜索 | 显式 \`import\` 与返回值 |
| 命名冲突 | 静默覆盖 | 解构时自行命名 |
| 传参与配置 | 不支持 | 普通函数参数 |
| 状态隔离 | 合并进同一实例 | 每次调用独立 |
| 类型支持 | 弱 | 完整推导 |

代价与约束同样明确：

- **必须在 \`setup\` 同步阶段调用**：内部依赖 \`onMounted\` 等钩子；若要脱离组件使用，需把生命周期部分拆出去。
- **状态默认不共享**：两次 \`useMouse()\` 是两份状态。需要共享时，把 \`ref\` 提到模块作用域（单例）或交给 Pinia，否则会误以为在"同步"。
- **清理责任在作者**：事件监听、定时器、请求取消都要在 \`onUnmounted\` 中显式处理，mixin 时代被框架合并的钩子不再自动兜底。

---

## 面试可讲点

**1. 为什么 ref 需要 \`.value\`，不能直接让基本类型响应式？**
→ 方案：\`Proxy\` 只能代理对象，基本值没有可拦截的属性访问；\`ref\` 把值装进 \`{ value }\`，在 \`RefImpl\` 的 \`get/set\` 存取器上做 \`track/trigger\`，因此读写都必须走 \`.value\`；模板与 \`reactive\` 属性访问时由框架自动 \`unref\`。
→ 取舍：换来统一的响应式入口与完整类型推断，代价是 JS 中的冗余；对象值会自动用 \`reactive\` 包裹以获得深层响应，而大对象只整体替换时应改用 \`shallowRef\` 省掉深层代理。

**2. ref 与 reactive 如何选型？**
→ 方案：默认 \`ref\`，需要整体替换、跨函数传递、统一风格时都更稳；一组紧密相关的表单字段用 \`reactive\`；解构时用 \`toRef\`/\`toRefs\` 保留连接。
→ 取舍：\`reactive\` 少写 \`.value\`，但整体替换与解构都会丢响应性，且不能装基本值；\`ref\` 略啰嗦但语义稳定、可安全解构。二者混用会让"哪些需要 \`.value\`"变成团队负担，统一约定比性能差异更重要。

**3. computed、watch、watchEffect 的边界是什么？**
→ 方案：派生数据用 \`computed\`（\`dirty\` 标记 + 缓存 + 惰性求值）；需要旧值、异步竞态清理、\`deep/immediate/flush\` 配置时用 \`watch\`；简单副作用且依赖即所用时用 \`watchEffect\`（立即执行、自动收集、无旧值）。
→ 取舍：\`computed\` 有缓存但不能放副作用；\`watch\` 精确可控但要显式维护依赖；\`watchEffect\` 代码最短，但依赖隐式、条件分支会改变依赖集合、\`await\` 之后的读取不被收集。

**4. setup 与 beforeCreate 谁先执行？为什么 setup 里没有 this？**
→ 方案：\`setup\` 在实例创建后、选项初始化前执行，早于 \`beforeCreate\`；此时 \`props\`、\`attrs\`、\`slots\`、\`emit\` 可用，\`data\`/\`methods\`/\`computed\` 尚未挂载，所以 \`this\` 为 \`undefined\`；钩子依赖 \`getCurrentInstance\`，必须同步注册，\`await\` 之后注册会丢失实例。
→ 取舍：用 composable 取代 \`this\` 共享状态，逻辑聚合、TS 友好；代价是钩子注册时机受约束，SSR 下 \`onMounted\` 不执行。

**5. 组合式复用凭什么优于 mixin？**
→ 方案：composable 是普通函数，显式 \`import\` 与 \`return\`，可传参、可嵌套、每次调用状态独立，命名由调用方解构决定；mixin 则把状态合并进实例，同名覆盖、来源隐式、依赖 \`this\`。
→ 取舍：mixin 上手快、旧项目零成本；composable 需要作者自行清理事件与请求，且必须在 \`setup\` 同步调用；共享状态要么模块级单例，要么交给 Pinia，不能默认"多调几次就是同一份"。

**6. watch 侦听对象时新旧值为什么一样？**
→ 方案：侦听对象/数组时新旧值是同一引用，深度修改不会产生新对象，所以回调里两者恒等；需要差异对比时先用 getter 返回浅拷贝快照 \`() => ({ ...form })\`，再开 \`deep: true\`。
→ 取舍：快照能拿到旧值但会多一次浅拷贝开销；大对象可精确侦听具体字段（\`() => form.status\`）替代 \`deep\`，既省性能又不丢语义。
`;export{n as default};
