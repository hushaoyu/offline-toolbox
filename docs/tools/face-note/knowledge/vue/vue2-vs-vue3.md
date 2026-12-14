# Vue2 与 Vue3 的全面对比：从响应式到架构设计

> **本文目标**：深入对比 Vue2 和 Vue3 的核心差异，涵盖响应式原理、API 设计、性能优化、工程架构等多个维度。  
> **面试定位**：前端面试高频考点，考察对 Vue 框架演进的理解。

---

## 一、响应式原理：从 Object.defineProperty 到 Proxy

### 1.1 Vue2 的响应式实现

```javascript
// Vue2 响应式核心（简化版）
function defineReactive(obj, key, value) {
  const dep = new Dep();
  
  Object.defineProperty(obj, key, {
    enumerable: true,
    configurable: true,
    get() {
      if (Dep.target) {
        dep.depend();
      }
      return value;
    },
    set(newValue) {
      if (newValue !== value) {
        value = newValue;
        dep.notify();
      }
    }
  });
}

// Dep 类：管理依赖
class Dep {
  constructor() {
    this.subs = [];
  }
  
  depend() {
    if (Dep.target) {
      this.subs.push(Dep.target);
    }
  }
  
  notify() {
    this.subs.forEach(sub => sub.update());
  }
}

// Watcher 类：订阅者
class Watcher {
  constructor(vm, expOrFn, cb) {
    this.vm = vm;
    this.cb = cb;
    this.getter = parsePath(expOrFn);
    this.value = this.get();
  }
  
  get() {
    Dep.target = this;
    const value = this.getter.call(this.vm, this.vm);
    Dep.target = null;
    return value;
  }
  
  update() {
    const newValue = this.get();
    const oldValue = this.value;
    this.value = newValue;
    this.cb.call(this.vm, newValue, oldValue);
  }
}
```

### 1.2 Vue3 的响应式实现

```javascript
// Vue3 响应式核心（简化版）
const targetMap = new WeakMap();

function reactive(target) {
  return new Proxy(target, {
    get(target, key, receiver) {
      track(target, key);
      const result = Reflect.get(target, key, receiver);
      return isObject(result) ? reactive(result) : result;
    },
    set(target, key, value, receiver) {
      const oldValue = target[key];
      const result = Reflect.set(target, key, value, receiver);
      if (hasChanged(value, oldValue)) {
        trigger(target, key);
      }
      return result;
    },
    deleteProperty(target, key) {
      const hadKey = hasOwn(target, key);
      const result = Reflect.deleteProperty(target, key);
      if (hadKey) {
        trigger(target, key);
      }
      return result;
    }
  });
}

function track(target, key) {
  const effect = activeEffect;
  if (effect) {
    let depsMap = targetMap.get(target);
    if (!depsMap) {
      depsMap = new Map();
      targetMap.set(target, depsMap);
    }
    let deps = depsMap.get(key);
    if (!deps) {
      deps = new Set();
      depsMap.set(key, deps);
    }
    deps.add(effect);
    effect.deps.push(deps);
  }
}

function trigger(target, key) {
  const depsMap = targetMap.get(target);
  if (!depsMap) return;
  
  const effects = depsMap.get(key);
  if (effects) {
    effects.forEach(effect => {
      if (effect.options.scheduler) {
        effect.options.scheduler(effect);
      } else {
        effect();
      }
    });
  }
}
```

### 1.3 核心差异对比

| 维度 | Vue2 (Object.defineProperty) | Vue3 (Proxy) |
|------|------------------------------|--------------|
| **代理粒度** | 单个属性 | 整个对象 |
| **新增属性** | ❌ 无法检测 | ✅ 自动检测 |
| **删除属性** | ❌ 无法检测 | ✅ 通过 deleteProperty 拦截 |
| **数组操作** | ❌ 需重写方法 | ✅ 统一拦截 |
| **性能** | 初始化全量遍历 | 惰性代理，按需拦截 |
| **语法限制** | ES5 标准 | ES6 标准（需 polyfill） |
| **兼容性** | IE9+ | IE11+（需 Proxy polyfill） |

---

## 二、API 设计：Options API vs Composition API

### 2.1 Options API（Vue2）

```javascript
// Vue2 Options API
export default {
  // 数据
  data() {
    return {
      count: 0,
      name: 'Alice',
      todos: []
    };
  },
  
  // 计算属性
  computed: {
    doubleCount() {
      return this.count * 2;
    },
    completedTodos() {
      return this.todos.filter(t => t.completed);
    }
  },
  
  // 方法
  methods: {
    increment() {
      this.count++;
    },
    fetchTodos() {
      fetch('/api/todos')
        .then(res => res.json())
        .then(data => {
          this.todos = data;
        });
    }
  },
  
  // 生命周期
  mounted() {
    this.fetchTodos();
  },
  
  // 侦听器
  watch: {
    count(newVal, oldVal) {
      console.log(`count changed from ${oldVal} to ${newVal}`);
    }
  }
};
```

### 2.2 Composition API（Vue3）

```javascript
// Vue3 Composition API
import { ref, reactive, computed, onMounted, watch } from 'vue';

export default {
  setup() {
    // 数据
    const count = ref(0);
    const name = ref('Alice');
    const todos = reactive([]);
    
    // 计算属性
    const doubleCount = computed(() => count.value * 2);
    const completedTodos = computed(() => todos.filter(t => t.completed));
    
    // 方法
    const increment = () => {
      count.value++;
    };
    
    const fetchTodos = async () => {
      const response = await fetch('/api/todos');
      const data = await response.json();
      todos.length = 0;
      todos.push(...data);
    };
    
    // 生命周期
    onMounted(() => {
      fetchTodos();
    });
    
    // 侦听器
    watch(count, (newVal, oldVal) => {
      console.log(`count changed from ${oldVal} to ${newVal}`);
    });
    
    // 返回暴露给模板的属性
    return {
      count,
      name,
      todos,
      doubleCount,
      completedTodos,
      increment
    };
  }
};
```

### 2.3 Script setup 语法糖

```javascript
// Vue3 <script setup>（推荐）
<script setup>
import { ref, computed, onMounted, watch } from 'vue';

const count = ref(0);
const name = ref('Alice');
const todos = reactive([]);

const doubleCount = computed(() => count.value * 2);
const completedTodos = computed(() => todos.filter(t => t.completed));

const increment = () => {
  count.value++;
};

const fetchTodos = async () => {
  const response = await fetch('/api/todos');
  const data = await response.json();
  todos.length = 0;
  todos.push(...data);
};

onMounted(fetchTodos);

watch(count, (newVal, oldVal) => {
  console.log(`count changed from ${oldVal} to ${newVal}`);
});
</script>
```

### 2.4 API 设计对比

| 维度 | Options API | Composition API |
|------|------------|-----------------|
| **组织方式** | 按选项组织（data/computed/methods） | 按功能组织 |
| **代码复用** | Mixins | Composables |
| **类型推断** | 困难 | 原生支持 |
| **逻辑关注点** | 分散 | 集中 |
| **学习曲线** | 平缓 | 稍陡 |
| **灵活性** | 有限 | 高 |

---

## 三、性能优化：编译时优化与运行时优化

### 3.1 Vue2 的性能优化

```javascript
// Vue2 优化策略

// 1. 组件缓存
<keep-alive>
  <component :is="currentComponent" />
</keep-alive>

// 2. v-show vs v-if
// v-show 适合频繁切换
// v-if 适合条件很少变化

// 3. 列表渲染优化
<li v-for="item in list" :key="item.id">

// 4. 事件修饰符
<button @click.stop="handleClick">

// 5. 避免频繁更新
this.$nextTick(() => {
  // DOM 更新后执行
});
```

### 3.2 Vue3 的性能优化

#### 编译时优化（Compiler Optimization）

```javascript
// Vue3 编译器优化
// 静态提升（Static Hoisting）
// 静态节点和属性在编译时提升，避免每次渲染重新创建

// 示例：编译前
<div class="container">
  <span>Hello</span>
  {{ message }}
</div>

// 编译后（伪代码）
const _hoisted_1 = createVNode('div', { class: 'container' });
const _hoisted_2 = createVNode('span', null, 'Hello');

function render() {
  return (_hoisted_1, [_hoisted_2, createTextVNode(message)]);
}

// PatchFlags（补丁标志）
// 告诉运行时只更新必要的部分
// 如：PROPS、TEXT、CLASS、STYLE、FULL_PROPS

// 缓存事件处理函数
<button @click="handleClick">
// 编译为：withMemo(() => handleClick, [])
```

#### 运行时优化

```javascript
// Vue3 运行时优化

// 1. Fragment（碎片）
// 模板可以有多个根节点
<template>
  <div>Item 1</div>
  <div>Item 2</div>
</template>

// 2. Teleport（传送门）
<Teleport to="body">
  <Modal />
</Teleport>

// 3. Suspense（异步组件）
<Suspense>
  <template #default>
    <AsyncComponent />
  </template>
  <template #fallback>
    Loading...
  </template>
</Suspense>

// 4. 响应式优化
// shallowReactive：只代理第一层
const state = shallowReactive({
  nested: { count: 0 } // 不代理
});

// shallowRef：不自动解包嵌套对象
const data = shallowRef({ count: 0 });
data.value.count++; // ✅ 修改嵌套属性

// markRaw：跳过响应式转换
const rawObj = markRaw({ config: {} });
```

### 3.3 性能对比

| 优化项 | Vue2 | Vue3 |
|--------|------|------|
| **编译时优化** | 基本没有 | 静态提升、PatchFlags、缓存事件 |
| **Fragment** | 需要额外包裹 | 原生支持 |
| **响应式优化** | 全量递归 | 惰性代理、shallowReactive |
| **Diff 算法** | 全量对比 | 基于 PatchFlags 的定向更新 |
| **SSR** | 支持 | 改进的 SSR 流式渲染 |

---

## 四、工程架构：模块系统与打包优化

### 4.1 Vue2 的工程结构

```
src/
├── components/       # 组件
├── views/            # 页面
├── store/            # Vuex
│   ├── index.js
│   └── modules/
├── router/           # 路由
├── utils/            # 工具函数
├── api/              # API 请求
└── main.js           # 入口
```

### 4.2 Vue3 的工程结构

```
src/
├── components/       # 组件
├── views/            # 页面
├── stores/           # Pinia
│   └── user.js
├── router/           # 路由
├── utils/            # 工具函数
├── api/              # API 请求
├── composables/      # 组合式函数
│   ├── useCounter.js
│   └── useFetch.js
└── main.js           # 入口
```

### 4.3 打包优化对比

| 维度 | Vue2 | Vue3 |
|------|------|------|
| **Tree Shaking** | 有限支持 | 原生支持 |
| **按需导入** | 手动配置 | 自动 |
| **生产构建体积** | 较大 | 更小（摇树优化） |
| **ES Module** | 需要配置 | 默认支持 |
| **Webpack 版本** | Webpack 4 | Webpack 5 / Vite |

---

## 五、生命周期：钩子函数的变化

### 5.1 生命周期对比表

| Vue2 Options API | Vue3 Composition API | 说明 |
|------------------|----------------------|------|
| `beforeCreate` | `setup()` | 组件创建前 |
| `created` | `setup()` | 组件创建后 |
| `beforeMount` | `onBeforeMount` | 挂载前 |
| `mounted` | `onMounted` | 挂载后 |
| `beforeUpdate` | `onBeforeUpdate` | 更新前 |
| `updated` | `onUpdated` | 更新后 |
| `beforeDestroy` | `onBeforeUnmount` | 卸载前 |
| `destroyed` | `onUnmounted` | 卸载后 |
| `activated` | `onActivated` | keep-alive 激活 |
| `deactivated` | `onDeactivated` | keep-alive 停用 |
| `errorCaptured` | `onErrorCaptured` | 错误捕获 |
| - | `onRenderTracked` | 渲染追踪 |
| - | `onRenderTriggered` | 渲染触发 |

### 5.2 生命周期流程图

<svg viewBox="0 0 720 546" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Vue2 与 Vue3 生命周期对照时序图" style="width:100%;max-width:720px;height:auto;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">
  <defs>
    <marker id="v2Gray" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#666"/></marker>
    <marker id="v2Dot" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#999"/></marker>
  </defs>
  <rect x="135" y="20" width="150" height="36" rx="8" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="210" y="43" text-anchor="middle" font-size="13" font-weight="bold" fill="#34495e">Vue2</text>
  <rect x="375" y="20" width="150" height="36" rx="8" fill="#fff4e5" stroke="#f0ad4e"/>
  <text x="450" y="43" text-anchor="middle" font-size="13" font-weight="bold" fill="#c77c11">Vue3</text>
  <line x1="210" y1="56" x2="210" y2="76" stroke="#666" stroke-width="1.5" marker-end="url(#v2Gray)"/>
  <line x1="450" y1="56" x2="450" y2="103" stroke="#666" stroke-width="1.5" marker-end="url(#v2Gray)"/>
  <rect x="135" y="80" width="150" height="30" rx="8" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="210" y="99" text-anchor="middle" font-size="12" fill="#34495e">beforeCreate</text>
  <rect x="375" y="107" width="150" height="30" rx="8" fill="#fff4e5" stroke="#f0ad4e" stroke-width="2"/>
  <text x="450" y="126" text-anchor="middle" font-size="12" font-weight="bold" fill="#c77c11">setup()</text>
  <text x="605" y="126" text-anchor="middle" font-size="11" fill="#c77c11">替代 beforeCreate / created</text>
  <path d="M285 95 H330 V116 H371" fill="none" stroke="#999" stroke-width="1.2" stroke-dasharray="4 3" marker-end="url(#v2Dot)"/>
  <path d="M285 149 H330 V128 H371" fill="none" stroke="#999" stroke-width="1.2" stroke-dasharray="4 3" marker-end="url(#v2Dot)"/>
  <line x1="210" y1="110" x2="210" y2="130" stroke="#666" stroke-width="1.5" marker-end="url(#v2Gray)"/>
  <rect x="135" y="134" width="150" height="30" rx="8" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="210" y="153" text-anchor="middle" font-size="12" fill="#34495e">created</text>
  <line x1="210" y1="164" x2="210" y2="184" stroke="#666" stroke-width="1.5" marker-end="url(#v2Gray)"/>
  <rect x="135" y="188" width="150" height="30" rx="8" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="210" y="207" text-anchor="middle" font-size="12" fill="#34495e">beforeMount</text>
  <path d="M285 203 H371" fill="none" stroke="#999" stroke-width="1.2" stroke-dasharray="4 3" marker-end="url(#v2Dot)"/>
  <rect x="375" y="188" width="150" height="30" rx="8" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="450" y="207" text-anchor="middle" font-size="12" fill="#34495e">onBeforeMount</text>
  <line x1="210" y1="218" x2="210" y2="238" stroke="#666" stroke-width="1.5" marker-end="url(#v2Gray)"/>
  <line x1="450" y1="218" x2="450" y2="238" stroke="#666" stroke-width="1.5" marker-end="url(#v2Gray)"/>
  <rect x="135" y="242" width="150" height="30" rx="8" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="210" y="261" text-anchor="middle" font-size="12" fill="#34495e">mounted</text>
  <path d="M285 257 H371" fill="none" stroke="#999" stroke-width="1.2" stroke-dasharray="4 3" marker-end="url(#v2Dot)"/>
  <rect x="375" y="242" width="150" height="30" rx="8" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="450" y="261" text-anchor="middle" font-size="12" fill="#34495e">onMounted</text>
  <line x1="210" y1="272" x2="210" y2="292" stroke="#666" stroke-width="1.5" marker-end="url(#v2Gray)"/>
  <line x1="450" y1="272" x2="450" y2="292" stroke="#666" stroke-width="1.5" marker-end="url(#v2Gray)"/>
  <rect x="135" y="296" width="150" height="30" rx="8" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="210" y="315" text-anchor="middle" font-size="12" fill="#34495e">beforeUpdate</text>
  <path d="M285 311 H371" fill="none" stroke="#999" stroke-width="1.2" stroke-dasharray="4 3" marker-end="url(#v2Dot)"/>
  <rect x="375" y="296" width="150" height="30" rx="8" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="450" y="315" text-anchor="middle" font-size="12" fill="#34495e">onBeforeUpdate</text>
  <line x1="210" y1="326" x2="210" y2="346" stroke="#666" stroke-width="1.5" marker-end="url(#v2Gray)"/>
  <line x1="450" y1="326" x2="450" y2="346" stroke="#666" stroke-width="1.5" marker-end="url(#v2Gray)"/>
  <rect x="135" y="350" width="150" height="30" rx="8" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="210" y="369" text-anchor="middle" font-size="12" fill="#34495e">updated</text>
  <path d="M285 365 H371" fill="none" stroke="#999" stroke-width="1.2" stroke-dasharray="4 3" marker-end="url(#v2Dot)"/>
  <rect x="375" y="350" width="150" height="30" rx="8" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="450" y="369" text-anchor="middle" font-size="12" fill="#34495e">onUpdated</text>
  <line x1="210" y1="380" x2="210" y2="400" stroke="#666" stroke-width="1.5" marker-end="url(#v2Gray)"/>
  <line x1="450" y1="380" x2="450" y2="400" stroke="#666" stroke-width="1.5" marker-end="url(#v2Gray)"/>
  <rect x="135" y="404" width="150" height="30" rx="8" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="210" y="423" text-anchor="middle" font-size="12" fill="#34495e">beforeDestroy</text>
  <path d="M285 419 H371" fill="none" stroke="#999" stroke-width="1.2" stroke-dasharray="4 3" marker-end="url(#v2Dot)"/>
  <rect x="375" y="404" width="150" height="30" rx="8" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="450" y="423" text-anchor="middle" font-size="12" fill="#34495e">onBeforeUnmount</text>
  <line x1="210" y1="434" x2="210" y2="454" stroke="#666" stroke-width="1.5" marker-end="url(#v2Gray)"/>
  <line x1="450" y1="434" x2="450" y2="454" stroke="#666" stroke-width="1.5" marker-end="url(#v2Gray)"/>
  <rect x="135" y="458" width="150" height="30" rx="8" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="210" y="477" text-anchor="middle" font-size="12" fill="#34495e">destroyed</text>
  <path d="M285 473 H371" fill="none" stroke="#999" stroke-width="1.2" stroke-dasharray="4 3" marker-end="url(#v2Dot)"/>
  <rect x="375" y="458" width="150" height="30" rx="8" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="450" y="477" text-anchor="middle" font-size="12" fill="#34495e">onUnmounted</text>
  <text x="360" y="510" text-anchor="middle" font-size="12" fill="#777">Vue2 的 beforeCreate / created 在 Vue3 中合并为 setup()</text>
  <text x="360" y="528" text-anchor="middle" font-size="12" fill="#777">beforeDestroy / destroyed 更名为 onBeforeUnmount / onUnmounted</text>
</svg>

**看图要点**：左列 Vue2、右列 Vue3 均按执行顺序自上而下，灰色虚线是两列的对应关系——`beforeCreate` 与 `created` 在 Vue3 中合并进 `setup()`（橙色高亮），创建期逻辑从此集中在组合函数入口；其余钩子只是加 `on` 前缀改名，其中 `beforeDestroy / destroyed` 对应 `onBeforeUnmount / onUnmounted`，是最容易答错的一组命名。`activated`、`errorCaptured` 等钩子的变化规律相同，完整清单见 5.1 对照表。

---

## 六、状态管理：Vuex vs Pinia

### 6.1 Vuex（Vue2）

```javascript
// Vue2 Vuex
import Vue from 'vue';
import Vuex from 'vuex';

Vue.use(Vuex);

export default new Vuex.Store({
  state: {
    count: 0,
    user: null
  },
  
  mutations: {
    increment(state) {
      state.count++;
    },
    setUser(state, user) {
      state.user = user;
    }
  },
  
  actions: {
    async fetchUser({ commit }, userId) {
      const response = await fetch(`/api/users/${userId}`);
      const user = await response.json();
      commit('setUser', user);
    }
  },
  
  getters: {
    doubleCount(state) {
      return state.count * 2;
    }
  },
  
  modules: {
    todo: todoModule
  }
});

// 在组件中使用
this.$store.commit('increment');
this.$store.dispatch('fetchUser', 1);
this.$store.state.count;
this.$store.getters.doubleCount;
```

### 6.2 Pinia（Vue3）

```javascript
// Vue3 Pinia
import { defineStore } from 'pinia';
import { ref, computed } from 'vue';

export const useCounterStore = defineStore('counter', () => {
  // state
  const count = ref(0);
  const user = ref(null);
  
  // getters
  const doubleCount = computed(() => count.value * 2);
  
  // actions
  const increment = () => {
    count.value++;
  };
  
  const fetchUser = async (userId) => {
    const response = await fetch(`/api/users/${userId}`);
    const data = await response.json();
    user.value = data;
  };
  
  return {
    count,
    user,
    doubleCount,
    increment,
    fetchUser
  };
});

// 在组件中使用
import { useCounterStore } from '@/stores/counter';

const store = useCounterStore();
store.increment();
store.fetchUser(1);
store.count;
store.doubleCount;
```

### 6.3 Vuex vs Pinia

| 特性 | Vuex | Pinia |
|------|------|-------|
| **API 设计** | 复杂繁琐 | 简洁直观 |
| **TypeScript** | 需要额外配置 | 原生支持 |
| **代码组织** | 集中式 | 模块化 |
| **mutations** | 必需 | 不需要 |
| **异步操作** | 需要在 actions 中提交 mutations | actions 直接处理 |
| **热更新** | 需要配置 | 自动支持 |
| **模块系统** | 复杂 | 简单 |
| **插件系统** | 有限 | 灵活 |

---

## 七、模板语法：新特性与增强

### 7.1 v-model 改进

```html
<!-- Vue2 -->
<Child :value="model" @input="model = $event" />

<!-- Vue3 支持多个 v-model -->
<Child 
  v-model:name="userName" 
  v-model:age="userAge" 
/>
```

### 7.2 动态组件改进

```html
<!-- Vue2 -->
<component :is="currentComponent" />

<!-- Vue3 支持 Suspense -->
<Suspense>
  <template #default>
    <component :is="asyncComponent" />
  </template>
  <template #fallback>
    Loading...
  </template>
</Suspense>
```

### 7.3 事件处理改进

```html
<!-- Vue2 -->
<button @click="handleClick($event)">Click</button>

<!-- Vue3 支持事件修饰符组合 -->
<button @click.stop.prevent="handleClick">Click</button>
```

### 7.4 指令改进

```html
<!-- Vue3 v-bind 合并 -->
<div v-bind="attrs">

<!-- Vue3 v-on 合并 -->
<div v-on="handlers">

<!-- Vue3 v-for 支持解构 -->
<li v-for="{ id, name } in items" :key="id">
  {{ name }}
</li>
```

---

## 八、迁移指南：从 Vue2 到 Vue3 的最佳实践

### 8.1 迁移步骤

```
1. 安装 Vue3 和相关依赖
   npm install vue@3 @vue/compiler-sfc

2. 升级构建工具
   - Webpack 4 → Webpack 5（或使用 Vite）
   - Vue CLI 4 → Vue CLI 5

3. 使用 @vue/compat 兼容层
   - 渐进式迁移，逐步替换组件
   - 支持 Vue2 Options API 在 Vue3 中运行

4. 重构组件
   - 逐步将 Options API 迁移到 Composition API
   - 使用 <script setup> 语法糖

5. 替换状态管理
   - Vuex → Pinia

6. 更新路由
   - vue-router 3 → vue-router 4

7. 测试与验证
   - 单元测试
   - 集成测试
   - 手动验证
```

### 8.2 常见迁移问题

| 问题 | Vue2 | Vue3 |
|------|------|------|
| `this.$children` | 可用 | 废弃 |
| `this.$scopedSlots` | 可用 | 改为 `$slots` |
| `this.$listeners` | 可用 | 合并到 `$attrs` |
| `filter` | 支持 | 废弃（使用 computed） |
| `.sync` 修饰符 | 支持 | 废弃（使用 v-model） |
| `Vue.filter()` | 全局注册 | 废弃 |

### 8.3 迁移工具

```bash
# Vue 迁移构建工具
npx @vue/cli-service migrate

# Vue 代码转换工具
npx vue-codemod
```

---

## 九、面试视角：常见追问与回答层次

### 9.1 关键词速查

| 关键词 | 说明 | 面试指向 |
|--------|------|---------|
| **Object.defineProperty** | Vue2 响应式实现 | 基础概念 |
| **Proxy** | Vue3 响应式实现 | 核心概念 |
| **Options API** | Vue2 API 风格 | 基础概念 |
| **Composition API** | Vue3 API 风格 | 核心概念 |
| **Pinia** | Vue3 状态管理 | 工程实践 |
| **编译时优化** | Vue3 性能优化 | 深入理解 |
| **PatchFlags** | Vue3 Diff 优化 | 源码级理解 |

### 9.2 分层次回答范例

#### Q：Vue3 相比 Vue2 有哪些改进？

**合格回答（P5）**：
> Vue3 使用 Proxy 代替 Object.defineProperty 实现响应式，可以检测新增和删除属性。API 方面引入了 Composition API，按功能组织代码，便于复用。性能方面有编译时优化和运行时优化，打包体积更小。

**良好回答（P6）**：
> Vue3 的改进主要体现在三个方面：1）响应式系统从 Object.defineProperty 升级到 Proxy，解决了无法检测新增属性、删除属性和数组索引修改的问题；2）API 设计从 Options API 升级到 Composition API，按功能组织代码，使用 Composables 复用逻辑，更好地支持 TypeScript；3）性能优化包括编译时的静态提升和 PatchFlags，运行时的惰性代理和 Fragment 支持，还有 Pinia 替代 Vuex 作为状态管理。

**优秀回答（P6+/P7）**：
> Vue3 的核心改进可以从四个维度分析：首先是**响应式原理**的重构，Proxy 代理整个对象而非单个属性，实现了惰性代理（访问时才代理嵌套对象），性能更好且能检测新增/删除属性。其次是**API 设计**的演进，Composition API 解决了 Options API 的逻辑分散问题，`<script setup>` 语法糖进一步简化了代码。第三是**编译时优化**，Vue3 编译器通过静态提升、PatchFlags 和缓存事件处理函数大幅减少运行时开销，Diff 算法只更新必要的部分。第四是**工程化改进**，Pinia 替代 Vuex，更好的 TypeScript 支持，原生 ES Module 支持，以及与 Vite 的深度集成。迁移方面提供了 `@vue/compat` 兼容层，可以渐进式迁移。

#### Q：Composition API 相比 Options API 有什么优势？

**优秀回答**：
> Composition API 的优势主要体现在以下几点：1）**逻辑复用**：通过 Composables 函数复用逻辑，相比 Mixins 避免了命名冲突和隐式依赖；2）**逻辑组织**：按功能组织代码，相关逻辑集中在一起，便于维护；3）**类型推断**：原生支持 TypeScript，不需要额外配置；4）**灵活性**：可以在 setup 中使用条件逻辑，动态决定是否使用某个功能；5）**更好的 Tree Shaking**：Composition API 的函数可以被单独导入和使用，更容易被摇树优化。

#### Q：为什么 Vue3 的响应式性能更好？

**优秀回答**：
> Vue3 的响应式性能提升主要来自两个方面：1）**惰性代理**：Vue2 在初始化时递归遍历对象所有属性并添加 getter/setter，而 Vue3 只在访问属性时才创建代理，对于大型对象可以显著减少初始化时间；2）**Proxy 的优势**：Proxy 可以代理整个对象，不需要逐个属性劫持，新增和删除属性自动检测，不需要额外的 API；3）**编译时优化**：Vue3 编译器通过静态提升将不变的 VNode 提升到函数外部，避免每次渲染重新创建，通过 PatchFlags 告诉运行时只更新必要的部分，减少 Diff 开销。

---

## 十、总结与迁移建议

### 10.1 全面对比表

| 维度 | Vue2 | Vue3 |
|------|------|------|
| **响应式** | Object.defineProperty | Proxy |
| **API** | Options API | Composition API |
| **状态管理** | Vuex | Pinia |
| **模板** | 单一根节点 | 多根节点（Fragment） |
| **性能** | 运行时优化 | 编译时 + 运行时优化 |
| **TypeScript** | 支持有限 | 原生支持 |
| **打包体积** | 较大 | 更小 |
| **学习曲线** | 平缓 | 稍陡但更灵活 |

### 10.2 迁移决策建议

```
项目现状                          推荐方案
──────────────────────────────────────────────────────
新项目                            ✅ 直接使用 Vue3
小型项目（<50 组件）              ✅ 直接迁移到 Vue3
中型项目（50-200 组件）           ✅ 使用 @vue/compat 渐进迁移
大型项目（>200 组件）             ⚠️ 评估成本后决定
依赖大量 Vue2 插件                ⚠️ 等待插件更新或寻找替代方案
团队熟悉 Vue2                     ⚠️ 培训后逐步迁移
```

---

> **更新日志**
> - 2026-07-01: 从基础版升级为深度对比版本，增加响应式原理、性能优化、迁移指南和面试问答
> - 2026-12-14: 生命周期对照（5.2）升级为内嵌 SVG 左右两列时序图，橙色高亮 setup() 合并 beforeCreate/created 的差异
