const n=`---
title: "JavaScript 数据类型与类型检测：从内存布局到判断原理"
category: "JavaScript"
tags: ["数据类型", "typeof", "instanceof", "Object.prototype.toString", "类型转换"]
difficulty: "中等"
---

# JavaScript 数据类型与类型检测：从内存布局到判断原理

## 一、JavaScript 的数据类型体系

### 1.1 类型总览

JavaScript 共有 **7 种基本类型（Primitive Types）** 和 **1 种引用类型（Object Type）**：

\`\`\`
JavaScript Types
├── 基本类型（Primitive / 值类型）
│   ├── undefined     —— 未定义
│   ├── null          —— 空值
│   ├── boolean       —— 布尔值
│   ├── number        —— 数字（包括 NaN、Infinity）
│   ├── string        —— 字符串
│   ├── symbol        —— 符号（ES6 新增）
│   └── bigint        —— 大整数（ES2020 新增）
│
└── 引用类型（Object / 引用类型）
    ├── Object        —— 普通对象
    ├── Array         —— 数组
    ├── Function      —— 函数
    ├── Date          —— 日期
    ├── RegExp        —— 正则
    ├── Map / WeakMap —— 映射（ES6）
    ├── Set / WeakSet —— 集合（ES6）
    ├── Promise       —— 异步（ES6）
    └── ...           —— 其他内置对象
\`\`\`

> **面试关键词**：最新的 ECMAScript 规范定义了 **8 种类型**（7 种基本 + 1 种引用），或者细分为 **9 种**（把 Object 拆分为普通对象和函数）。提问时建议说 "7 种基本类型 + Object"。

### 1.2 基本类型 vs 引用类型的本质区别

\`\`\`javascript
// 基本类型：存储在栈内存，值直接不可变
let a = 10;
let b = a;    // 拷贝的是值本身
b = 20;
console.log(a); // 10 — a 不受影响

// 引用类型：存储在堆内存，变量存的是引用地址
let obj1 = { value: 10 };
let obj2 = obj1;    // 拷贝的是引用地址
obj2.value = 20;
console.log(obj1.value); // 20 — 指向同一对象！

// 字符串虽然是基本类型，但表现像对象（有方法）
// 这是因为 JS 在访问字符串方法时做了「包装对象」的自动转换
const str = 'hello';
console.log(str.length);            // 5 — 自动包装为 String 对象
str.toUpperCase();                  // 自动包装 → 调用方法 → 销毁包装对象
\`\`\`

**内存模型对比：**

| 类型 | 存储位置 | 赋值行为 | 比较方式 | 动态属性 |
|------|---------|---------|---------|---------|
| 基本类型 | 栈（Stack） | 按值拷贝 | 按值比较 | 不可添加 |
| 引用类型 | 堆（Heap） | 按引用拷贝 | 按引用比较 | 可动态添加 |

\`\`\`javascript
// 值比较 vs 引用比较
console.log(10 === 10);           // true — 基本类型比较值
console.log('abc' === 'abc');     // true — 字符串比较值
console.log({} === {});           // false — 引用类型比较地址
console.log([] === []);           // false — 每个 [] 都是新对象
\`\`\`

### 1.3 typeof 对基本类型的返回值

\`\`\`javascript
console.log(typeof undefined);     // "undefined"
console.log(typeof true);          // "boolean"
console.log(typeof 42);            // "number"
console.log(typeof 42n);           // "bigint"
console.log(typeof 'hello');       // "string"
console.log(typeof Symbol());      // "symbol"

// ⚠️ 两个特殊值
console.log(typeof null);           // "object" — 历史遗留 Bug！
console.log(typeof NaN);            // "number" — NaN 是 number 类型
console.log(NaN === NaN);           // false — NaN 是唯一不等于自身的值
\`\`\`

**null 的 typeof 为什么是 "object"？**

> 这是 JavaScript 的第一个 Bug，源自 1995 年 Brendan Eich 的设计。对象在底层以 **类型标识 + 值** 的方式存储，对象的类型标识为 \`000\`，而 \`null\` 作为空指针（\`0x00\`），其低位表示也是 \`000\`，于是被 \`typeof\` 误判为 \`"object"\`。这个 Bug 因为已有大量代码依赖此行为，**永不修复**。

---

## 二、三种类型判断方式详解

### 2.1 typeof 运算符

**适用场景**：判断**基本类型**和**函数**

\`\`\`javascript
// ✅ 擅长：精确判断基本类型
typeof undefined;     // "undefined"
typeof true;          // "boolean"
typeof 42;            // "number"
typeof 'hello';       // "string"
typeof Symbol();      // "symbol"
typeof 42n;           // "bigint"

// ✅ 擅长：判断函数
typeof function(){};  // "function"
typeof class Foo{};   // "function"
typeof async () => {};// "function"

// ❌ 不擅长：对象类型无法细分
typeof {};            // "object"
typeof [];            // "object"   ← 无法知道是数组
typeof null;          // "object"   ← 历史 Bug
typeof new Date();    // "object"   ← 无法知道是 Date
typeof /regexp/;      // "object"   ← （有些引擎返回 "function"）
typeof new Map();     // "object"

// ⚠️ typeof 未声明变量不会报错（安全特性）
typeof undeclaredVar; // "undefined" — 不会抛 ReferenceError
\`\`\`

| 表达式 | 结果 | 说明 |
|--------|------|------|
| \`typeof undeclared\` | \`"undefined"\` | 未声明变量，安全 |
| \`typeof null\` | \`"object"\` | 历史 Bug |
| \`typeof []\` | \`"object"\` | 无法区分数组 |
| \`typeof NaN\` | \`"number"\` | NaN 是数字类型 |
| \`typeof document.all\` | \`"undefined"\` | 浏览器规范特殊行为 |

> **面试加分**：提 \`typeof document.all === "undefined"\` 这个「违背直觉」但在规范中有明确说明的特殊案例

### 2.2 instanceof 运算符

**适用场景**：判断对象是否属于某个**构造函数/类**，即检测原型链关系

\`\`\`javascript
// 原理：检查 constructor.prototype 是否在对象的原型链上
[] instanceof Array;         // true
[] instanceof Object;        // true — 数组也是对象
{} instanceof Object;        // true
new Date() instanceof Date;  // true
new Date() instanceof Object;// true
/reg/ instanceof RegExp;     // true

// ❌ 基本类型无法使用 instanceof
'hello' instanceof String;   // false — 基本类型不是对象
42 instanceof Number;        // false
true instanceof Boolean;     // false

// ✅ 包装对象可以
new String('hello') instanceof String;   // true
new Number(42) instanceof Number;        // true
new Boolean(true) instanceof Boolean;    // true

// ⚠️ 跨 iframe / 跨 realm 问题
// iframe A 中的 [] 不是 iframe B 中的 Array 的实例
// [] instanceof iframeB.Array → false（哪怕行为完全一样）

// ⚠️ 可以手动干扰 instanceof
function FakeArray() {}
FakeArray.prototype = Array.prototype;
const fake = new FakeArray();
fake instanceof Array; // true — 因为原型链被篡改了！
\`\`\`

**instanceof 的原理模拟：**

\`\`\`javascript
function myInstanceof(obj, constructor) {
  // 基本类型直接返回 false
  if (typeof obj !== 'object' || obj === null) return false;
  
  let proto = Object.getPrototypeOf(obj);
  const prototype = constructor.prototype;
  
  while (proto !== null) {
    if (proto === prototype) return true;
    proto = Object.getPrototypeOf(proto);
  }
  return false;
}
\`\`\`

**Symbol.hasInstance 自定义 instanceof 行为：**

\`\`\`javascript
class MyClass {
  static [Symbol.hasInstance](instance) {
    return Array.isArray(instance);
  }
}

[] instanceof MyClass; // true（因为自定义了规则）
\`\`\`

> **面试关键词**：instanceof 检查的是原型链关系，不是实际类型。跨 realm 问题和 Symbol.hasInstance 属于进阶考察点。

### 2.3 Object.prototype.toString.call()

**适用场景**：**最精确**的类型判断，适合任何场景

\`\`\`javascript
const toString = Object.prototype.toString;

toString.call(undefined);     // "[object Undefined]"
toString.call(null);          // "[object Null]"
toString.call(true);          // "[object Boolean]"
toString.call(42);            // "[object Number]"
toString.call('hello');       // "[object String]"
toString.call(Symbol());      // "[object Symbol]"
toString.call(42n);           // "[object BigInt]"
toString.call({});            // "[object Object]"
toString.call([]);            // "[object Array]"
toString.call(function(){});  // "[object Function]"
toString.call(new Date());    // "[object Date]"
toString.call(/reg/);         // "[object RegExp]"
toString.call(new Map());     // "[object Map]"
toString.call(new Set());     // "[object Set]"
toString.call(new WeakMap()); // "[object WeakMap]"
toString.call(Promise.resolve());// "[object Promise]"
toString.call(new Error());   // "[object Error]"
toString.call(new Int8Array());// "[object Int8Array]"
toString.call(arguments);     // "[object Arguments]"
\`\`\`

**工作原理**：

\`\`\`javascript
// Object.prototype.toString 返回 [[Class]] 内部属性的字符串表示
// 当 toString 被调用时（this 是目标对象）：
// 1. 获取 this 的 [[Class]] 内部属性
// 2. 返回 "[object Xxx]" 格式

// 为什么需要 call？
// 因为数组、函数都重写了自己的 toString 方法
[1,2,3].toString();            // "1,2,3" — 被 Array 重写了
({}).toString();               // "[object Object]"
Object.prototype.toString.call([1,2,3]); // "[object Array]" — 绕过重写
\`\`\`

### 2.4 三者的核心对比

| 维度 | typeof | instanceof | Object.prototype.toString |
|------|--------|-----------|--------------------------|
| **返回结果** | 小写字符串 | boolean | \`"[object Type]"\` |
| **基本类型** | ✅ 精确（除 null） | ❌ 返回 false | ✅ 精确 |
| **对象细分** | ❌ 全返回 "object" | ✅ 检查原型链 | ✅ 精确到具体类型 |
| **跨 realm** | ✅ 不受影响 | ❌ 受限于全局对象 | ✅ 不受影响 |
| **原型篡改** | ✅ 不受影响 | ❌ 原型修改影响结果 | ✅ 不受影响 |
| **语法简便** | ⭐⭐⭐⭐⭐ | ⭐⭐⭐⭐ | ⭐⭐⭐ |
| **性能** | ⭐⭐⭐⭐⭐ | ⭐⭐⭐ | ⭐⭐⭐⭐ |

### 2.5 实际项目中的类型判断工具函数

\`\`\`javascript
// 完善版类型判断
function getType(value) {
  // typeof 优先处理基本类型
  const type = typeof value;
  if (type !== 'object') return type;
  
  // null 的特殊处理
  if (value === null) return 'null';
  
  // 对象类型用 toString 精确判断
  return Object.prototype.toString.call(value).slice(8, -1).toLowerCase();
}

// 测试
getType(undefined);      // "undefined"
getType(null);           // "null"
getType(42);             // "number"
getType('hello');        // "string"
getType(true);           // "boolean"
getType(Symbol());       // "symbol"
getType(42n);            // "bigint"
getType({});             // "object"
getType([]);             // "array"
getType(new Date());     // "date"
getType(/reg/);          // "regexp"
getType(new Map());      // "map"
getType(new Set());      // "set"
getType(Promise.resolve());// "promise"
\`\`\`

---

## 三、特殊值与边界情况

### 3.1 NaN 的检测

\`\`\`javascript
// NaN 是唯一不等于自身的值
NaN === NaN;  // false
NaN == NaN;   // false

// 判断方式
isNaN(NaN);               // true — 但有隐式转换问题
isNaN('abc');             // true — 'abc' 先被转成数字，转换失败返回 true
Number.isNaN(NaN);        // true — ES6 推荐，不会隐式转换
Number.isNaN('abc');      // false — 不会强制转换

Object.prototype.toString.call(NaN); // "[object Number]"
typeof NaN;                          // "number"

// 最可靠的手动检测
function isReallyNaN(value) {
  return typeof value === 'number' && isNaN(value);
  // 或
  return value !== value; // 利用 NaN !== NaN 的特性
}
\`\`\`

### 3.2 undefined vs null 的区别

| 维度 | undefined | null |
|------|-----------|------|
| **语义** | 声明未赋值 | 显式空值 |
| **类型** | \`"undefined"\` | \`"object"\`（typeof） |
| **转为数字** | \`NaN\` | \`0\` |
| **JSON 序列化** | 被忽略/变为 \`null\` | 保留为 \`null\` |
| **转为布尔** | \`false\` | \`false\` |

\`\`\`javascript
// 实际差异
JSON.stringify({a: undefined, b: null});   // '{"b":null}' — undefined 被跳过
Number(undefined) + 1;                     // NaN
Number(null) + 1;                          // 1

// 最佳实践：用 == null 同时判断 undefined 和 null
function isNullOrUndefined(value) {
  return value == null; // 注意是 ==，不是 ===
}
// 等价于 value === null || value === undefined
\`\`\`

### 3.3 包装对象（Wrapper Objects）

\`\`\`javascript
// JS 为基本类型提供了对应的包装对象
// 基本类型: string, number, boolean, symbol, bigint
// 包装对象: String, Number, Boolean, Symbol, BigInt

// 包装对象的陷阱
const bool = false;
const wrappedBool = new Boolean(false);

if (bool) {
  console.log('不会执行'); // false 是假值
}

if (wrappedBool) {
  console.log('会执行！'); // 包装对象永远是 truthy！
}

// 比较
console.log(false === new Boolean(false)); // false
console.log(false == new Boolean(false));  // true（隐式转换）

// ✅ 实践原则：永远不要用 new 创建基本类型的包装对象
// 但如果需要用它们的方法，JS 会自动包装
\`\`\`

### 3.4 Symbol.toStringTag 自定义类型标签

\`\`\`javascript
// ES6 允许自定义 Object.prototype.toString 的输出
class CustomClass {
  get [Symbol.toStringTag]() {
    return 'CustomClass';
  }
}

const obj = new CustomClass();
Object.prototype.toString.call(obj); // "[object CustomClass]"

// 内置对象也使用了这个机制
console.log(Math[Symbol.toStringTag]); // "Math"
console.log(JSON[Symbol.toStringTag]); // "JSON"
console.log(Map.prototype[Symbol.toStringTag]); // "Map"
\`\`\`

---

## 四、数据类型转换

### 4.1 隐式类型转换

\`\`\`javascript
// 数字 → 字符串
1 + '2';           // "12" — 数字优先转为字符串
\`\${1}2\`;           // "12" — 模板字符串
'2' + 1;           // "21" — 只要有字符串就是拼接

// 字符串 → 数字（算术运算）
'5' - 2;           // 3
'5' * 2;           // 10
'5' / 2;           // 2.5
+'42';             // 42 — 一元正号
'5' + 2;           // "52" — + 号例外：字符串拼接优先

// 对象 → 基本类型
[] + [];           // "" — 两个空数组转字符串再拼接
[] + {};           // "[object Object]"
{} + [];           // 0 — {} 被当成代码块，+[] 被解析为一元正号
{} + {};           // NaN — 浏览器差异，Chrome 输出 "[object Object][object Object]"
\`\`\`

**隐式转换规则优先级：**

\`\`\`
字符串拼接（+ 有字符串） > 数字运算（- * / %） > 布尔比较（if/&&/||）
\`\`\`

### 4.2 显式类型转换

\`\`\`javascript
// 转字符串
String(123);        // "123"
(123).toString();   // "123"
String(null);       // "null"
String(undefined);  // "undefined"

// 转数字
Number('123');      // 123
Number('');         // 0
Number('abc');      // NaN
parseInt('123abc'); // 123 — 容错解析
parseFloat('3.14px');// 3.14
+'42';              // 42 — 一元正号
~~3.14;             // 3 — 位运算截断（等价于 Math.floor 但不完全等同）

// 转布尔
Boolean(0);         // false
Boolean('');        // false
Boolean(null);      // false
Boolean(undefined); // false
Boolean(NaN);       // false
Boolean([]);        // true — 空数组是 truthy！
Boolean({});        // true — 空对象是 truthy！

// !! 快捷转换
!!1;                // true
!!0;                // false
\`\`\`

### 4.3 == 的隐式转换陷阱

\`\`\`javascript
// == 的抽象相等比较（有 12 步复杂规则）
null == undefined;  // true — 特殊规则
null == 0;          // false
undefined == 0;     // false

'' == 0;            // true — 空串转数字为 0
' ' == 0;           // true — 空格字符串转数字为 0
'\\n' == 0;          // true — 换行符转数字为 0
'abc' == NaN;       // false — NaN != NaN

[] == 0;            // true — [] 先转 ''，再转 0
[] == '';           // true — [] 转 ''，然后 '' == ''
[] == false;        // true — [] → '' → 0, false → 0
[1] == true;        // true — [1] → '1' → 1, true → 1
[1,2] == '1,2';     // true — [1,2] → '1,2'

// ✅ 黄金法则：永远使用 ===
// 明确需要宽松比较时，只用于 null == null 或 value == null（同时检查 null/undefined）
\`\`\`

---

## 五、实战场景

### 5.1 完整类型判断工具库

\`\`\`javascript
const Type = {
  // 获取精确类型名
  get(value) {
    return Object.prototype.toString.call(value).slice(8, -1).toLowerCase();
  },
  
  // 常见类型判断
  isString(value)    { return typeof value === 'string'; },
  isNumber(value)    { return typeof value === 'number' && !isNaN(value); },
  isBoolean(value)   { return typeof value === 'boolean'; },
  isUndefined(value) { return typeof value === 'undefined'; },
  isNull(value)      { return value === null; },
  isSymbol(value)    { return typeof value === 'symbol'; },
  isBigInt(value)    { return typeof value === 'bigint'; },
  isFunction(value)  { return typeof value === 'function'; },
  
  isArray(value)     { return Array.isArray(value); },
  isDate(value)      { return this.get(value) === 'date'; },
  isRegExp(value)    { return this.get(value) === 'regexp'; },
  isMap(value)       { return this.get(value) === 'map'; },
  isSet(value)       { return this.get(value) === 'set'; },
  isPromise(value)   { return this.get(value) === 'promise'; },
  isError(value)     { return this.get(value) === 'error'; },
  isObject(value)    { return value !== null && typeof value === 'object'; },
  
  // 空值判断
  isNil(value)       { return value == null; }, // null || undefined
  isEmpty(value) {
    if (value == null) return true;
    if (typeof value === 'string' || Array.isArray(value)) return value.length === 0;
    if (typeof value === 'object') return Object.keys(value).length === 0;
    return false;
  },
  
  // 数字相关的特殊判断
  isNaN(value)       { return typeof value === 'number' && isNaN(value); },
  isFinite(value)    { return typeof value === 'number' && Number.isFinite(value); },
  isInteger(value)   { return typeof value === 'number' && Number.isInteger(value); },
  isPlainObject(value) { return this.get(value) === 'object'; },
};
\`\`\`

### 5.2 深拷贝中的类型处理

\`\`\`javascript
function deepClone(value, cache = new WeakMap()) {
  // 基本类型直接返回
  if (typeof value !== 'object' || value === null) return value;
  
  // 防止循环引用
  if (cache.has(value)) return cache.get(value);
  
  // 处理特殊对象类型
  const type = Object.prototype.toString.call(value);
  
  // 日期
  if (type === '[object Date]') return new Date(value.getTime());
  
  // 正则
  if (type === '[object RegExp]') {
    const flags = value.flags;
    return new RegExp(value.source, flags);
  }
  
  // Map
  if (type === '[object Map]') {
    const cloned = new Map();
    cache.set(value, cloned);
    value.forEach((v, k) => cloned.set(deepClone(k, cache), deepClone(v, cache)));
    return cloned;
  }
  
  // Set
  if (type === '[object Set]') {
    const cloned = new Set();
    cache.set(value, cloned);
    value.forEach(v => cloned.add(deepClone(v, cache)));
    return cloned;
  }
  
  // 普通对象或数组
  const result = Array.isArray(value) ? [] : {};
  cache.set(value, result);
  
  for (const key of Object.keys(value)) {
    result[key] = deepClone(value[key], cache);
  }
  
  // Symbol 属性（特殊处理）
  for (const symbol of Object.getOwnPropertySymbols(value)) {
    result[symbol] = deepClone(value[symbol], cache);
  }
  
  return result;
}
\`\`\`

### 5.3 性能考量

\`\`\`javascript
// 性能基准（Chrome V8，百万次调用取均值）
// typeof:         ~0.01μs  — 极快（CPU 原生指令级操作）
// Array.isArray:  ~0.03μs  — 略慢但专门优化
// instanceof:     ~0.1μs   — 需要遍历原型链
// toString.call:  ~0.3μs   — 最慢但最精确

// 选择策略
function isArray(value) {
  // 优先 Array.isArray（最快、最可靠）
  return Array.isArray(value);
}

function isArrayFallback(value) {
  // 兼容旧环境
  return Object.prototype.toString.call(value) === '[object Array]';
}

// 批量判断时的优化
// ❌ 每次调用 toString
items.map(item => Object.prototype.toString.call(item));

// ✅ 缓存 toString 引用
const toString = Object.prototype.toString;
items.map(item => toString.call(item));
\`\`\`

---

## 六、面试要点

### 6.1 高频问题层级

| 层级 | 问题 | 期望 |
|------|------|------|
| 入门 | JS 有哪些数据类型？typeof 的返回值有哪些？ | 熟记 7+1 种类型 |
| 中等 | \`typeof null\` 为什么是 "object"？三种类型判断方式的区别 | 理解原理和各自缺陷 |
| 进阶 | 如何判断一个变量是数组？跨 iframe 怎么处理？Symbol.toStringTag 是什么？ | 掌握边界情况和高级 API |
| 深入 | V8 中类型的底层表示（Smi/HeapNumber/MutableHeapNumber） | 引擎级理解 |

### 6.2 合格 vs 优秀

**合格回答**：
- 能列出 7 种基本类型和 Object
- 知道 typeof null 是 "object"
- 能用 Array.isArray 判断数组
- 知道 \`===\` 优于 \`==\`

**优秀回答**：
- 能解释 typeof null 为 "object" 的底层原因（类型标识位 000）
- 能讲清 instanceof 的跨 realm 问题及解决方案
- 知道 Symbol.toStringTag 可以自定义 toString 输出
- 能写出一个完善的全类型判断函数
- 了解 V8 中 Smi（小整数）和 HeapNumber 的区别

### 6.3 常见追问

1. **如何判断一个变量是否为数组？** \`Array.isArray()\` 最可靠；或用 \`Object.prototype.toString.call()\` 作为 polyfill
2. **typeof 为什么不能判断 null？** 历史 Bug，null 的空指针标识（0x00）与对象的类型标识（000）冲突
3. **null 和 undefined 的区别？** 语义上「未赋值」vs「空值」，typeof 结果不同，JSON 序列化行为不同
4. **为什么 \`NaN !== NaN\`？** IEEE 754 规范设计，NaN 被设计为与任何值（包括自身）都不相等
5. **跨 iframe 为什么 instanceof 会失效？** 每个 iframe 有独立的全局对象，原型链不同
6. **\`[] == ![]\` 的结果？** \`true\`——右侧 \`![]\` 是 \`false\`，\`[] == false\` 经隐式转换结果为 \`true\`

---

## 七、扩展延伸

### 相关话题

- **[深浅拷贝](deep-shallow-copy.md)** — 理解引用类型才能正确实现拷贝
- **[原型链与继承](prototype-inheritance.md)** — instanceof 的底层依赖原型链
- **[this 绑定](this-binding.md)** — 函数调用方式影响类型检查的上下文
- **[闭包与作用域](closure.md)** — typeof 的暂时性死区（TDZ）行为与作用域有关

### 延伸思考

- **TypeScript 中的类型系统**：TypeScript 的静态类型是编译期概念，与 JS 运行时的动态类型判断完全不同。\`typeof\` 在 TS 中既可以作类型保护（Type Guard），也可以作类型查询（Type Query）。
- **暂存性死区（TDZ）与 typeof**：\`let\` / \`const\` 声明的变量在初始化前使用 \`typeof\` 会抛出 \`ReferenceError\`（而 \`var\` 和未声明变量返回 "undefined"），这是 ES6 的重要区别。
- **BigInt 的兼容性**：BigInt 不能与普通 Number 混用运算（\`1n + 1\` 抛异常），需要显式转换。
- **ES2024 Records & Tuples 提案**：引入不可变的复合类型（类似 Object/Array 但不可变且按值比较），将彻底改变现有的类型体系。`;export{n as default};
