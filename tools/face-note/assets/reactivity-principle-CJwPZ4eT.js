const e=`---
title: "Vue3 响应式原理：Proxy 代理、依赖收集与触发更新"
category: "Vue"
tags: ["reactivity", "proxy", "effect", "track", "trigger", "ref", "reactive"]
difficulty: "高"
---

# Vue3 响应式原理：Proxy 代理、依赖收集与触发更新

> **本文目标**：从 Vue3 源码层面，彻底讲清响应式系统的设计动机、Proxy 代理的工作机制、依赖收集与触发更新的完整链路。  
> **面试定位**：P6/P7+ 级前端岗位的核心考察点，区分"用过 Vue"和"理解 Vue"的关键分水岭。

---

## 目录

1. [从问题出发：为什么 Vue3 需要重写响应式？](#一从问题出发为什么-vue3-需要重写响应式)
2. [Proxy vs Object.defineProperty：设计思想的飞跃](#二proxy-vs-objectdefineproperty设计思想的飞跃)
3. [响应式核心：reactive 与 ref 的源码实现](#三响应式核心reactive-与-ref-的源码实现)
4. [依赖收集：track 的完整流程](#四依赖收集track-的完整流程)
5. [触发更新：trigger 的调度机制](#五触发更新trigger-的调度机制)
6. [computed 与 watch 的实现原理](#六computed-与-watch-的实现原理)
7. [面试视角：常见追问与回答层次](#七面试视角常见追问与回答层次)
8. [最佳实践：Do's and Don'ts](#八最佳实践-dos-and-donts)
9. [总结与知识图谱](#九总结与知识图谱)

---

## 一、从问题出发：为什么 Vue3 需要重写响应式？

### 1.1 Vue2 的响应式瓶颈

Vue2 使用 \`Object.defineProperty\` 实现响应式，存在以下核心问题：

\`\`\`javascript
// Vue2 的响应式（伪代码）
function defineReactive(obj, key, value) {
  const dep = new Dep();
  
  Object.defineProperty(obj, key, {
    get() {
      Dep.target && dep.add(Dep.target);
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
\`\`\`

**问题表现**：

| 场景 | 用户体验 |
|------|---------|
| 对象新增属性 | 无法检测，需手动调用 \`this.$set()\` |
| 对象删除属性 | 无法检测，需手动调用 \`this.$delete()\` |
| 数组索引修改 | \`arr[index] = value\` 无法检测 |
| 数组长度修改 | \`arr.length = 0\` 无法检测 |
| 性能开销 | 首次遍历对象所有属性，大对象初始化慢 |

### 1.2 Vue3 的设计目标

\`\`\`
Vue2 (Object.defineProperty)          Vue3 (Proxy)
─────────────────────────────────────────────────────
逐个属性劫持              →    代理整个对象
无法检测新增属性          →    自动检测所有属性变化
无法检测删除属性          →    自动检测属性删除
数组需特殊处理            →    数组与对象统一处理
初始化递归遍历            →    惰性代理（访问时才代理）
\`\`\`

---

## 二、Proxy vs Object.defineProperty：设计思想的飞跃

### 2.1 核心差异对比

| 维度 | Object.defineProperty | Proxy |
|------|----------------------|-------|
| **代理粒度** | 单个属性 | 整个对象 |
| **新增属性** | ❌ 无法检测 | ✅ 自动检测 |
| **删除属性** | ❌ 无法检测 | ✅ 通过 deleteProperty 拦截 |
| **数组操作** | ❌ 需重写方法 | ✅ 统一拦截 |
| **性能** | 初始化全量遍历 | 惰性代理，按需拦截 |
| **语法限制** | ES5 标准 | ES6 标准（需 polyfill） |

### 2.2 Vue2 的数组处理方案

Vue2 通过重写数组原型方法来实现响应式：

\`\`\`javascript
// Vue2 数组响应式（简化版）
const arrayProto = Array.prototype;
const arrayMethods = Object.create(arrayProto);

// 重写 7 个变异方法
['push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse'].forEach(method => {
  arrayMethods[method] = function(...args) {
    const result = arrayProto[method].apply(this, args);
    dep.notify(); // 触发更新
    return result;
  };
});
\`\`\`

**问题**：\`arr[0] = 1\` 和 \`arr.length = 0\` 仍然无法检测。

### 2.3 Proxy 的优势

\`\`\`javascript
// Vue3 的数组响应式（简化版）
const proxy = new Proxy(arr, {
  get(target, key, receiver) {
    track(target, key);
    const result = Reflect.get(target, key, receiver);
    return isObject(result) ? reactive(result) : result;
  },
  set(target, key, value, receiver) {
    const result = Reflect.set(target, key, value, receiver);
    trigger(target, key);
    return result;
  },
  deleteProperty(target, key) {
    const result = Reflect.deleteProperty(target, key);
    trigger(target, key);
    return result;
  }
});
\`\`\`

---

## 三、响应式核心：reactive 与 ref 的源码实现

### 3.1 reactive 函数完整流程

\`\`\`javascript
// packages/reactivity/src/reactive.ts

// WeakMap 存储响应式代理：target → proxy
const reactiveMap = new WeakMap();

export function reactive(target) {
  // 1. 非对象直接返回
  if (!isObject(target)) {
    return target;
  }
  
  // 2. 如果已经是响应式对象，直接返回
  if (target.__v_isReactive) {
    return target;
  }
  
  // 3. 检查缓存，避免重复创建
  const existingProxy = reactiveMap.get(target);
  if (existingProxy) {
    return existingProxy;
  }
  
  // 4. 创建 Proxy 代理
  const proxy = new Proxy(target, baseHandlers);
  
  // 5. 缓存并标记
  reactiveMap.set(target, proxy);
  def(target, '__v_isReactive', true);
  
  return proxy;
}
\`\`\`

### 3.2 baseHandlers：核心拦截器

\`\`\`javascript
// packages/reactivity/src/baseHandlers.ts

const baseHandlers = {
  get(target, key, receiver) {
    // 特殊处理：__v_isReactive 标记
    if (key === '__v_isReactive') {
      return true;
    }
    
    // 依赖收集
    track(target, key);
    
    // 获取值
    const result = Reflect.get(target, key, receiver);
    
    // 递归代理：访问嵌套对象时自动转为响应式
    if (isObject(result)) {
      return reactive(result);
    }
    
    return result;
  },
  
  set(target, key, value, receiver) {
    // 获取旧值
    const oldValue = target[key];
    
    // 设置新值
    const result = Reflect.set(target, key, value, receiver);
    
    // 如果值发生变化，触发更新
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
  },
  
  has(target, key) {
    track(target, key);
    return Reflect.has(target, key);
  },
  
  ownKeys(target) {
    track(target, ITERATE_KEY);
    return Reflect.ownKeys(target);
  }
};
\`\`\`

### 3.3 ref 的实现原理

\`\`\`javascript
// packages/reactivity/src/ref.ts

export function ref(value) {
  return createRef(value);
}

function createRef(rawValue) {
  // 如果已经是 ref，直接返回
  if (isRef(rawValue)) {
    return rawValue;
  }
  
  return new RefImpl(rawValue);
}

class RefImpl {
  private _value;
  private _rawValue;
  public dep = null;
  public readonly __v_isRef = true;
  
  constructor(value) {
    // 保存原始值和响应式值
    this._rawValue = value;
    // 如果是对象，转为 reactive
    this._value = convert(value);
  }
  
  get value() {
    // 依赖收集
    trackRefValue(this);
    return this._value;
  }
  
  set value(newVal) {
    // 比较新旧值
    if (hasChanged(newVal, this._rawValue)) {
      this._rawValue = newVal;
      this._value = convert(newVal);
      // 触发更新
      triggerRefValue(this);
    }
  }
}

function convert(value) {
  return isObject(value) ? reactive(value) : value;
}
\`\`\`

### 3.4 ref vs reactive 的区别

\`\`\`javascript
// ref：基本类型和对象都适用，需要 .value 访问
const count = ref(0);
count.value++; // ✅ 触发更新

const objRef = ref({ name: 'Alice' });
objRef.value.name = 'Bob'; // ✅ 触发更新（内部调用 reactive）

// reactive：仅适用于对象，直接访问
const state = reactive({ count: 0 });
state.count++; // ✅ 触发更新

// 解构赋值的差异
const { count } = reactive({ count: 0 });
count++; // ❌ 不会触发更新（失去响应式引用）

const { count } = { count: ref(0) };
count.value++; // ✅ 仍然可以触发更新
\`\`\`

---

## 四、依赖收集：track 的完整流程

### 4.1 数据结构设计

\`\`\`javascript
// packages/reactivity/src/effect.ts

// targetMap: WeakMap<target, Map<key, Set<effect>>>
// 三层结构：目标对象 → 属性名 → 副作用函数集合
const targetMap = new WeakMap();

export function track(target, key) {
  // 1. 如果没有 activeEffect，说明不在副作用函数中
  if (!activeEffect) {
    return;
  }
  
  // 2. 获取 target 对应的 depsMap
  let depsMap = targetMap.get(target);
  if (!depsMap) {
    depsMap = new Map();
    targetMap.set(target, depsMap);
  }
  
  // 3. 获取 key 对应的 effect 集合
  let dep = depsMap.get(key);
  if (!dep) {
    dep = new Set();
    depsMap.set(key, dep);
  }
  
  // 4. 将 activeEffect 添加到 dep 中
  if (!dep.has(activeEffect)) {
    dep.add(activeEffect);
    // 反向记录：effect 也记录自己依赖了哪些 dep
    activeEffect.deps.push(dep);
  }
}
\`\`\`

### 4.2 effect 函数：副作用的注册

\`\`\`javascript
// packages/reactivity/src/effect.ts

let activeEffect = null;
let effectStack = [];

export function effect(fn, options = {}) {
  // 1. 创建响应式 effect
  const effect = createReactiveEffect(fn, options);
  
  // 2. 如果不是 lazy，立即执行
  if (!options.lazy) {
    effect();
  }
  
  return effect;
}

function createReactiveEffect(fn, options) {
  const effect = function reactiveEffect() {
    // 1. 如果 effect 已经在栈中，跳过（防止无限递归）
    if (!effectStack.includes(effect)) {
      // 2. 清理旧依赖
      cleanup(effect);
      
      try {
        // 3. 设置 activeEffect
        activeEffect = effect;
        effectStack.push(effect);
        
        // 4. 执行副作用函数，触发依赖收集
        return fn();
      } finally {
        // 5. 恢复状态
        effectStack.pop();
        activeEffect = effectStack[effectStack.length - 1];
      }
    }
  };
  
  // 配置选项
  effect.deps = [];
  effect.options = options;
  
  return effect;
}

function cleanup(effect) {
  // 移除 effect 从所有依赖集合中
  const { deps } = effect;
  if (deps.length) {
    for (let i = 0; i < deps.length; i++) {
      deps[i].delete(effect);
    }
    deps.length = 0;
  }
}
\`\`\`

### 4.3 依赖收集示例

\`\`\`javascript
const state = reactive({ count: 0, name: 'Alice' });

effect(() => {
  console.log('count:', state.count);
});

effect(() => {
  console.log('name:', state.name);
});

// 依赖关系：
// targetMap: {
//   state: {
//     count: Set([effect1]),
//     name: Set([effect2])
//   }
// }
\`\`\`

---

## 五、触发更新：trigger 的调度机制

### 5.1 trigger 函数完整流程

\`\`\`javascript
// packages/reactivity/src/effect.ts

export function trigger(target, key) {
  // 1. 获取 target 对应的 depsMap
  const depsMap = targetMap.get(target);
  if (!depsMap) {
    return;
  }
  
  // 2. 获取 key 对应的 effects
  const effects = new Set();
  const computedRunners = new Set();
  
  if (key !== void 0) {
    addRunners(effects, computedRunners, depsMap.get(key));
  }
  
  // 3. 如果是数组，还需要触发 length 相关的更新
  if (isArray(target) && key === 'length') {
    depsMap.forEach((dep, key) => {
      if (key >= Number(newValue)) {
        addRunners(effects, computedRunners, dep);
      }
    });
  }
  
  // 4. 执行 computed effects（先更新计算属性）
  computedRunners.forEach(run);
  
  // 5. 执行普通 effects
  effects.forEach(run);
}

function addRunners(effects, computedRunners, deps) {
  if (!deps) {
    return;
  }
  
  deps.forEach(effect => {
    if (effect.options.computed) {
      computedRunners.add(effect);
    } else {
      effects.add(effect);
    }
  });
}

function run(effect) {
  if (effect.options.scheduler) {
    // 如果有调度器，使用调度器执行
    effect.options.scheduler(effect);
  } else {
    // 直接执行
    effect();
  }
}
\`\`\`

### 5.2 调度器：控制更新时机

Vue3 通过 scheduler 控制更新时机，实现批处理和异步更新：

\`\`\`javascript
// packages/runtime-core/src/scheduler.ts

const queue = [];
let has = {};
let waiting = false;
let flushIndex = 0;

export function queueJob(job) {
  // 去重：同一个 job 只添加一次
  if (!has[job.id]) {
    has[job.id] = true;
    queue.push(job);
    
    if (!waiting) {
      waiting = true;
      // 通过 Promise 微任务异步刷新队列
      Promise.resolve().then(flushJobs);
    }
  }
}

function flushJobs(seen) {
  // 排序：
  // 1. 先执行同步任务
  // 2. 再执行 user effects（watchEffect）
  // 3. 最后执行 scheduler jobs
  
  queue.sort((a, b) => a.id - b.id);
  
  flushIndex = 0;
  while (flushIndex < queue.length) {
    const job = queue[flushIndex++];
    if (job) {
      job();
    }
  }
  
  // 清理状态
  resetQueue();
}
\`\`\`

### 5.3 批处理示例

\`\`\`javascript
const state = reactive({ count: 0, name: 'Alice' });

effect(() => {
  console.log('render:', state.count, state.name);
});

// 多次修改只触发一次更新
state.count++;
state.name = 'Bob';
state.count++;

// 输出：render: 2 Bob（只执行一次）
\`\`\`

---

## 六、computed 与 watch 的实现原理

### 6.1 computed：惰性计算属性

\`\`\`javascript
// packages/reactivity/src/computed.ts

export function computed(getterOrOptions) {
  let getter;
  let setter;
  
  // 支持两种写法：computed(() => ...) 或 computed({ get, set })
  if (isFunction(getterOrOptions)) {
    getter = getterOrOptions;
    setter = () => {};
  } else {
    getter = getterOrOptions.get;
    setter = getterOrOptions.set;
  }
  
  // 创建 computed ref
  const cRef = new ComputedRefImpl(getter, setter);
  
  return cRef;
}

class ComputedRefImpl {
  private _value;
  private _dirty = true; // 是否需要重新计算
  public dep = null;
  public readonly effect;
  public readonly __v_isRef = true;
  
  constructor(getter, setter) {
    // 创建 lazy effect
    this.effect = effect(getter, {
      lazy: true,
      computed: true,
      scheduler: () => {
        // 依赖变化时，标记为脏，触发更新
        if (!this._dirty) {
          this._dirty = true;
          triggerRefValue(this);
        }
      }
    });
    
    this._setter = setter;
  }
  
  get value() {
    // 依赖收集
    trackRefValue(this);
    
    // 如果脏，执行 effect 获取新值
    if (this._dirty) {
      this._value = this.effect();
      this._dirty = false;
    }
    
    return this._value;
  }
  
  set value(newVal) {
    this._setter(newVal);
  }
}
\`\`\`

**computed 的特性**：
1. **惰性计算**：只在访问时才计算
2. **缓存机制**：依赖不变时返回缓存值
3. **脏检查**：\`_dirty\` 标记控制是否需要重新计算

### 6.2 watch：响应式监听

\`\`\`javascript
// packages/runtime-core/src/apiWatch.ts

export function watch(source, cb, options = {}) {
  return doWatch(source, cb, options);
}

function doWatch(source, cb, options) {
  const { immediate, deep, flush = 'pre' } = options;
  
  // 处理 source
  let getter;
  if (isRef(source)) {
    getter = () => source.value;
  } else if (isReactive(source)) {
    getter = () => source;
    // 如果是 reactive 对象，默认 deep
    deep = true;
  } else if (isFunction(source)) {
    getter = source;
  }
  
  // 如果 deep，递归读取所有属性
  if (deep) {
    const baseGetter = getter;
    getter = () => traverse(baseGetter());
  }
  
  // 创建 effect
  let cleanup;
  const onCleanup = (fn) => {
    cleanup = effect.onStop = () => {
      fn();
    };
  };
  
  const job = () => {
    if (!effect.active) {
      return;
    }
    
    // 如果有 cleanup，先执行清理
    if (cleanup) {
      cleanup();
    }
    
    // 获取新值和旧值
    const newValue = effect.run();
    const oldValue = isMultiSource
      ? (cbIsMultiArg ? sources : source)
      : INITIAL_WATCHER_VALUE;
    
    // 执行回调
    cb(newValue, oldValue, onCleanup);
  };
  
  // 创建 effect
  const effect = effect(getter, {
    lazy: true,
    scheduler: () => {
      if (flush === 'sync') {
        job();
      } else if (flush === 'post') {
        queuePostRenderEffect(job);
      } else {
        queuePreFlushCb(job);
      }
    }
  });
  
  // 如果 immediate，立即执行
  if (immediate) {
    job();
  } else {
    // 初始化获取旧值
    effect.run();
  }
  
  return () => {
    effect.stop();
  };
}

function traverse(value, seen = new Set()) {
  if (!isObject(value) || seen.has(value)) {
    return value;
  }
  
  seen.add(value);
  
  // 递归读取所有属性，建立依赖
  if (isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      traverse(value[i], seen);
    }
  } else if (isMap(value)) {
    value.forEach((v, k) => {
      traverse(k, seen);
      traverse(v, seen);
    });
  } else if (isSet(value)) {
    value.forEach(v => traverse(v, seen));
  } else {
    for (const key in value) {
      traverse(value[key], seen);
    }
  }
  
  return value;
}
\`\`\`

### 6.3 watchEffect：自动追踪依赖

\`\`\`javascript
// packages/runtime-core/src/apiWatch.ts

export function watchEffect(effect, options = {}) {
  return doWatch(effect, null, options);
}
\`\`\`

**watch vs watchEffect**：

| 特性 | watch | watchEffect |
|------|-------|-------------|
| **依赖声明** | 显式指定 source | 自动追踪 |
| **回调参数** | (newVal, oldVal) | 无参数 |
| **执行时机** | 依赖变化时 | 立即执行 + 依赖变化时 |
| **适用场景** | 需要新旧值对比 | 副作用操作 |

---

## 七、面试视角：常见追问与回答层次

### 7.1 关键词速查

| 关键词 | 说明 | 面试指向 |
|--------|------|---------|
| **Proxy vs defineProperty** | 响应式实现差异 | 面试开场白必备 |
| **targetMap / depsMap / dep** | 三层依赖收集结构 | 源码级理解 |
| **activeEffect / effectStack** | 当前副作用函数管理 | 核心机制 |
| **track / trigger** | 依赖收集与触发更新 | 核心流程 |
| **_dirty** | computed 缓存机制 | 性能优化认知 |
| **queueJob / flushJobs** | 更新队列与批处理 | 调度机制理解 |
| **RefImpl / ComputedRefImpl** | ref 和 computed 的类实现 | 源码级理解 |

### 7.2 分层次回答范例

#### Q：Vue3 的响应式原理是什么？

**合格回答（P5）**：
> Vue3 使用 Proxy 代理对象来实现响应式。当访问对象属性时触发依赖收集，当修改属性时触发更新。相比 Vue2 的 Object.defineProperty，Proxy 可以检测新增和删除属性。

**良好回答（P6）**：
> Vue3 的响应式系统核心是 \`reactive\` 函数，它通过 \`new Proxy(target, handlers)\` 创建代理对象。handlers 中的 \`get\` 方法调用 \`track\` 进行依赖收集，\`set\` 方法调用 \`trigger\` 触发更新。依赖收集使用三层结构：\`targetMap\`（WeakMap）→ \`depsMap\`（Map）→ \`dep\`（Set）。当响应式数据变化时，会遍历对应的 effect 集合执行更新，通过 scheduler 实现批处理。

**优秀回答（P6+/P7）**：
> 完整的响应式链路是：首先 \`reactive(target)\` 创建 Proxy 代理，在 \`get\` 拦截器中调用 \`track(target, key)\` 将当前 \`activeEffect\` 注册到依赖集合。\`track\` 维护三层数据结构：\`WeakMap<target, Map<key, Set<effect>>>\`。当数据变化时，\`set\` 拦截器调用 \`trigger(target, key)\`，从依赖集合中取出所有 effect，通过 scheduler 调度执行。scheduler 将 effect 加入队列，利用 \`Promise.resolve().then()\` 实现微任务批处理，确保多次状态修改只触发一次更新。\`ref\` 通过 \`RefImpl\` 类实现，\`.value\` 的 getter/setter 分别调用 \`trackRefValue\` 和 \`triggerRefValue\`。\`computed\` 是特殊的 lazy effect，通过 \`_dirty\` 标记实现缓存，只有在访问且依赖变化时才重新计算。

#### Q：为什么 ref 需要 .value 访问？

**优秀回答**：
> 这是 JavaScript 语言的限制。Proxy 只能代理对象，无法代理基本类型（string、number、boolean）。Vue3 通过 \`RefImpl\` 类包装基本类型，将值存储在 \`_value\` 属性中，然后在 getter/setter 中分别实现依赖收集和触发更新。这样用户必须通过 \`.value\` 访问，但在模板中 Vue 会自动解包，所以模板中可以直接写 \`{{ count }}\` 而不是 \`{{ count.value }}\`。

#### Q：computed 和 watch 的区别？

**优秀回答**：
> \`computed\` 是**声明式**的，定义的是一个值，它依赖其他响应式数据，只有在访问时才计算，且有缓存机制。\`watch\` 是**命令式**的，定义的是一个副作用，当依赖变化时执行回调。两者的核心区别在于：computed 关注的是**值的推导**，适合需要根据其他数据计算出一个新值的场景；watch 关注的是**变化的响应**，适合需要在数据变化时执行异步操作或副作用的场景。另外，computed 默认是 lazy 的，而 watch 默认是 eager 的（Vue3.4+ 支持 \`watch(source, cb, { lazy: true })\`）。

---

## 八、最佳实践：Do's and Don'ts

### 8.1 响应式数据相关

\`\`\`
✅ DOs                                      ❌ DON'Ts
────────────────────────────────────────────────────────────
✅ 基本类型使用 ref                          ❌ 基本类型使用 reactive
✅ 对象类型使用 reactive                     ❌ 对象解构后直接修改
✅ 数组操作使用原生方法（push/pop等）          ❌ 直接修改数组索引 arr[0] = value
✅ 使用 toRefs 保持解构后响应式               ❌ 直接解构 reactive 对象
✅ shallowRef 用于大型不可变对象              ❌ 对大型对象使用 ref
\`\`\`

### 8.2 computed / watch 相关

\`\`\`
✅ DOs                                      ❌ DON'Ts
────────────────────────────────────────────────────────────
✅ 纯计算逻辑使用 computed                   ❌ 在 computed 中执行副作用
✅ 异步操作使用 watch                        ❌ 在 watch 中返回计算值
✅ 复杂监听使用 watchEffect                  ❌ watchEffect 中访问非响应式数据
✅ deep: true 用于监听嵌套对象               ❌ 对浅对象使用 deep
✅ 清理副作用使用 onCleanup                  ❌ 忽略清理导致内存泄漏
\`\`\`

### 8.3 性能优化

\`\`\`
✅ DOs                                      ❌ DON'Ts
────────────────────────────────────────────────────────────
✅ 对大型数组使用 shallowReactive            ❌ 对频繁变化的大对象使用 reactive
✅ 使用 markRaw 跳过不需要响应式的对象         ❌ 所有对象都转为响应式
✅ 合理使用 computed 缓存                    ❌ 滥用 computed
✅ 避免在 effect 中做重型计算                ❌ 同步操作使用 flush: 'post'
\`\`\`

---

## 九、总结与知识图谱

### 9.1 响应式系统架构图

\`\`\`
用户代码层
    │
    ├── reactive() ──────────────────┐
    ├── ref() ───────────────────────┤
    ├── computed() ──────────────────┤
    └── watch() / watchEffect() ─────┤
                                     │
    ┌────────────────────────────────┘
    │
    ▼
Proxy 代理层
    │
    ├── get() → track() ──────┐
    ├── set() → trigger() ────┤
    └── deleteProperty() ─────┤
                              │
    ┌─────────────────────────┘
    │
    ▼
依赖管理层
    │
    ├── targetMap: WeakMap<target, depsMap>
    │       └── depsMap: Map<key, dep>
    │               └── dep: Set<effect>
    │
    ├── activeEffect: 当前执行的副作用
    ├── effectStack: 副作用调用栈
    └── effect(): 创建响应式副作用
                              │
    ┌─────────────────────────┘
    │
    ▼
调度执行层
    │
    ├── queue: 任务队列
    ├── queueJob(): 添加任务到队列
    └── flushJobs(): 异步刷新队列（Promise 微任务）
\`\`\`

### 9.2 核心流程

\`\`\`
1. 创建响应式对象
   reactive(target) → new Proxy(target, handlers)

2. 注册副作用
   effect(() => { ... }) → activeEffect = effect

3. 依赖收集
   访问属性 → get() → track(target, key) → dep.add(effect)

4. 触发更新
   修改属性 → set() → trigger(target, key) → effect()

5. 调度执行
   queueJob(effect) → Promise.resolve().then(flushJobs)
\`\`\`

---

> **更新日志**
> - 2026-07-01: 从基础版升级为深度源码级解析版本，增加目录结构、源码分析、面试问答和最佳实践`;export{e as default};
