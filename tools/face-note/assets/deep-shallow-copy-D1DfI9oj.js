const n=`---
title: "深拷贝与浅拷贝：从原理到实战的完整解析"
category: "JavaScript"
tags: ["copy", "deep", "shallow", "clone", "structured-clone", "circular-reference"]
difficulty: "中等"
---

# 深拷贝与浅拷贝：从原理到实战的完整解析

> **本文目标**：从 JavaScript 内存模型层面，彻底讲清深拷贝与浅拷贝的区别、实现原理、边界情况处理，以及在实际开发中的最佳实践。  
> **面试定位**：前端面试高频考点，考察对 JavaScript 对象引用和内存管理的理解深度。

---

## 目录

1. [从问题出发：为什么需要拷贝？](#一从问题出发为什么需要拷贝)
2. [浅拷贝：只复制第一层](#二浅拷贝只复制第一层)
3. [深拷贝：递归复制所有层级](#三深拷贝递归复制所有层级)
4. [深拷贝的边界情况：循环引用与特殊对象](#四深拷贝的边界情况循环引用与特殊对象)
5. [手写深拷贝：完整实现](#五手写深拷贝完整实现)
6. [性能对比与优化策略](#六性能对比与优化策略)
7. [实战应用：常见场景与最佳实践](#七实战应用常见场景与最佳实践)
8. [面试视角：常见追问与回答层次](#八面试视角常见追问与回答层次)
9. [最佳实践：Do's and Don'ts](#九最佳实践-dos-and-donts)
10. [总结与知识图谱](#十总结与知识图谱)

---

## 一、从问题出发：为什么需要拷贝？

### 1.1 对象引用的问题

\`\`\`javascript
// ❌ 问题：对象赋值只是引用传递
const original = { a: 1, b: { c: 2 } };
const copy = original;

copy.a = 10;
copy.b.c = 20;

console.log(original.a);    // 10（被修改！）
console.log(original.b.c);  // 20（被修改！）
\`\`\`

**问题本质**：JavaScript 中的对象是引用类型，赋值操作只复制引用，不复制对象本身。

### 1.2 拷贝的解决方案

\`\`\`javascript
// ✅ 浅拷贝：复制第一层属性
const shallow = { ...original };
shallow.a = 10;
shallow.b.c = 20;
console.log(original.a);    // 1（不受影响）
console.log(original.b.c);  // 20（嵌套对象仍受影响！）

// ✅ 深拷贝：复制所有层级
const deep = JSON.parse(JSON.stringify(original));
deep.b.c = 20;
console.log(original.b.c);  // 2（完全不受影响）
\`\`\`

### 1.3 浅拷贝与深拷贝的定义

> **浅拷贝（Shallow Copy）**：只复制对象的第一层属性，嵌套对象仍然是引用关系。  
> **深拷贝（Deep Copy）**：递归复制对象的所有层级属性，嵌套对象也是全新的副本。

---

## 二、浅拷贝：只复制第一层

### 2.1 Object.assign()

\`\`\`javascript
const obj = { a: 1, b: { c: 2 }, arr: [1, 2, 3] };
const shallow = Object.assign({}, obj);

// 修改第一层属性
shallow.a = 10;
console.log(obj.a); // 1（不受影响）

// 修改嵌套对象
shallow.b.c = 20;
console.log(obj.b.c); // 20（受影响！）

// 修改数组
shallow.arr.push(4);
console.log(obj.arr); // [1, 2, 3, 4]（受影响！）
\`\`\`

### 2.2 展开运算符（Spread Operator）

\`\`\`javascript
const obj = { a: 1, b: { c: 2 } };
const shallow = { ...obj };

// 等价于 Object.assign
\`\`\`

### 2.3 Array.slice() / Array.concat()

\`\`\`javascript
const arr = [1, 2, { a: 3 }];

// slice
const shallow1 = arr.slice();
shallow1[2].a = 4;
console.log(arr[2].a); // 4（受影响）

// concat
const shallow2 = arr.concat();
shallow2[2].a = 5;
console.log(arr[2].a); // 5（受影响）

// 展开运算符
const shallow3 = [...arr];
shallow3[2].a = 6;
console.log(arr[2].a); // 6（受影响）
\`\`\`

### 2.4 Object.create()

\`\`\`javascript
const obj = { a: 1, b: { c: 2 } };
const shallow = Object.create(obj);

// shallow 的原型是 obj
console.log(shallow.a); // 1（继承自原型）
console.log(shallow.b === obj.b); // true（同一引用）
\`\`\`

### 2.5 浅拷贝方法对比

| 方法 | 适用类型 | 是否复制原型 | 嵌套对象 | 数组支持 |
|------|----------|-------------|----------|----------|
| \`Object.assign()\` | 对象 | 否 | 引用 | 是（作为对象） |
| 展开运算符 | 对象/数组 | 否 | 引用 | 是 |
| \`Array.slice()\` | 数组 | 否 | 引用 | 是 |
| \`Array.concat()\` | 数组 | 否 | 引用 | 是 |
| \`Object.create()\` | 对象 | 是 | 引用 | 否 |

---

## 三、深拷贝：递归复制所有层级

### 3.1 JSON.parse(JSON.stringify())

\`\`\`javascript
const obj = { 
  a: 1, 
  b: { c: 2 }, 
  arr: [1, 2, 3],
  date: new Date(),
  fn: function() { return 'hello'; },
  symbol: Symbol('test')
};

const deep = JSON.parse(JSON.stringify(obj));

console.log(deep.a);       // 1 ✅
console.log(deep.b.c);     // 2 ✅
console.log(deep.arr);     // [1, 2, 3] ✅
console.log(deep.date);    // "2024-01-01T00:00:00.000Z" ❌ 日期变为字符串
console.log(deep.fn);      // undefined ❌ 函数丢失
console.log(deep.symbol);  // undefined ❌ Symbol 丢失
\`\`\`

### 3.2 JSON 方法的局限性

| 数据类型 | 拷贝结果 | 说明 |
|----------|----------|------|
| **基本类型** | ✅ 正常 | string, number, boolean, null |
| **对象/数组** | ✅ 正常 | 递归复制 |
| **Date** | ❌ 转为字符串 | \`new Date()\` → \`"2024-01-01..."\` |
| **Function** | ❌ 丢失 | 函数被忽略 |
| **Symbol** | ❌ 丢失 | Symbol 被忽略 |
| **RegExp** | ❌ 空对象 | \`new RegExp()\` → \`{}\` |
| **Map/Set** | ❌ 丢失 | 转换为空对象或数组 |
| **循环引用** | ❌ 报错 | \`Converting circular structure to JSON\` |
| **undefined** | ❌ 丢失 | 对象属性中的 undefined 被忽略 |

### 3.3 第三方库：Lodash.cloneDeep()

\`\`\`javascript
import cloneDeep from 'lodash/cloneDeep';

const obj = { 
  a: 1, 
  b: { c: 2 }, 
  date: new Date(),
  fn: function() { return 'hello'; },
  symbol: Symbol('test'),
  map: new Map([['key', 'value']])
};

const deep = cloneDeep(obj);

console.log(deep.a);       // 1 ✅
console.log(deep.b.c);     // 2 ✅
console.log(deep.date instanceof Date); // true ✅
console.log(deep.fn());    // 'hello' ✅
console.log(deep.symbol);  // Symbol(test) ✅
console.log(deep.map.get('key')); // 'value' ✅
\`\`\`

### 3.4 原生 API：structuredClone()

\`\`\`javascript
// 浏览器原生深拷贝 API（现代浏览器支持）
const obj = { 
  a: 1, 
  b: { c: 2 }, 
  date: new Date(),
  map: new Map([['key', 'value']]),
  set: new Set([1, 2, 3])
};

const deep = structuredClone(obj);

console.log(deep.a);       // 1 ✅
console.log(deep.b.c);     // 2 ✅
console.log(deep.date instanceof Date); // true ✅
console.log(deep.map.get('key')); // 'value' ✅
console.log(deep.set.has(1)); // true ✅

// 局限性
console.log(deep.fn);      // undefined ❌ 函数不支持
console.log(deep.symbol);  // undefined ❌ Symbol 不支持
\`\`\`

### 3.5 structuredClone() 支持的类型

| 类型 | 支持 | 说明 |
|------|------|------|
| **基本类型** | ✅ | string, number, boolean, null, undefined |
| **对象/数组** | ✅ | 递归复制 |
| **Date** | ✅ | 保持 Date 类型 |
| **RegExp** | ✅ | 保持 RegExp 类型 |
| **Map/Set** | ✅ | 保持 Map/Set 类型 |
| **循环引用** | ✅ | 自动处理 |
| **Function** | ❌ | 不支持 |
| **Symbol** | ❌ | 不支持 |
| **DOM 节点** | ❌ | 不支持 |
| **Error 对象** | ❌ | 不支持 |

---

## 四、深拷贝的边界情况：循环引用与特殊对象

### 4.1 循环引用问题

\`\`\`javascript
// ❌ 循环引用导致 JSON.stringify 报错
const obj = { a: 1 };
obj.self = obj; // 循环引用

JSON.stringify(obj); 
// TypeError: Converting circular structure to JSON
\`\`\`

### 4.2 使用 WeakMap 处理循环引用

\`\`\`javascript
// 使用 WeakMap 记录已拷贝的对象
function deepClone(obj, map = new WeakMap()) {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  
  // 如果已经拷贝过，直接返回
  if (map.has(obj)) {
    return map.get(obj);
  }
  
  // 创建新对象/数组
  const clone = Array.isArray(obj) ? [] : {};
  
  // 记录到 map 中
  map.set(obj, clone);
  
  // 递归拷贝
  for (const key in obj) {
    if (obj.hasOwnProperty(key)) {
      clone[key] = deepClone(obj[key], map);
    }
  }
  
  return clone;
}

// 测试循环引用
const obj = { a: 1 };
obj.self = obj;

const deep = deepClone(obj);
console.log(deep.a);     // 1 ✅
console.log(deep.self === deep); // true ✅（循环引用保持）
\`\`\`

### 4.3 处理特殊对象类型

\`\`\`javascript
function deepClone(obj, map = new WeakMap()) {
  // 基本类型直接返回
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  
  // 循环引用处理
  if (map.has(obj)) {
    return map.get(obj);
  }
  
  // Date
  if (obj instanceof Date) {
    const clone = new Date(obj);
    map.set(obj, clone);
    return clone;
  }
  
  // RegExp
  if (obj instanceof RegExp) {
    const clone = new RegExp(obj.source, obj.flags);
    map.set(obj, clone);
    return clone;
  }
  
  // Map
  if (obj instanceof Map) {
    const clone = new Map();
    map.set(obj, clone);
    obj.forEach((value, key) => {
      clone.set(key, deepClone(value, map));
    });
    return clone;
  }
  
  // Set
  if (obj instanceof Set) {
    const clone = new Set();
    map.set(obj, clone);
    obj.forEach(value => {
      clone.add(deepClone(value, map));
    });
    return clone;
  }
  
  // Array
  if (Array.isArray(obj)) {
    const clone = [];
    map.set(obj, clone);
    for (let i = 0; i < obj.length; i++) {
      clone[i] = deepClone(obj[i], map);
    }
    return clone;
  }
  
  // 普通对象
  const clone = {};
  map.set(obj, clone);
  for (const key in obj) {
    if (obj.hasOwnProperty(key)) {
      clone[key] = deepClone(obj[key], map);
    }
  }
  
  return clone;
}

// 测试特殊对象
const obj = {
  date: new Date('2024-01-01'),
  regex: /test/g,
  map: new Map([['key', 'value']]),
  set: new Set([1, 2, 3]),
  nested: { a: 1 }
};

const deep = deepClone(obj);
console.log(deep.date instanceof Date); // true ✅
console.log(deep.regex instanceof RegExp); // true ✅
console.log(deep.map.get('key')); // 'value' ✅
console.log(deep.set.has(2)); // true ✅
console.log(deep.nested === obj.nested); // false ✅（深拷贝）
\`\`\`

---

## 五、手写深拷贝：完整实现

### 5.1 完整实现代码

\`\`\`javascript
/**
 * 深拷贝函数
 * @param {any} obj - 需要拷贝的对象
 * @param {WeakMap} map - 用于处理循环引用的 WeakMap
 * @returns {any} - 拷贝后的对象
 */
function deepClone(obj, map = new WeakMap()) {
  // 基本类型和函数直接返回
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  
  // 循环引用处理
  if (map.has(obj)) {
    return map.get(obj);
  }
  
  // Date 对象
  if (obj instanceof Date) {
    const clone = new Date(obj.getTime());
    map.set(obj, clone);
    return clone;
  }
  
  // RegExp 对象
  if (obj instanceof RegExp) {
    const clone = new RegExp(obj.source, obj.flags);
    map.set(obj, clone);
    return clone;
  }
  
  // Map 对象
  if (obj instanceof Map) {
    const clone = new Map();
    map.set(obj, clone);
    obj.forEach((value, key) => {
      clone.set(deepClone(key, map), deepClone(value, map));
    });
    return clone;
  }
  
  // Set 对象
  if (obj instanceof Set) {
    const clone = new Set();
    map.set(obj, clone);
    obj.forEach(value => {
      clone.add(deepClone(value, map));
    });
    return clone;
  }
  
  // Array 对象
  if (Array.isArray(obj)) {
    const clone = [];
    map.set(obj, clone);
    for (let i = 0; i < obj.length; i++) {
      clone[i] = deepClone(obj[i], map);
    }
    return clone;
  }
  
  // 普通对象（包括自定义类实例）
  const clone = Object.create(Object.getPrototypeOf(obj));
  map.set(obj, clone);
  
  // 获取所有可枚举属性（包括 Symbol）
  const keys = [...Object.keys(obj), ...Object.getOwnPropertySymbols(obj)];
  
  for (const key of keys) {
    if (obj.hasOwnProperty(key)) {
      clone[key] = deepClone(obj[key], map);
    }
  }
  
  return clone;
}
\`\`\`

### 5.2 测试用例

\`\`\`javascript
// 测试 1：基本类型
deepClone(1);        // 1 ✅
deepClone('hello');  // 'hello' ✅
deepClone(null);     // null ✅

// 测试 2：普通对象
const obj = { a: 1, b: { c: 2 } };
const clone = deepClone(obj);
clone.b.c = 20;
console.log(obj.b.c); // 2 ✅

// 测试 3：循环引用
const circular = { a: 1 };
circular.self = circular;
const circularClone = deepClone(circular);
console.log(circularClone.self === circularClone); // true ✅

// 测试 4：特殊对象
const special = {
  date: new Date(),
  regex: /test/gi,
  map: new Map([['key', 'value']]),
  set: new Set([1, 2, 3])
};
const specialClone = deepClone(special);
console.log(specialClone.date instanceof Date); // true ✅
console.log(specialClone.regex instanceof RegExp); // true ✅
console.log(specialClone.map.get('key')); // 'value' ✅
console.log(specialClone.set.has(2)); // true ✅
\`\`\`

---

## 六、性能对比与优化策略

### 6.1 拷贝方法性能对比

\`\`\`javascript
// 测试对象（1000 个嵌套对象）
function createDeepObject(levels) {
  if (levels === 0) {
    return { value: Math.random() };
  }
  return { nested: createDeepObject(levels - 1) };
}

const testObj = createDeepObject(10);

// 性能测试
console.time('JSON.stringify');
JSON.parse(JSON.stringify(testObj));
console.timeEnd('JSON.stringify'); // ~1ms

console.time('structuredClone');
structuredClone(testObj);
console.timeEnd('structuredClone'); // ~0.5ms

console.time('lodash.cloneDeep');
cloneDeep(testObj);
console.timeEnd('lodash.cloneDeep'); // ~2ms

console.time('custom deepClone');
deepClone(testObj);
console.timeEnd('custom deepClone'); // ~3ms
\`\`\`

### 6.2 性能对比表

| 方法 | 速度 | 功能完整性 | 循环引用 | 特殊对象 |
|------|------|------------|----------|----------|
| **JSON.parse(JSON.stringify())** | 最快 | 一般 | ❌ | 有限 |
| **structuredClone()** | 快 | 较好 | ✅ | 较好 |
| **lodash.cloneDeep()** | 中等 | 最好 | ✅ | 最好 |
| **自定义 deepClone()** | 较慢 | 较好 | ✅ | 可扩展 |

### 6.3 优化策略

\`\`\`javascript
// 优化 1：缓存已拷贝对象（WeakMap）
// 优化 2：优先使用原生 API
function optimizedClone(obj) {
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(obj);
    } catch (e) {
      // 不支持的类型，回退到其他方法
    }
  }
  
  // 回退到 JSON 方法（不包含特殊对象时）
  if (!hasSpecialTypes(obj)) {
    return JSON.parse(JSON.stringify(obj));
  }
  
  // 使用自定义实现
  return deepClone(obj);
}

// 优化 3：针对特定场景的拷贝
function cloneArray(arr) {
  return arr.map(item => 
    typeof item === 'object' ? { ...item } : item
  );
}

// 优化 4：避免不必要的深拷贝
// 如果只需要读取数据，不需要拷贝
// 如果只修改第一层，使用浅拷贝即可
\`\`\`

---

## 七、实战应用：常见场景与最佳实践

### 7.1 场景 1：状态管理

\`\`\`javascript
// Vuex/Pinia 中的状态拷贝
const state = {
  user: { name: 'Alice', age: 25 },
  settings: { theme: 'dark' }
};

// 修改前深拷贝，用于撤销操作
const snapshot = deepClone(state);

// 修改状态
state.user.name = 'Bob';

// 撤销到快照
Object.assign(state, deepClone(snapshot));
\`\`\`

### 7.2 场景 2：表单数据

\`\`\`javascript
// 表单数据编辑
const originalData = { name: 'Alice', address: { city: 'Beijing' } };

// 深拷贝用于编辑，不影响原始数据
const formData = deepClone(originalData);

// 用户编辑表单
formData.name = 'Bob';
formData.address.city = 'Shanghai';

// 提交后更新原始数据
Object.assign(originalData, formData);
\`\`\`

### 7.3 场景 3：递归算法

\`\`\`javascript
// 树结构处理
const tree = {
  id: 1,
  name: 'Root',
  children: [
    { id: 2, name: 'Child 1', children: [] },
    { id: 3, name: 'Child 2', children: [{ id: 4, name: 'Grandchild', children: [] }] }
  ]
};

// 深拷贝树结构，用于拖拽操作
const newTree = deepClone(tree);
\`\`\`

### 7.4 场景 4：测试数据

\`\`\`javascript
// 单元测试中的数据隔离
const testData = {
  users: [{ id: 1, name: 'Alice' }],
  config: { debug: true }
};

// 每个测试用例使用独立的拷贝
const test1Data = deepClone(testData);
const test2Data = deepClone(testData);

test1Data.users[0].name = 'Bob';
console.log(test2Data.users[0].name); // 'Alice'（不受影响）
\`\`\`

---

## 八、面试视角：常见追问与回答层次

### 8.1 关键词速查

| 关键词 | 说明 | 面试指向 |
|--------|------|---------|
| **浅拷贝** | 只复制第一层 | 基础概念 |
| **深拷贝** | 递归复制所有层级 | 核心概念 |
| **循环引用** | 对象引用自身 | 边界处理 |
| **WeakMap** | 处理循环引用 | 高级特性 |
| **JSON.stringify** | 简单深拷贝 | 工程实践 |
| **structuredClone** | 原生深拷贝 API | 现代浏览器 |
| **Lodash.cloneDeep** | 完整深拷贝 | 工程实践 |

### 8.2 分层次回答范例

#### Q：深拷贝和浅拷贝的区别是什么？

**合格回答（P5）**：
> 浅拷贝只复制第一层属性，嵌套对象仍然是引用；深拷贝递归复制所有层级，嵌套对象也是新的副本。浅拷贝可以使用展开运算符或 Object.assign，深拷贝可以使用 JSON.parse(JSON.stringify())。

**良好回答（P6）**：
> 浅拷贝和深拷贝的核心区别在于对嵌套对象的处理：浅拷贝只复制对象的第一层属性，嵌套对象仍然共享同一引用，修改嵌套对象会影响原对象；深拷贝递归复制对象的所有层级，嵌套对象也是全新的副本，完全独立于原对象。常用的浅拷贝方法有 Object.assign()、展开运算符、Array.slice()；深拷贝方法有 JSON.parse(JSON.stringify())、structuredClone()、Lodash.cloneDeep()。

**优秀回答（P6+/P7）**：
> 浅拷贝和深拷贝的本质区别在于**引用关系**：浅拷贝创建新对象，但嵌套对象仍然指向原对象的引用，修改嵌套对象会影响原对象；深拷贝递归创建所有层级的新对象，完全切断与原对象的引用关系。实现层面，浅拷贝可以通过 Object.assign()、展开运算符、Array.slice() 等方法，它们只遍历第一层属性；深拷贝需要递归遍历所有层级。需要注意边界情况：JSON.parse(JSON.stringify()) 无法处理循环引用、函数、Symbol、Date 等特殊对象；structuredClone() 原生支持循环引用和大部分特殊对象，但不支持函数和 Symbol；Lodash.cloneDeep() 功能最完整。手写深拷贝时，需要使用 WeakMap 处理循环引用，针对 Date、RegExp、Map、Set 等特殊对象进行类型判断和处理。

#### Q：手写深拷贝函数

**优秀回答**：

\`\`\`javascript
function deepClone(obj, map = new WeakMap()) {
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }
  
  if (map.has(obj)) {
    return map.get(obj);
  }
  
  if (obj instanceof Date) {
    const clone = new Date(obj);
    map.set(obj, clone);
    return clone;
  }
  
  if (obj instanceof RegExp) {
    const clone = new RegExp(obj.source, obj.flags);
    map.set(obj, clone);
    return clone;
  }
  
  if (obj instanceof Map) {
    const clone = new Map();
    map.set(obj, clone);
    obj.forEach((v, k) => clone.set(deepClone(k, map), deepClone(v, map)));
    return clone;
  }
  
  if (obj instanceof Set) {
    const clone = new Set();
    map.set(obj, clone);
    obj.forEach(v => clone.add(deepClone(v, map)));
    return clone;
  }
  
  const clone = Array.isArray(obj) ? [] : {};
  map.set(obj, clone);
  
  for (const key in obj) {
    if (obj.hasOwnProperty(key)) {
      clone[key] = deepClone(obj[key], map);
    }
  }
  
  return clone;
}
\`\`\`

#### Q：如何处理循环引用？

**优秀回答**：
> 处理循环引用的核心是**记录已拷贝的对象**，当遇到重复引用时直接返回已拷贝的对象。常用的方法是使用 WeakMap：在拷贝对象前检查 WeakMap 中是否已有该对象，如果有则直接返回；如果没有则创建新对象并记录到 WeakMap 中，然后递归拷贝其属性。使用 WeakMap 的优点是它不会阻止垃圾回收，因为 WeakMap 的键是弱引用，当原对象被垃圾回收时，WeakMap 中的条目也会自动清理，避免内存泄漏。

#### Q：JSON.parse(JSON.stringify()) 有什么局限性？

**优秀回答**：
> JSON.parse(JSON.stringify()) 是最简单的深拷贝方法，但有以下局限性：1）无法处理循环引用，会抛出 TypeError；2）函数会被忽略；3）Symbol 会被忽略；4）Date 对象会被转为字符串；5）RegExp 对象会被转为空对象；6）Map/Set 会被转为普通对象或数组；7）undefined 属性会被忽略；8）自定义类实例会丢失原型链。因此，在处理包含这些特殊类型的对象时，需要使用 structuredClone()、Lodash.cloneDeep() 或自定义深拷贝函数。

---

## 九、最佳实践：Do's and Don'ts

### 9.1 拷贝原则

\`\`\`
✅ DOs                                      ❌ DON'Ts
────────────────────────────────────────────────────────────
✅ 根据场景选择拷贝方式                        ❌ 所有场景都使用深拷贝
✅ 优先使用原生 API（structuredClone）          ❌ 手写深拷贝时不处理循环引用
✅ 需要完整功能时使用 Lodash.cloneDeep          ❌ 使用 JSON 方法处理特殊对象
✅ 使用 WeakMap 处理循环引用                    ❌ 使用普通 Map 导致内存泄漏
✅ 只在必要时进行深拷贝                        ❌ 频繁深拷贝大对象
✅ 了解各种方法的局限性                        ❌ 假设所有方法都能处理所有类型
\`\`\`

### 9.2 工程实践

\`\`\`javascript
// ✅ 推荐：优先使用 structuredClone
function clone(obj) {
  if (typeof structuredClone === 'function') {
    return structuredClone(obj);
  }
  return JSON.parse(JSON.stringify(obj));
}

// ✅ 推荐：使用 Lodash 处理复杂场景
import cloneDeep from 'lodash/cloneDeep';
const deep = cloneDeep(obj);

// ✅ 推荐：针对特定场景优化
function cloneFormData(data) {
  // 表单数据通常不包含特殊对象
  return JSON.parse(JSON.stringify(data));
}

// ✅ 推荐：避免不必要的拷贝
function processData(data) {
  // 如果只读取，不需要拷贝
  return data.map(item => item.value);
}

// ✅ 推荐：状态管理中的拷贝
const snapshot = cloneDeep(state); // 保存快照
Object.assign(state, snapshot);   // 恢复快照
\`\`\`

---

## 十、总结与知识图谱

### 10.1 深拷贝与浅拷贝架构图

\`\`\`
对象拷贝策略
    │
    ├── 浅拷贝（Shallow Copy）
    │     ├── 原理：只复制第一层属性
    │     ├── 方法：Object.assign(), 展开运算符, Array.slice()
    │     ├── 特点：嵌套对象共享引用
    │     └── 适用：简单对象、只读操作
    │
    └── 深拷贝（Deep Copy）
          ├── 原理：递归复制所有层级
          ├── 方法：
          │     ├── JSON.parse(JSON.stringify()) - 简单但有局限
          │     ├── structuredClone() - 原生支持循环引用
          │     ├── Lodash.cloneDeep() - 功能最完整
          │     └── 自定义实现 - 可扩展
          ├── 边界处理：
          │     ├── 循环引用 → WeakMap
          │     ├── Date → new Date()
          │     ├── RegExp → new RegExp()
          │     └── Map/Set → 新实例
          └── 适用：复杂对象、状态管理、数据隔离
\`\`\`

### 10.2 核心流程

\`\`\`
深拷贝流程：
1. 检查是否为基本类型 → 直接返回
2. 检查是否为循环引用 → 返回已拷贝对象
3. 检查特殊类型（Date/RegExp/Map/Set）→ 创建新实例
4. 创建新对象/数组
5. 记录到 WeakMap
6. 遍历所有属性，递归拷贝
7. 返回拷贝对象

浅拷贝流程：
1. 创建新对象/数组
2. 遍历第一层属性
3. 直接赋值（嵌套对象为引用）
4. 返回拷贝对象
\`\`\`

---

> **更新日志**
> - 2026-07-01: 从基础版升级为深度解析版本，增加边界情况处理、手写实现、性能对比和面试问答`;export{n as default};
