const n=`---
title: "JavaScript 内存管理：堆、栈与垃圾回收完全指南"
category: "JavaScript"
tags: ["内存", "堆", "栈", "垃圾回收", "V8", "内存泄漏"]
difficulty: "中等"
---

# JavaScript 内存管理：堆、栈与垃圾回收完全指南

## 一、内存模型总览

### 1.1 程序的内存布局

JavaScript 引擎在运行时将内存划分为多个区域（以 V8 为例）：

\`\`\`
┌──────────────────────────┐
│         栈 (Stack)        │  ← 存储基本类型值、函数调用帧
│    先进后出 (LIFO)        │
├──────────────────────────┤
│         堆 (Heap)         │  ← 存储引用类型对象
│    无序、动态分配          │
├──────────────────────────┤
│    代码段 (Code Segment)  │  ← 存储机器码
├──────────────────────────┤
│    常量池 (Constant Pool) │  ← 存储字符串常量等
└──────────────────────────┘
\`\`\`

**核心区别：**

| 维度 | 栈 (Stack) | 堆 (Heap) |
|------|-----------|-----------|
| **数据结构** | 先进后出（LIFO） | 无序分配 |
| **存储内容** | 基本类型值 + 执行上下文 | 对象、闭包变量 |
| **分配方式** | 编译器自动分配 | 运行时动态分配 |
| **释放方式** | 函数执行完毕自动弹出 | GC 自动回收 |
| **访问速度** | 极快（纳秒级） | 较慢（微秒级，含 GC 开销） |
| **大小限制** | 固定（~1MB / 线程） | 大（~1.4GB 默认 64 位） |
| **生命周期** | 与函数调用同步 | 取决于引用关系 |

> **面试关键词**：栈用于存储「执行上下文」和「基本类型」，堆用于存储「对象」。函数调用帧也在栈上。

---

## 二、栈（Stack）的深入理解

### 2.1 栈的结构与工作方式

栈是一种**线性结构**，遵循**后进先出（LIFO, Last In First Out）** 原则：

\`\`\`javascript
// 用数组模拟栈的操作
const stack = [];

// 入栈（push）—— 相当于函数调用
stack.push(1);    // [1]
stack.push(2);    // [1, 2]
stack.push(3);    // [1, 2, 3]

// 出栈（pop）—— 相当于函数返回
stack.pop();      // [1, 2] → 返回 3
stack.pop();      // [1]    → 返回 2
stack.pop();      // []     → 返回 1
\`\`\`

### 2.2 函数调用栈（Call Stack）

\`\`\`javascript
function baz() {
  console.log('baz');
}

function bar() {
  console.log('bar');
  baz();
}

function foo() {
  console.log('foo');
  bar();
}

foo();

// 调用栈的变化：
// 1. 全局上下文入栈
// 2. foo() 入栈 → foo 上下文
// 3. bar() 入栈 → bar 上下文
// 4. baz() 入栈 → baz 上下文
// 5. baz() 执行完毕 → 出栈
// 6. bar() 执行完毕 → 出栈
// 7. foo() 执行完毕 → 出栈
// 8. 全局上下文出栈（程序结束/事件循环等待）
\`\`\`

### 2.3 栈帧（Stack Frame）的结构

每个函数调用创建一个栈帧，包含：

\`\`\`
┌──────────────────────────────┐
│       返回地址               │  ← 函数执行完后回到哪里
├──────────────────────────────┤
│       局部变量                │  ← 函数内声明的变量
├──────────────────────────────┤
│       参数                    │  ← 传入的参数值
├──────────────────────────────┤
│       临时值                  │  ← 中间计算结果
├──────────────────────────────┤
│       this 引用               │  ← 当前 this 指向
└──────────────────────────────┘
\`\`\`

\`\`\`javascript
function add(a, b) {
  const result = a + b; // 局部变量 result 在栈上
  return result;
}

const sum = add(3, 5);
// add 的栈帧：
// ┌─────────────────────┐
// │ return address      │
// ├─────────────────────┤
// │ result = 8          │  ← 局部变量
// ├─────────────────────┤
// │ a = 3, b = 5        │  ← 参数
// └─────────────────────┘
\`\`\`

### 2.4 栈溢出（Stack Overflow）

\`\`\`javascript
// ❌ 无限递归导致栈溢出
function infiniteRecursion() {
  return infiniteRecursion();
}

// infiniteRecursion(); // RangeError: Maximum call stack size exceeded

// ✅ 尾调用优化（TCO, Tail Call Optimization）
// ES6 严格模式下，如果函数最后一步是调用自身且无额外操作
// 引擎可以优化为不增加栈帧
'use strict';
function tailRecursion(n, acc = 1) {
  if (n <= 1) return acc;
  return tailRecursion(n - 1, n * acc); // 尾调用
}
// ⚠️ 目前只有 Safari 实现了尾调用优化，V8 仍在讨论

// 栈大小的实际测试
let depth = 0;
function measureStack() {
  depth++;
  measureStack();
}
try {
  measureStack();
} catch (e) {
  console.log('栈深度:', depth); // Chrome ≈ 11000-14000 左右
}
\`\`\`

**V8 栈大小在不同环境的差异：**

| 环境 | 栈大小（默认） | 最大递归深度（估算） |
|------|--------------|-------------------|
| Chrome 桌面 | ~984KB | ~11000 |
| Node.js | ~984KB | ~11000 |
| 移动端 Chrome | ~512KB | ~5500 |
| Node.js (--stack-size=2048) | ~2MB | ~22000 |

> **面试加分**：知道 ES6 尾调用优化（TCO）且能解释为什么 V8 未实现（因为 tail call 会破坏开发工具的堆栈追踪）

---

## 三、堆（Heap）的深入理解

### 3.1 堆空间结构（V8）

V8 将堆内存划分为几个区域（分代收集的前提）：

\`\`\`
V8 堆空间
├── 新生代（Young Generation）—— 存活时间短
│   ├── From 空间（活跃对象）
│   └── To 空间（Scavenge 复制目标）
│
├── 老生代（Old Generation）—— 存活时间长
│   ├── 标记-清扫（Mark-Sweep）
│   └── 标记-整理（Mark-Compact）
│
├── 大对象区（Large Object Space）
│   ├── 超大对象直接分配到这里
│   └── 不参与常规 GC
│
├── 代码区（Code Space）
│   ├── 存放 JIT 编译后的代码
│   └── 提前编译代码
│
└── 元数据区（Map Space / Cell Space）
    ├── Hidden Class（Map）
    └── 常量单元
\`\`\`

### 3.2 对象在堆中的分配

\`\`\`javascript
// 创建对象时，V8 在堆中分配空间
const obj = {        // obj（栈）→ {name, age}（堆）
  name: 'Alice',
  age: 30
};

// 内存示意图：
// 栈（变量 obj）   堆（对象数据）
// ┌──────────┐    ┌──────────────┐
// │ 0x3F2A   │───→│ name: 'Alice'│
// └──────────┘    │ age: 30      │
//                  └──────────────┘
\`\`\`

### 3.3 基本类型在栈上存储

\`\`\`javascript
// 基本类型直接存储在栈上
let a = 10;       // 栈：a = 10
let b = a;        // 栈：b = 10（值的拷贝）
b = 20;           // 栈：b = 20 | a = 10（互不影响）

// 栈内存示意：
// ┌────────────┐
// │ a: 10      │
// │ b: 10 → 20 │
// └────────────┘

// 引用类型：栈存地址，堆存数据
let obj1 = { val: 10 }; // 栈：obj1 = 0x100 | 堆：0x100 → { val: 10 }
let obj2 = obj1;        // 栈：obj2 = 0x100（引用复制）
obj2.val = 20;          // 堆：0x100 → { val: 20 }

// obj1.val === 20 — 因为指向同一个堆地址！
\`\`\`

---

## 四、闭包的内存模型

闭包是理解 JS 内存的**关键**，它跨越了栈和堆的界限：

\`\`\`javascript
function createCounter() {
  let count = 0; // ↑ 正常情况下，函数返回后 count 出栈销毁
  
  return function() {
    count++;      // 但这里引用了 count
    return count;
  };
}

const counter = createCounter();
console.log(counter()); // 1
console.log(counter()); // 2
console.log(counter()); // 3

// 发生了什么？
// 1. createCounter() 执行时，count 在栈上
// 2. 发现 count 被内部函数引用 → 发生「栈到堆提升」
// 3. count 从栈复制到堆上，通过 Closure 对象引用
// 4. createCounter 栈帧弹出，但堆上的 count 仍在
// 5. counter 函数每次调用，从堆上读取/修改 count

// 闭包的内存模型：
// 栈：
// ┌──────────────────────┐
// │ counter → 0xFF       │──┐
// └──────────────────────┘  │
// 堆：                     │
// ┌──────────────────────┐ │
// │ Closure 对象          │←┘
// │ ├─ count: 3          │
// │ └─ (内部函数引用)     │
// └──────────────────────┘
\`\`\`

> **面试加分**：说出「栈到堆提升（Stack to Heap Promotion）」和「Closure 对象」这两个概念，说明理解深度

**闭包的内存泄漏风险：**

\`\`\`javascript
// ❌ 闭包导致大对象泄漏
function createLeaky() {
  const largeData = new Array(1000000).fill('data');
  
  return function() {
    // 只用了 largeData 的一个小信息
    console.log(largeData.length);
  };
}

const leaky = createLeaky();
// largeData 因为被闭包引用而无法被 GC 回收！
// 即使闭包只用了 largeData.length

// ✅ 解决方法：仅保留需要的部分
function createFixed() {
  const largeData = new Array(1000000).fill('data');
  const length = largeData.length; // 只提取需要的值
  
  return function() {
    console.log(length);
  };
  // largeData 不再被引用 → 可回收
}
\`\`\`

---

## 五、垃圾回收（Garbage Collection）

### 5.1 GC 的必要性

\`\`\`javascript
// 每次 new 都分配堆内存
function createManyObjects() {
  for (let i = 0; i < 10000; i++) {
    const obj = { id: i, data: new Array(100) };
    // 每次循环创建新对象，如果不可达就被 GC 回收
  }
}
// 没有 GC → 内存很快耗尽
// C/C++ 需要手动 free/delete
// JavaScript 通过 GC 自动管理
\`\`\`

### 5.2 可达性（Reachability）

GC 判断对象是否存活的**核心标准**：对象是否**可达**。

\`\`\`
GC Roots（根对象）
├── 全局对象（window / globalThis）
├── 当前调用栈上的变量和参数
├── 正在执行中的函数（闭包变量）
└── 微任务队列中引用的对象

从 GC Roots 出发，能遍历到的对象 → 「存活」
从 GC Roots 出发，遍历不到的 → 「垃圾」
\`\`\`

\`\`\`javascript
let obj = { data: 'hello' };
obj = null; // 原来的对象不再从 GC Root 可达 → 可回收

// 循环引用不影响 GC
function circularRef() {
  const a = {};
  const b = {};
  a.ref = b;
  b.ref = a;
  // a 和 b 互相引用
}
// 函数执行完毕后，a 和 b 从 GC Root 不可达 → 一起被回收
// （与引用计数不同，现代 GC 的「标记-清扫」不受循环引用影响）
\`\`\`

### 5.3 V8 的分代式 GC（Generational GC）

#### 5.3.1 新生代（Young Generation）

\`\`\`javascript
// 使用 Scavenge 算法（Cheney 算法）
// 空间换时间：使用 From 和 To 两个半区

// 流程：
// 1. 新对象分配到 From 空间
// 2. From 空间快满时 → Scavenge GC
// 3. 标记 From 中的存活对象
// 4. 复制存活对象到 To 空间（并整理紧致）
// 5. 清空 From 空间
// 6. 交换 From 和 To 角色
// 7. 对象经历过一次 GC 仍存活 → 晋升到老生代

// ┌─────┐  GC 前  ┌─────┐
// │From │         │ To  │
// │A B C│         │     │
// │D E  │         │     │
// └─────┘         └─────┘
//       ⬇  Scavenge
// ┌─────┐  GC 后  ┌─────┐
// │ To  │         │From │
// │A B C│         │     │
// │D E  │         │     │
// └─────┘         └─────┘
\`\`\`

**新生代晋升条件：**

\`\`\`javascript
// 1. 对象经历过一次 Scavenge 仍存活
// 2. To 空间使用率超过 25%（为防止过度晋升，实际阈值略有不同）
\`\`\`

#### 5.3.2 老生代（Old Generation）

\`\`\`javascript
// 老生代使用两种算法：

// 1. 标记-清扫（Mark-Sweep）—— 主要
//    - 遍历所有 GC Root，标记可达对象
//    - 清扫未标记的对象（直接释放）
//    - ⚠️ 会产生内存碎片

// 2. 标记-整理（Mark-Compact）—— 偶尔触发
//    - 标记存活对象后，将对象移到连续内存
//    - 消除碎片
//    - ⚠️ 速度较慢，仅在碎片严重时触发

// V8 触发 GC 的时机：
// - 新生代：From 空间使用率达到阈值
// - 老生代：标记的碎片超过限制
// - 全量 GC：内存接近耗尽
// - 空闲时间：浏览器空闲期执行
\`\`\`

### 5.4 V8 的优化：增量标记与并行 GC

\`\`\`javascript
// 传统的标记-清扫有一个问题：全停顿（Stop The World）
// 标记阶段不能执行 JS，导致卡顿

// V8 优化方案：

// 1. 增量标记（Incremental Marking） — Chrome ≥ 2011
//    - 将标记分为多个小步骤
//    - 每个步骤执行 ~1ms
//    - 穿插在 JS 执行间隙
//    - 使用写屏障（Write Barrier）追踪标记期间的对象变更

// 2. 并行 GC（Parallel GC） — Chrome ≥ 2014
//    - 主线程和辅助线程并行标记
//    - 无锁同步，预分配任务

// 3. 并发标记（Concurrent Marking） — Chrome ≥ 2019
//    - 标记在后台线程执行
//    - 主线程完全不受影响
//    - V8 v7.0+ 默认启用

// 效果对比：
// Scavenge GC:      ~0.1-1ms（对用户无感知）
// 全量 GC（旧）:     ~100-500ms（可感知卡顿）
// 增量 GC（现代）:   ~1-5ms × N 次（感知不到）
\`\`\`

> **面试加分**：能说出「增量标记+写屏障」是现代 GC 避免全停顿的关键机制

### 5.5 V8 内存限制

| 环境 | 堆内存上限（默认） | 栈大小 |
|------|------------------|--------|
| 32 位 Node.js | ~0.7GB | ~512KB |
| 64 位 Node.js | ~1.4GB | ~984KB |
| 浏览器（32 位） | ~1.0GB | ~512KB |
| 浏览器（64 位） | ~1.4GB | ~984KB |

\`\`\`javascript
// Node.js 查看/修改内存限制
// node --max-old-space-size=4096 app.js  # 设置老生代 4GB
// node --max-new-space-size=1024 app.js  # 设置新生代 1GB
// node --max-semi-space-size=128 app.js  # 设置半空间 128MB

// 运行时查看内存使用
const used = process.memoryUsage();
console.log({
  rss: Math.round(used.rss / 1024 / 1024) + ' MB',       // 常驻集大小
  heapTotal: Math.round(used.heapTotal / 1024 / 1024) + ' MB', // 堆总大小
  heapUsed: Math.round(used.heapUsed / 1024 / 1024) + ' MB',  // 已用堆
  external: Math.round(used.external / 1024 / 1024) + ' MB',  // C++ 对象占用
});
\`\`\`

---

## 六、内存泄漏的常见场景

### 6.1 全局变量意外泄漏

\`\`\`javascript
// ❌ 未声明的变量变为全局变量
function leak() {
  leaked = 'I am global'; // 没有 let/const/var
}
leak();
console.log(window.leaked); // 'I am global' — 永远无法回收

// ❌ this 指向全局
function LeakyConstructor() {
  this.data = new Array(100000);
}
LeakyConstructor(); // 当成普通函数调用，this 指向 window
console.log(window.data); // 泄漏到全局

// ✅ 严格模式阻止
'use strict';
function safe() {
  leaked = 'error'; // ReferenceError
}
\`\`\`

### 6.2 定时器未清理

\`\`\`javascript
// ❌ setInterval 引用了 DOM 元素，即使 DOM 被移除
function startTimer() {
  const element = document.getElementById('app');
  const heavyData = new Array(1000000);
  
  setInterval(() => {
    element.innerHTML = Date.now(); // 引用 element 和 heavyData
  }, 1000);
}

startTimer();
// 即使 #app 被移除，定时器仍存在
// element 和 heavyData 都无法被回收

// ✅ 清理定时器
function startTimerFixed() {
  const element = document.getElementById('app');
  const heavyData = new Array(1000000);
  
  const timerId = setInterval(() => {
    if (!document.contains(element)) {
      clearInterval(timerId); // DOM 移除后清理
      return;
    }
    element.innerHTML = Date.now();
  }, 1000);
  
  return timerId; // 让调用方也能清理
}
\`\`\`

### 6.3 事件监听器未移除

\`\`\`javascript
// ❌ 事件监听器持有对象引用
class PageWidget {
  constructor() {
    this.data = new Array(10000);
    window.addEventListener('resize', this.onResize);
  }
  
  onResize = () => {
    console.log(this.data.length);
  };
  
  destroy() {
    // 忘了移除监听器！
  }
}

// ✅ 显式移除
class PageWidgetFixed {
  constructor() {
    this.data = new Array(10000);
    this.boundOnResize = this.onResize.bind(this);
    window.addEventListener('resize', this.boundOnResize);
  }
  
  onResize() {
    console.log(this.data.length);
  }
  
  destroy() {
    window.removeEventListener('resize', this.boundOnResize);
  }
}
\`\`\`

### 6.4 DOM 引用泄漏

\`\`\`javascript
// ❌ 保留对已移除 DOM 节点的引用
const elements = [];

function processElements() {
  const nodes = document.querySelectorAll('.item');
  nodes.forEach(node => {
    elements.push(node);
    node.addEventListener('click', () => {
      console.log('clicked');
    });
  });
}

// 即使 .item 被从 DOM 移除
// elements 数组仍然持有引用
// 事件监听器也持有引用
// → 整个 DOM 节点都无法被回收！

// ✅ 使用 WeakRef（ES2021）或及时清理
\`\`\`

### 6.5 闭包泄漏

\`\`\`javascript
// ❌ 大对象被闭包意外持有
function createSelector() {
  const hugeArray = new Array(1000000).fill('data');
  
  return {
    getLength: function() {
      return hugeArray.length;
    },
    getSlice: function(start, end) {
      return hugeArray.slice(start, end); // 返回了一个大数组
    }
  };
}

const selector = createSelector();
// hugeArray 一直被selector上的方法引用，无法GC

// ✅ 在不需要时释放
function createSelectorFixed() {
  let hugeArray = new Array(1000000).fill('data');
  
  return {
    getLength: function() {
      return hugeArray.length;
    },
    free: function() {
      hugeArray = null; // 显式释放
    }
  };
}
\`\`\`

### 6.6 内存泄漏检测工具

| 工具 | 用途 | 平台 |
|------|------|------|
| Chrome DevTools → Memory | 堆快照对比、定位泄漏对象 | 浏览器 |
| Performance 面板 | 录制内存变化趋势 | 浏览器 |
| \`performance.memory\` | 实时查看内存使用 | 浏览器 |
| \`process.memoryUsage()\` | 实时查看 Node.js 内存 | Node.js |
| Chrome DevTools → Detached Elements | 查找已分离的 DOM 节点 | 浏览器 |
| Node.js --inspect | 在 Chrome 中调试 Node 内存 | Node.js |

\`\`\`javascript
// Node.js 内存监控
function logMemory() {
  const usage = process.memoryUsage();
  console.log({
    heapUsed: \`\${Math.round(usage.heapUsed / 1024 / 1024)} MB\`,
    heapTotal: \`\${Math.round(usage.heapTotal / 1024 / 1024)} MB\`,
    external: \`\${Math.round(usage.external / 1024 / 1024)} MB\`,
    rss: \`\${Math.round(usage.rss / 1024 / 1024)} MB\`
  });
}

// 手动触发 GC（需要 --expose-gc 标志）
// node --expose-gc app.js
if (global.gc) {
  global.gc();
  logMemory();
}
\`\`\`

---

## 七、性能优化实践

### 7.1 减少 GC 压力的代码习惯

\`\`\`javascript
// ❌ 频繁创建临时对象
function bad(items) {
  return items.map(item => {
    return {            // 每次迭代都创建新对象
      original: item,
      doubled: item * 2,
      timestamp: Date.now()
    };
  });
}

// ✅ 对象池复用
class ObjectPool {
  constructor(factory, reset) {
    this.factory = factory;
    this.reset = reset;
    this.pool = [];
  }
  
  acquire() {
    return this.pool.pop() || this.factory();
  }
  
  release(obj) {
    this.reset(obj);
    if (this.pool.length < 100) {
      this.pool.push(obj);
    }
  }
}

// ❌ 在热路径中使用 try/catch
function hotPath(items) {
  items.forEach(item => {
    try {
      process(item); // try/catch 阻止 V8 优化
    } catch (e) {
      handleError(e);
    }
  });
}

// ✅ 只在非热路径进行错误处理
function hotPath(items) {
  items.forEach(item => {
    process(item);
  });
}
\`\`\`

### 7.2 避免内存碎片

\`\`\`javascript
// ❌ 频繁增长和缩小数组（导致内存碎片）
let arr = [];
for (let i = 0; i < 10000; i++) {
  arr.push(i);
}
for (let i = 0; i < 9999; i++) {
  arr.pop(); // 数组缩容不会释放内存
}

// ✅ 预分配数组大小
const arr2 = new Array(10000);
for (let i = 0; i < 10000; i++) {
  arr2[i] = i;
}
// 使用完后
arr2.length = 0; // 让内容可被 GC
\`\`\`

### 7.3 WeakMap / WeakSet 的妙用

\`\`\`javascript
// WeakMap 的「弱引用」特性：不影响 GC

// 场景：为 DOM 元素关联数据
// ❌ 普通 Map 会阻止 DOM 回收
const map = new Map();
function associateData(element, data) {
  map.set(element, data); // DOM 移除后，Map 仍持有引用
}

// ✅ WeakMap — 元素被移除后，关联数据自动回收
const weakMap = new WeakMap();
function associateDataSafe(element, data) {
  weakMap.set(element, data); // DOM 移除 → 条目自动删除
}

// 应用：私有数据存储
const privateData = new WeakMap();
class MyClass {
  constructor(name) {
    privateData.set(this, { name });
  }
  getName() {
    return privateData.get(this).name;
  }
}
// 实例销毁后，privateData 中的条目自动清理
\`\`\`

### 7.4 内存性能量化参考

| 操作 | 分配 | GC 触发 | 耗时 |
|------|------|---------|------|
| \`let a = 1\` | 栈（4-8 bytes） | 不触发 | ~0.001μs |
| \`{ x: 1 }\` | 堆（~48 bytes） | 新生代 | ~0.2μs |
| \`new Array(1000)\` | 堆（~4KB） | 新生代 | ~3μs |
| \`new Array(1000000)\` | 堆（~4MB） | 可能触发老生代 | ~50μs |
| \`'a'.repeat(100000)\` | 堆（~100KB + 指针） | 新生代 | ~5μs |
| 全量 GC（1GB 堆） | — | 老生代 | ~5-50ms（增量标记） |
| Scavenge GC | — | 新生代 | ~0.1-1ms |

---

## 八、面试要点

### 8.1 高频问题层级

| 层级 | 问题 | 期望 |
|------|------|------|
| 入门 | 基本类型和引用类型在内存中如何存放？ | 栈和堆的概念 |
| 中等 | 闭包的内存模型？什么是内存泄漏？常见场景有哪些？ | 闭包与 GC 关系、几种泄漏场景 |
| 进阶 | V8 的分代垃圾回收如何工作？如何排查内存泄漏？ | 新生代/老生代、工具链 |
| 深入 | 增量标记如何避免全停顿？写屏障是什么？ | 引擎级理解与优化机制 |

### 8.2 合格 vs 优秀

**合格回答**：
- 基本类型在栈、对象在堆
- 闭包会导致栈到堆提升
- 垃圾回收是自动的、不可控的
- 知道常见的 2-3 种内存泄漏场景

**优秀回答**：
- 能画出函数调用栈的入栈出栈过程
- 能解释 V8 的新生代 Scavenge 和老生代 Mark-Sweep 的区别
- 知道增量标记与写屏障
- 能用 Chrome DevTools Memory 面板分析堆快照
- 能解释 WeakMap 的弱引用如何解决内存泄漏
- 知道闭包的「栈到堆提升」和 Closure 对象的概念

### 8.3 常见追问

1. **JavaScript 的内存为什么分为栈和堆？** 栈效率高（连续内存、指针位移直接寻址），堆灵活（动态分配、大块数据）。基本类型大小固定适合栈，对象大小动态适合堆。
2. **闭包为什么会导致内存泄漏？** 闭包使得内部函数引用的变量从栈提升到堆，如果闭包长期存在，这些变量也无法释放。
3. **V8 内存为什么有 1.4GB 的限制？** 历史原因：V8 的 GC 设计为 1.4GB 以下可在可接受时间内完成全量 GC。64 位系统上可通过 \`--max-old-space-size\` 修改。
4. **如何排查内存泄漏？** Chrome DevTools → Memory → Take Heap Snapshot（前后对比） + Performance 面板录制 + Detached Elements 面板。
5. **WeakMap 和 Map 的区别？** WeakMap 的 key 必须是对象且是弱引用，不影响 GC，没有 size 属性、不能遍历。
6. **Node.js 中的 Buffer 分配在哪里？** Buffer 分配在 V8 堆外部（C++ 层面的 \`ArrayBuffer\`），不占用 V8 堆内存，但通过 \`process.memoryUsage().external\` 查看。

---

## 九、扩展延伸

### 相关话题

- **[闭包与作用域](closure.md)** — 闭包的内存模型是理解堆栈分界的核心案例
- **[深浅拷贝](deep-shallow-copy.md)** — 理解堆栈后，才真正理解引用拷贝与值拷贝的区别
- **[事件循环](event-loop.md)** — 微任务队列中的引用也会影响 GC 判定
- **[Promise 与异步](promise-async-await.md)** — Promise 的回调闭包同样涉及栈到堆的提升

### 延伸思考

- **发现内存泄漏的「3 段法」**：Performance 面板录制，关注 JS Heap 曲线是否持续上升不下降；Memory 面板堆快照对比，找 Delta 最大的对象；Sources 面板定位引用该对象的保留路径（Retaining Path）。
- **浏览器 vs Node 内存策略**：浏览器更在意内存释放（标签页切换可回收），Node 作为服务端更在意吞吐量（内存可适当放宽）。服务端通常将 \`--max-old-space-size\` 设为系统内存的 75%。
- **Rust/WASM 的内存模型**：WASM 有独立的线性内存，不经过 V8 堆，需手动管理。这也是 WASM 性能优化的关键点。
- **ES2024 的 WeakRef / FinalizationRegistry**：提供细粒度观察 GC 的方式，但规范明确警告「不要依赖 GC 的执行时机」。`;export{n as default};
