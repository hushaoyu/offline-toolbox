const e=`---
title: "Reflect 对象详解：ES6 元编程的基石"
category: "JavaScript"
tags: ["reflect", "proxy", "meta-programming", "es6", "object-operations"]
difficulty: "中等"
---

# Reflect 对象详解：ES6 元编程的基石

> **本文目标**：深入理解 Reflect 对象的设计思想、核心方法、与 Proxy 的配合使用，以及在框架开发中的实际应用场景。  
> **面试定位**：考察对 ES6 元编程特性的理解，以及 Vue 3 响应式原理的底层知识。

---

## 目录

1. [从问题出发：为什么需要 Reflect？](#一从问题出发为什么需要-reflect)
2. [设计思想：统一的对象操作 API](#二设计思想统一的对象操作-api)
3. [核心方法详解](#三核心方法详解)
4. [与 Proxy 的配合：元编程的黄金搭档](#四与-proxy-的配合元编程的黄金搭档)
5. [Reflect 与 Object 的区别](#五reflect-与-object-的区别)
6. [实战案例：手写简易响应式系统](#六实战案例手写简易响应式系统)
7. [面试视角：常见追问与回答层次](#七面试视角常见追问与回答层次)
8. [最佳实践：Do's and Don'ts](#八最佳实践-dos-and-donts)
9. [总结与知识图谱](#九总结与知识图谱)

---

## 一、从问题出发：为什么需要 Reflect？

### 1.1 传统对象操作的问题

\`\`\`javascript
// 问题 1：API 分散
// 对象操作方法分散在 Object、Function、操作符等不同地方
const obj = {};

// 属性操作
Object.defineProperty(obj, 'name', { value: 'Alice' });
delete obj.name;
'name' in obj;

// 函数调用
const fn = () => 'hello';
fn.call(null);

// 构造函数
new Person('Alice');

// 问题 2：操作符难以组合
// 操作符不能作为函数传递，难以进行函数式编程
function checkProperty(obj, key) {
  return key in obj; // 操作符，不能组合
}

// 问题 3：返回值不统一
// Object.defineProperty 失败时抛出异常，而不是返回布尔值
try {
  Object.defineProperty(obj, 'prop', { value: 1 });
} catch (e) {
  console.log('操作失败');
}
\`\`\`

### 1.2 Reflect 的解决方案

\`\`\`javascript
// ✅ 问题 1：统一 API
const obj = {};

// 属性操作
Reflect.defineProperty(obj, 'name', { value: 'Alice' });
Reflect.deleteProperty(obj, 'name');
Reflect.has(obj, 'name');

// 函数调用
Reflect.apply(fn, null, []);

// 构造函数
Reflect.construct(Person, ['Alice']);

// ✅ 问题 2：函数式调用
const checkProperty = Reflect.has; // 可以作为函数传递

// ✅ 问题 3：统一返回值
if (Reflect.defineProperty(obj, 'prop', { value: 1 })) {
  console.log('操作成功');
} else {
  console.log('操作失败');
}
\`\`\`

---

## 二、设计思想：统一的对象操作 API

### 2.1 元编程与 Reflect

\`\`\`javascript
// 元编程：对程序本身进行编程
// Reflect 提供了一组用于操作对象的"元操作"

// 普通操作（语法层面）
obj.name = 'Alice';

// 元操作（函数层面）
Reflect.set(obj, 'name', 'Alice');

// 元操作的优势：
// 1. 可以作为函数传递和组合
// 2. 返回值统一（布尔值或操作结果）
// 3. 参数明确，易于理解
// 4. 与 Proxy handler 方法一一对应
\`\`\`

### 2.2 Reflect 的设计原则

\`\`\`javascript
// 原则 1：函数式
// 将操作符转换为函数调用
Reflect.has(obj, 'key');    // 替代 'key' in obj
Reflect.deleteProperty(obj, 'key'); // 替代 delete obj.key

// 原则 2：统一返回值
// 操作成功返回 true，失败返回 false
if (Reflect.defineProperty(obj, 'prop', desc)) {
  // 成功
}

// 原则 3：与 Proxy 对应
// Reflect 的方法与 Proxy handler 的方法一一对应
const handler = {
  get(target, prop) {
    return Reflect.get(target, prop); // 对应 get
  },
  set(target, prop, value) {
    return Reflect.set(target, prop, value); // 对应 set
  }
};

// 原则 4：保留原始行为
// Reflect 方法的行为与对应的操作符完全一致
const obj = { name: 'Alice' };
Reflect.get(obj, 'name'); // 'Alice'，与 obj.name 一致
\`\`\`

---

## 三、核心方法详解

### 3.1 属性操作方法

#### Reflect.get(target, propertyKey[, receiver])

\`\`\`javascript
// 获取对象属性值
const obj = { 
  name: 'Alice', 
  get age() { return 25; } 
};

// 基本用法
console.log(Reflect.get(obj, 'name')); // 'Alice'

// 使用 receiver 改变 this 指向
const receiver = { age: 30 };
console.log(Reflect.get(obj, 'age', receiver)); // 30（receiver 的 age）

// 数组操作
console.log(Reflect.get([1, 2, 3], 1)); // 2
\`\`\`

#### Reflect.set(target, propertyKey, value[, receiver])

\`\`\`javascript
// 设置对象属性值
const obj = {};

// 基本用法
Reflect.set(obj, 'name', 'Alice');
console.log(obj.name); // 'Alice'

// 使用 receiver 改变 this 指向
const target = { 
  name: 'target',
  set alias(value) { this.name = value; }
};
const receiver = { name: 'receiver' };
Reflect.set(target, 'alias', 'new value', receiver);
console.log(target.name); // 'target'（不变）
console.log(receiver.name); // 'new value'（被修改）

// 返回布尔值表示是否成功
const success = Reflect.set(obj, 'prop', 'value');
console.log(success); // true
\`\`\`

#### Reflect.has(target, propertyKey)

\`\`\`javascript
// 检查对象是否包含指定属性（包括继承的属性）
const obj = { name: 'Alice' };
Object.setPrototypeOf(obj, { age: 25 });

console.log(Reflect.has(obj, 'name')); // true（自有属性）
console.log(Reflect.has(obj, 'age')); // true（继承属性）
console.log(Reflect.has(obj, 'gender')); // false

// 等价于 'key' in obj，但可以作为函数传递
const hasAge = Reflect.has.bind(null, obj);
console.log(hasAge('age')); // true
\`\`\`

#### Reflect.deleteProperty(target, propertyKey)

\`\`\`javascript
// 删除对象属性
const obj = { name: 'Alice', age: 25 };

// 删除自有属性
Reflect.deleteProperty(obj, 'age');
console.log(obj); // { name: 'Alice' }

// 删除不存在的属性返回 true
console.log(Reflect.deleteProperty(obj, 'gender')); // true

// 删除不可配置的属性返回 false
Object.defineProperty(obj, 'name', { configurable: false });
console.log(Reflect.deleteProperty(obj, 'name')); // false
\`\`\`

### 3.2 描述符操作方法

#### Reflect.defineProperty(target, propertyKey, attributes)

\`\`\`javascript
// 定义对象属性描述符
const obj = {};

// 基本用法
Reflect.defineProperty(obj, 'name', {
  value: 'Alice',
  writable: true,
  enumerable: true,
  configurable: true
});

// 返回布尔值表示是否成功
const success = Reflect.defineProperty(obj, 'age', {
  value: 25,
  writable: false
});
console.log(success); // true

// 与 Object.defineProperty 的区别
// Object.defineProperty 失败时抛出异常
try {
  Object.defineProperty(Object.freeze({}), 'prop', { value: 1 });
} catch (e) {
  console.log('Object.defineProperty 失败');
}

// Reflect.defineProperty 失败时返回 false
const result = Reflect.defineProperty(Object.freeze({}), 'prop', { value: 1 });
console.log(result); // false
\`\`\`

#### Reflect.getOwnPropertyDescriptor(target, propertyKey)

\`\`\`javascript
// 获取属性描述符
const obj = { name: 'Alice' };
Object.defineProperty(obj, 'age', { value: 25, writable: false });

// 获取自有属性描述符
console.log(Reflect.getOwnPropertyDescriptor(obj, 'name'));
// { value: 'Alice', writable: true, enumerable: true, configurable: true }

console.log(Reflect.getOwnPropertyDescriptor(obj, 'age'));
// { value: 25, writable: false, enumerable: false, configurable: false }

// 获取不存在的属性返回 undefined
console.log(Reflect.getOwnPropertyDescriptor(obj, 'gender')); // undefined
\`\`\`

### 3.3 函数调用方法

#### Reflect.apply(target, thisArgument, argumentsList)

\`\`\`javascript
// 调用函数，指定 this 和参数
function greet(greeting, name) {
  return \`\${greeting}, \${name}!\`;
}

// 基本用法
console.log(Reflect.apply(greet, null, ['Hello', 'Alice'])); // 'Hello, Alice!'

// 与 Function.prototype.apply 的区别
// 传统方式
console.log(greet.apply(null, ['Hello', 'Alice'])); // 'Hello, Alice!'

// 使用场景：函数可能没有 apply 方法
const fn = () => 'hello';
fn.apply = null; // 如果 apply 被覆盖

// 使用 Reflect.apply 仍然可以调用
console.log(Reflect.apply(fn, null, [])); // 'hello'
\`\`\`

#### Reflect.construct(target, argumentsList[, newTarget])

\`\`\`javascript
// 调用构造函数创建实例
function Person(name, age) {
  this.name = name;
  this.age = age;
}

// 基本用法
const person = Reflect.construct(Person, ['Alice', 25]);
console.log(person); // Person { name: 'Alice', age: 25 }

// 使用 newTarget 指定原型
function Employee(name, age, company) {
  this.company = company;
}
Employee.prototype = Person.prototype;

const employee = Reflect.construct(Person, ['Bob', 30], Employee);
console.log(employee); // Employee { name: 'Bob', age: 30 }
console.log(employee instanceof Person); // true
console.log(employee instanceof Employee); // true
\`\`\`

### 3.4 原型操作方法

#### Reflect.getPrototypeOf(target)

\`\`\`javascript
// 获取对象的原型
const obj = {};
const proto = { toString() { return 'custom'; } };

Object.setPrototypeOf(obj, proto);

console.log(Reflect.getPrototypeOf(obj)); // { toString: [Function] }
console.log(Reflect.getPrototypeOf({})); // Object.prototype
console.log(Reflect.getPrototypeOf(null)); // TypeError
\`\`\`

#### Reflect.setPrototypeOf(target, prototype)

\`\`\`javascript
// 设置对象的原型
const obj = {};
const proto = { greet() { return 'hello'; } };

// 设置原型
Reflect.setPrototypeOf(obj, proto);
console.log(obj.greet()); // 'hello'

// 返回布尔值表示是否成功
const success = Reflect.setPrototypeOf(obj, {});
console.log(success); // true

// 冻结的对象不能设置原型
const frozen = Object.freeze({});
const result = Reflect.setPrototypeOf(frozen, {});
console.log(result); // false
\`\`\`

### 3.5 其他方法

#### Reflect.ownKeys(target)

\`\`\`javascript
// 获取对象的所有自有属性（包括不可枚举和 Symbol 属性）
const obj = { 
  name: 'Alice',
  [Symbol('id')]: 123
};
Object.defineProperty(obj, 'age', { 
  value: 25, 
  enumerable: false 
});

// 获取所有自有属性
console.log(Reflect.ownKeys(obj)); // ['name', 'age', Symbol(id)]

// 等价于 Object.getOwnPropertyNames + Object.getOwnPropertySymbols
const keys = [
  ...Object.getOwnPropertyNames(obj),
  ...Object.getOwnPropertySymbols(obj)
];
console.log(keys); // ['name', 'age', Symbol(id)]
\`\`\`

#### Reflect.isExtensible(target)

\`\`\`javascript
// 检查对象是否可扩展
const obj = {};

console.log(Reflect.isExtensible(obj)); // true

// 冻结对象后不可扩展
Object.freeze(obj);
console.log(Reflect.isExtensible(obj)); // false
\`\`\`

#### Reflect.preventExtensions(target)

\`\`\`javascript
// 阻止对象扩展
const obj = { name: 'Alice' };

// 阻止扩展
Reflect.preventExtensions(obj);
console.log(Reflect.isExtensible(obj)); // false

// 尝试添加新属性
obj.age = 25;
console.log(obj.age); // undefined（严格模式下报错）

// 返回布尔值表示是否成功
const success = Reflect.preventExtensions({});
console.log(success); // true
\`\`\`

---

## 四、与 Proxy 的配合：元编程的黄金搭档

### 4.1 Proxy handler 与 Reflect 方法的对应关系

\`\`\`javascript
// Proxy handler 方法与 Reflect 方法一一对应
const handler = {
  get(target, prop, receiver) {
    return Reflect.get(target, prop, receiver);
  },
  set(target, prop, value, receiver) {
    return Reflect.set(target, prop, value, receiver);
  },
  has(target, prop) {
    return Reflect.has(target, prop);
  },
  deleteProperty(target, prop) {
    return Reflect.deleteProperty(target, prop);
  },
  defineProperty(target, prop, desc) {
    return Reflect.defineProperty(target, prop, desc);
  },
  getOwnPropertyDescriptor(target, prop) {
    return Reflect.getOwnPropertyDescriptor(target, prop);
  },
  apply(target, thisArg, args) {
    return Reflect.apply(target, thisArg, args);
  },
  construct(target, args, newTarget) {
    return Reflect.construct(target, args, newTarget);
  },
  getPrototypeOf(target) {
    return Reflect.getPrototypeOf(target);
  },
  setPrototypeOf(target, proto) {
    return Reflect.setPrototypeOf(target, proto);
  },
  ownKeys(target) {
    return Reflect.ownKeys(target);
  },
  isExtensible(target) {
    return Reflect.isExtensible(target);
  },
  preventExtensions(target) {
    return Reflect.preventExtensions(target);
  }
};
\`\`\`

### 4.2 实际应用：日志代理

\`\`\`javascript
// 创建一个记录所有操作的代理
function createLoggingProxy(target) {
  return new Proxy(target, {
    get(target, prop, receiver) {
      console.log(\`GET: \${String(prop)}\`);
      return Reflect.get(target, prop, receiver);
    },
    set(target, prop, value, receiver) {
      console.log(\`SET: \${String(prop)} = \${value}\`);
      return Reflect.set(target, prop, value, receiver);
    },
    has(target, prop) {
      console.log(\`HAS: \${String(prop)}\`);
      return Reflect.has(target, prop);
    },
    deleteProperty(target, prop) {
      console.log(\`DELETE: \${String(prop)}\`);
      return Reflect.deleteProperty(target, prop);
    }
  });
}

// 使用示例
const user = createLoggingProxy({ name: 'Alice', age: 25 });
user.name;          // GET: name
user.age = 26;      // SET: age = 26
'name' in user;     // HAS: name
delete user.age;    // DELETE: age
\`\`\`

### 4.3 实际应用：只读代理

\`\`\`javascript
// 创建一个只读代理
function createReadonlyProxy(target) {
  return new Proxy(target, {
    set(target, prop, value) {
      console.warn(\`Cannot set \${String(prop)}: object is readonly\`);
      return false;
    },
    deleteProperty(target, prop) {
      console.warn(\`Cannot delete \${String(prop)}: object is readonly\`);
      return false;
    },
    defineProperty(target, prop, desc) {
      console.warn(\`Cannot define \${String(prop)}: object is readonly\`);
      return false;
    },
    setPrototypeOf(target, proto) {
      console.warn(\`Cannot set prototype: object is readonly\`);
      return false;
    }
  });
}

// 使用示例
const config = createReadonlyProxy({ timeout: 5000 });
config.timeout = 10000; // Warning: Cannot set timeout: object is readonly
delete config.timeout;  // Warning: Cannot delete timeout: object is readonly
\`\`\`

---

## 五、Reflect 与 Object 的区别

### 5.1 核心区别对比

| 特性 | Reflect | Object |
|------|---------|--------|
| **返回值** | 统一返回布尔值或操作结果 | 部分方法抛出异常 |
| **函数式** | 所有方法都是函数调用 | 混合操作符和方法 |
| **与 Proxy 对应** | 一一对应 | 不对应 |
| **语义** | 操作对象 | 定义对象结构 |
| **全局函数** | 是（Reflect.get） | 不是（Object.prototype 方法） |

### 5.2 具体对比示例

\`\`\`javascript
// 对比 1：属性定义
const obj = Object.freeze({});

// Object.defineProperty 抛出异常
try {
  Object.defineProperty(obj, 'prop', { value: 1 });
} catch (e) {
  console.log('Object.defineProperty 失败');
}

// Reflect.defineProperty 返回 false
const result = Reflect.defineProperty(obj, 'prop', { value: 1 });
console.log(result); // false

// 对比 2：属性检查
const obj2 = { name: 'Alice' };

// 操作符方式
console.log('name' in obj2); // true

// Reflect 方式
console.log(Reflect.has(obj2, 'name')); // true

// 对比 3：函数调用
function fn(a, b) { return a + b; }

// Function.prototype.apply
console.log(fn.apply(null, [1, 2])); // 3

// Reflect.apply
console.log(Reflect.apply(fn, null, [1, 2])); // 3
\`\`\`

---

## 六、实战案例：手写简易响应式系统

\`\`\`javascript
// 实现一个简易版 Vue 3 响应式系统
// 使用 Proxy + Reflect 实现依赖收集和触发更新

// 依赖收集器
class Dep {
  constructor() {
    this.subscribers = new Set();
  }
  
  depend() {
    if (activeEffect) {
      this.subscribers.add(activeEffect);
    }
  }
  
  notify() {
    this.subscribers.forEach(effect => effect());
  }
}

// 全局活跃的 effect
let activeEffect = null;

// 创建响应式对象
function reactive(target) {
  // 为每个对象创建依赖映射
  const depsMap = new Map();
  
  return new Proxy(target, {
    get(target, prop, receiver) {
      // 获取或创建依赖
      let dep = depsMap.get(prop);
      if (!dep) {
        dep = new Dep();
        depsMap.set(prop, dep);
      }
      // 收集依赖
      dep.depend();
      // 使用 Reflect.get 保持原始行为
      const result = Reflect.get(target, prop, receiver);
      // 如果结果是对象，递归创建响应式
      return typeof result === 'object' && result !== null 
        ? reactive(result) 
        : result;
    },
    set(target, prop, value, receiver) {
      // 获取旧值
      const oldValue = Reflect.get(target, prop, receiver);
      // 使用 Reflect.set 设置新值
      const result = Reflect.set(target, prop, value, receiver);
      // 如果值发生变化，触发更新
      if (oldValue !== value) {
        const dep = depsMap.get(prop);
        if (dep) {
          dep.notify();
        }
      }
      return result;
    }
  });
}

// 创建 effect
function effect(fn) {
  activeEffect = fn;
  fn(); // 立即执行一次，收集依赖
  activeEffect = null;
}

// 使用示例
const state = reactive({ count: 0, name: 'Alice' });

// 创建 effect
effect(() => {
  console.log(\`count: \${state.count}, name: \${state.name}\`);
});

// 修改状态，自动触发 effect
state.count++; // 输出: count: 1, name: Alice
state.name = 'Bob'; // 输出: count: 1, name: Bob
\`\`\`

---

## 七、面试视角：常见追问与回答层次

### 7.1 关键词速查

| 关键词 | 说明 | 面试指向 |
|--------|------|---------|
| **元编程** | 对程序本身进行编程 | 核心概念 |
| **函数式调用** | 将操作符转为函数 | 核心概念 |
| **统一返回值** | 布尔值表示操作结果 | 核心概念 |
| **Proxy 对应** | 与 handler 方法一一对应 | 核心概念 |
| **receiver 参数** | 改变 this 指向 | 深入理解 |
| **反射机制** | 运行时访问对象信息 | 基础概念 |

### 7.2 分层次回答范例

#### Q：什么是 Reflect？它解决了什么问题？

**合格回答（P5）**：
> Reflect 是 ES6 引入的内置对象，提供了一系列用于操作对象的方法。它解决了传统对象操作 API 分散、操作符难以组合、返回值不统一的问题。

**良好回答（P6）**：
> Reflect 是 ES6 引入的元编程 API，提供了统一的对象操作方法集。它主要解决了三个问题：1）API 分散：将分散在 Object、Function 和操作符上的方法集中到 Reflect 上；2）函数式调用：将操作符（如 in、delete）转换为函数调用，便于函数式编程和组合；3）统一返回值：所有方法都返回布尔值或操作结果，避免了 Object.defineProperty 等方法抛出异常的情况。此外，Reflect 的方法与 Proxy handler 的方法一一对应，是实现元编程的重要工具。

**优秀回答（P6+/P7）**：
> Reflect 是 ES6 引入的元编程 API，其设计目标是提供一套统一、函数式、可组合的对象操作接口。它解决了传统 JavaScript 对象操作的三大痛点：1）**API 碎片化**：传统上，对象操作分散在 Object（defineProperty）、Function（apply）、操作符（in、delete）等多个地方，Reflect 将它们统一到一个对象上；2）**函数式缺失**：操作符不能作为函数传递和组合，Reflect 将所有操作符转换为函数调用（如 Reflect.has 替代 in 操作符）；3）**返回值不一致**：Object.defineProperty 失败时抛出异常，而 Reflect.defineProperty 返回布尔值，便于错误处理。Reflect 的另一个重要设计是与 Proxy handler 方法一一对应，使得在 Proxy 中调用 Reflect 方法可以保留原始行为，这是 Vue 3 响应式系统的核心实现方式。

#### Q：Reflect 与 Object 有什么区别？

**优秀回答**：
> Reflect 和 Object 的主要区别在于设计理念和使用场景：1）**返回值设计**：Reflect 的方法统一返回布尔值或操作结果，而 Object 的部分方法（如 defineProperty）失败时会抛出异常；2）**函数式设计**：Reflect 强调函数式调用，所有方法都是函数，便于组合和传递；Object 混合了操作符和方法；3）**语义定位**：Reflect 的语义是"操作对象"，而 Object 的语义是"定义对象结构"；4）**与 Proxy 的对应**：Reflect 的方法与 Proxy handler 的方法一一对应，而 Object 没有这个设计；5）**兼容性**：Reflect 是 ES6 新增的，而 Object 是 ES1 就有的，兼容性更好。

#### Q：在 Proxy 中为什么要使用 Reflect？

**优秀回答**：
> 在 Proxy 中使用 Reflect 有以下几个原因：1）**保留原始行为**：Reflect 的方法与对应的操作符行为完全一致，使用 Reflect 可以确保代理后的对象行为与原始对象一致；2）**正确处理 this 绑定**：Reflect.get 和 Reflect.set 都支持 receiver 参数，可以正确处理 getter/setter 中的 this 指向；3）**统一返回值**：Reflect 的方法返回布尔值表示操作是否成功，便于在 Proxy 中进行错误处理；4）**与 handler 方法对应**：Reflect 的方法与 Proxy handler 的方法一一对应，使得代码结构清晰、易于维护。

---

## 八、最佳实践：Do's and Don'ts

### 8.1 使用原则

\`\`\`
✅ DOs                                      ❌ DON'Ts
────────────────────────────────────────────────────────────
✅ 在 Proxy 中使用 Reflect 调用原始操作         ❌ 在 Proxy 中直接操作 target
✅ 使用 Reflect 的返回值进行错误处理            ❌ 忽略 Reflect 的返回值
✅ 将 Reflect 方法作为函数传递和组合            ❌ 继续使用 Object.defineProperty 进行属性定义
✅ 使用 receiver 参数处理 getter/setter        ❌ 忽略 receiver 参数
✅ 使用 Reflect.construct 替代 new             ❌ 过度使用 Reflect 替代简单操作
\`\`\`

### 8.2 工程实践

\`\`\`javascript
// ✅ 推荐：在 Proxy 中使用 Reflect
const proxy = new Proxy(target, {
  get(target, prop, receiver) {
    // 记录日志
    console.log(\`Accessing: \${prop}\`);
    // 使用 Reflect 调用原始操作
    return Reflect.get(target, prop, receiver);
  }
});

// ✅ 推荐：使用返回值进行错误处理
if (!Reflect.defineProperty(obj, 'prop', desc)) {
  console.error('Failed to define property');
}

// ✅ 推荐：函数式组合
const checkAndGet = (obj, prop) => 
  Reflect.has(obj, prop) ? Reflect.get(obj, prop) : null;

// ✅ 推荐：使用 receiver 参数
const target = {
  get value() { return this._value; }
};
const receiver = { _value: 42 };
console.log(Reflect.get(target, 'value', receiver)); // 42

// ❌ 不推荐：直接操作 target
const badProxy = new Proxy(target, {
  get(target, prop) {
    return target[prop]; // 没有使用 receiver，可能导致 this 绑定错误
  }
});
\`\`\`

---

## 九、总结与知识图谱

### 9.1 Reflect 核心方法分类

| 类别 | 方法 | 说明 |
|------|------|------|
| **属性操作** | \`get\`, \`set\`, \`has\`, \`deleteProperty\` | 读取、设置、检查、删除属性 |
| **描述符操作** | \`defineProperty\`, \`getOwnPropertyDescriptor\` | 定义、获取属性描述符 |
| **函数调用** | \`apply\`, \`construct\` | 调用函数、创建实例 |
| **原型操作** | \`getPrototypeOf\`, \`setPrototypeOf\` | 获取、设置原型 |
| **对象结构** | \`ownKeys\`, \`isExtensible\`, \`preventExtensions\` | 获取属性、检查/设置可扩展性 |

### 9.2 核心流程

\`\`\`
Proxy + Reflect 工作流程：

1. 用户操作代理对象（如 proxy.name = 'Alice'）
2. Proxy 拦截操作（handler.set 被调用）
3. 在 handler 中可以添加自定义逻辑（如日志、验证）
4. 使用 Reflect 调用原始操作（Reflect.set(target, prop, value)）
5. 返回操作结果给用户

优势：
- 自定义逻辑与原始行为分离
- 保留原始操作的语义和行为
- 统一的错误处理和返回值
\`\`\`

---

> **更新日志**
> - 2026-07-01: 从基础版升级为深度解析版本，增加设计思想、核心方法详解、实战案例和面试问答`;export{e as default};
