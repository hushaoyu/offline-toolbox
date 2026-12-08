const n=`---
title: "TypeScript 核心概念：类型系统从入门到进阶"
category: "JavaScript"
tags: ["TypeScript", "类型系统", "interface", "泛型", "类型守卫", "类型推断"]
difficulty: "中等"
---

# TypeScript 核心概念：类型系统从入门到进阶

## 一、什么是 TypeScript

### 1.1 TypeScript = JavaScript + 类型系统

TypeScript 是 JavaScript 的一个**超集（Superset）**，它在 JavaScript 的基础上增加了**静态类型系统**。

\`\`\`
JavaScript（运行时） ←── JavaScript + 类型标注 ←── TypeScript
     .js 文件                    .ts 文件
\`\`\`

**核心价值：**

| 维度 | 无类型（JavaScript） | 有类型（TypeScript） |
|------|--------------------|--------------------|
| **错误发现** | 运行时才能发现 | 编译期就能暴露 |
| **IDE 体验** | 基础补全 | 精准智能提示 + 重构 |
| **代码可读性** | 需要阅读函数体理解参数 | 类型签名即文档 |
| **大规模重构** | 风险高、靠记忆 | 编译器保障安全 |
| **运行时** | 直接执行 | 编译后执行 |

> **面试关键词**：「超集」—— TypeScript 是 JavaScript 的超集，意味着所有合法的 JavaScript 代码都是合法的 TypeScript 代码

### 1.2 编译时 vs 运行时

\`\`\`typescript
// TypeScript 的类型在编译时被擦除，不会影响运行时行为
interface User {
  name: string;
  age: number;
}

function greet(user: User) {
  console.log(\`Hello, \${user.name}\`);
}

// 编译后（JavaScript）：
// function greet(user) {
//   console.log(\`Hello, \${user.name}\`);
// }
// 类型注解被完全移除！
\`\`\`

---

## 二、基础类型系统

### 2.1 基本类型注解

\`\`\`typescript
// 布尔值
let isDone: boolean = false;
isDone = 3; // ❌ Type '3' is not assignable to type 'boolean'

// ⚠️ 通过构造函数 Boolean 创建的是对象，不是 boolean 类型
// let isDone: boolean = new Boolean(false); // ❌ 错误！
// 应直接调用 Boolean 函数
let isDone2: boolean = Boolean(false); // ✅

// 数值
let num: number = 4;
num = 0xf00d;   // 十六进制
num = 0b1010;   // 二进制
num = 0o744;    // 八进制
num = NaN;      // NaN 属于 number 类型
num = Infinity; // Infinity 也属于 number 类型

// 字符串
let str: string = 'hello';
let template = \`String is \${str}\`; // 模板字符串

// 数组 — 两种定义方式
let list1: number[] = [1, 2, 3];   // 推荐写法
let list2: Array<number> = [1, 2, 3]; // 泛型写法

// 联合类型数组
let mixed: (number | string)[] = [1, 'a', 2, 'b'];
\`\`\`

### 2.2 void、null 与 undefined

\`\`\`typescript
// void — 通常用于表示函数没有返回值
function logMessage(): void {
  console.log('no return data');
}

// void 类型的变量只能存储 undefined 和 null
let unusable: void = undefined;
unusable = null; // ✅

// ⚠️ void 与 null/undefined 的关键区别：
// null 和 undefined 是所有类型的子类型
// void 类型的变量不能赋值给其他类型

let str: string = 'hello';
str = undefined; // ✅ — undefined 是 string 的子类型（需关闭 strictNullChecks）

let non: void = null;
// non = 4; // ❌ Type '4' is not assignable to type 'void'

// 严格模式下（strictNullChecks: true），null 和 undefined 各有自己的类型
// 此时 undefined 不再是其他类型的子类型
\`\`\`

### 2.3 any、unknown 与 never

\`\`\`typescript
// any — 绕过所有类型检查（应尽量避免）
let an: any = 1;
an = 's';
an = null;
an = true;       // 任何类型都可以
an.doSomething(); // 不会报错 — 类型检查完全跳过

// unknown — 安全的 any
let un: unknown = 1;
un = 'string';
un = true;

// ⚠️ unknown 不能直接操作，必须经过类型收窄
// un.toUpperCase(); // ❌ Object is of type 'unknown'
if (typeof un === 'string') {
  un.toUpperCase(); // ✅ 类型收窄后可以
}

// never — 永远不会发生的值
function throwError(message: string): never {
  throw new Error(message);
}

function infiniteLoop(): never {
  while (true) {} // 永远不会返回
}

// never 是任何类型的子类型，可以赋值给任意类型
// 常用场景：穷尽性检查（Exhaustive Check）
type Shape = 'circle' | 'square' | 'triangle';

function area(shape: Shape): number {
  switch (shape) {
    case 'circle': return 1;
    case 'square': return 2;
    case 'triangle': return 3;
    default:
      // 如果将来 Shape 新增了类型，这里会编译报错
      const _exhaustive: never = shape;
      return _exhaustive;
  }
}
\`\`\`

| 类型 | 可赋值给任意类型 | 可进行任意操作 | 推荐使用场景 |
|------|---------------|-------------|------------|
| \`any\` | ✅ | ✅（完全跳过检查） | 极少场景（迁移 JS 项目时临时使用） |
| \`unknown\` | ❌（必须收窄） | ❌（必须收窄） | 不确定类型的 API 返回值 |
| \`never\` | ✅ | 无法取值（无值） | 穷尽性检查、抛出异常的函数 |

### 2.4 元组（Tuple）

\`\`\`typescript
// 元组：已知元素数量和类型的数组
let tuple: [number, string, string];

// 赋值时位置类型必须一一对应
tuple = [1, 'a', 'b']; // ✅
// tuple = ['a', 1, 'b']; // ❌ 类型顺序不对
// tuple = [1, 'a'];       // ❌ 元素数量不够

// 单个元素赋值
tuple[1] = 'c'; // ✅

// ⚠️ 元组的越界问题（早期 TS）
// tuple.push('d'); // 允许 push，但访问越界元素可能有问题
\`\`\`

### 2.5 枚举（Enum）

\`\`\`typescript
// 数字枚举 — 默认从 0 开始
enum Direction {
  Up,      // 0
  Down,    // 1
  Left,    // 2
  Right,   // 3
}

// 手动赋值
enum Status {
  Active = 1,
  Inactive = 0,
  Pending = 2,
}

// 字符串枚举
enum Color {
  Red = 'RED',
  Green = 'GREEN',
  Blue = 'BLUE',
}

// 使用
const dir: Direction = Direction.Up;
const colorName: string = Color.Red;

// 反向映射（仅数字枚举支持）
console.log(Direction[0]); // 'Up'
console.log(Direction.Up); // 0
\`\`\`

### 2.6 object 类型

\`\`\`typescript
// object 表示非原始类型（非 number/string/boolean/symbol/null/undefined）
function createObject(o: object): void {
  console.log(o);
}

createObject({});           // ✅
createObject([]);           // ✅
createObject(() => {});     // ✅
// createObject(42);        // ❌
// createObject('hello');   // ❌
// createObject(null);      // ❌

// ⚠️ 通常使用对象字面量或接口代替 object
// 推荐：明确的对象形状
interface User { name: string; age: number; }
\`\`\`

---

## 三、类型推论（Type Inference）

\`\`\`typescript
// TypeScript 会自动推断变量类型，无需显式标注

// 情况 1：声明时赋值 — 推断为赋值的类型
let a = 'hello'; // TypeScript 推断为 string 类型
// a = 5; // ❌ Type '5' is not assignable to type 'string'

// 情况 2：声明未赋值 — 推断为 any
let an; // 推断为 any
an = 2;
an = 'a';
console.log(an); // 'a' — 不会报错

// 情况 3：函数返回值推断
function add(x: number, y: number) {
  return x + y; // 推断返回值类型为 number
}
\`\`\`

**最佳实践：**

| 场景 | 建议 |
|------|------|
| \`let a = 'hello'\` | 不需要类型注解，TS 自动推断 |
| \`function add(x: number, y: number)\` | 参数需要注解，返回值可推断 |
| \`let data: User = fetchUser()\` | 变量声明建议标注预期的接口类型 |
| \`const PI = 3.14\` | const 推断为字面量类型（3.14 而非 number） |

---

## 四、联合类型与交叉类型

### 4.1 联合类型（Union Types）

\`\`\`typescript
// 联合类型：一个值可以是几种类型之一，使用 | 分割
let id: string | number = 1;
id = 'abc'; // ✅

// ⚠️ 访问联合类型的属性/方法时，只能访问所有类型共有的成员
function getLength(value: string | number[]) {
  return value.length; // ✅ — string 和 number[] 都有 length
}

function toString(value: string | number) {
  return value.toString(); // ✅ — toString 是所有类型的共有方法
}

// ❌ 非共有方法会报错
// function toUpper(value: string | number) {
//   return value.toUpperCase(); // ❌ — number 没有 toUpperCase
// }
\`\`\`

### 4.2 交叉类型（Intersection Types）

\`\`\`typescript
// 交叉类型：将多个类型合并为一个类型，使用 &

interface A {
  name: string;
  age: number;
}

interface B {
  name: string;
  sex: string;
}

type Person = A & B;
// 等价于：{ name: string; age: number; sex: string; }

let p: Person = {
  name: 'test',
  age: 4,
  sex: 'man',
}; // ✅

// ⚠️ 同名但不同类型属性的交叉 → never
interface X { val: string; }
interface Y { val: number; }
type Z = X & Y;
// val 的类型是 string & number → never（不可实现）
// 这种交叉类型没有任何值可以满足 val 的类型
\`\`\`

| 操作 | 符号 | 含义 | 类比集合 |
|------|------|------|---------|
| 联合类型 | \`\\|\` | 可以是其中任意一种 | 并集（Union） |
| 交叉类型 | \`&\` | 同时满足所有 | 交集（Intersection） |

---

## 五、接口（Interface）

### 5.1 基础使用

\`\`\`typescript
// 接口：定义对象的形状（Shape）
interface Person {
  name: string;
  age: number;
}

let tom: Person = {
  name: 'tom',
  age: 25,
};

// ❌ 属性缺失
// let jerry: Person = {
//   name: 'jerry',
//   // age 缺失 → 报错
// };

// ❌ 多余属性（无额外属性声明时）
// let mary: Person = {
//   name: 'mary',
//   age: 20,
//   sex: 'female' // Object literal may only specify known properties
// };
\`\`\`

### 5.2 可选属性

\`\`\`typescript
interface Config {
  url: string;
  method?: 'GET' | 'POST'; // 可选属性
  timeout?: number;
}

// 可选属性可以缺失
const config1: Config = { url: '/api/data' }; // ✅
const config2: Config = { url: '/api/data', method: 'GET' }; // ✅

// 使用可选属性时需要做 null 检查
function printConfig(config: Config) {
  console.log(config.url);
  if (config.method) {
    console.log(\`Method: \${config.method}\`); // 类型已收窄
  }
}
\`\`\`

### 5.3 只读属性

\`\`\`typescript
interface Point {
  readonly x: number;
  readonly y: number;
}

const p1: Point = { x: 10, y: 20 };
// p1.x = 5; // ❌ Cannot assign to 'x' because it is a read-only property

// readonly vs const:
// - const 用于变量（不能重新赋值）
// - readonly 用于属性（初始化后不能修改）

// ReadonlyArray — 只读数组
let arr: ReadonlyArray<number> = [1, 2, 3];
// arr[0] = 4; // ❌ Index signature in type 'readonly number[]' only permits reading
// arr.push(5); // ❌ Property 'push' does not exist
\`\`\`

### 5.4 任意属性

\`\`\`typescript
interface Dictionary {
  [key: string]: string | number; // 索引签名
  name: string;
  age: number;
}

const dict: Dictionary = {
  name: 'test',
  age: 20,
  extraProp: 'allowed',   // ✅
  anotherProp: 123,        // ✅
};

// ⚠️ 一旦定义了任意属性，确定属性必须符合任意属性的类型
// interface BadExample {
//   name: string;
//   age: number;
//   [key: string]: string; // ❌ age 是 number，但索引签名是 string
// }
\`\`\`

---

## 六、类型守卫（Type Guards）

类型守卫是一种在运行时检查类型，并在条件分支中自动收窄类型的表达式。

### 6.1 typeof 类型守卫

\`\`\`typescript
function printValue(value: string | number) {
  if (typeof value === 'string') {
    // 在这个分支中，value 被收窄为 string
    console.log(value.toUpperCase());
  } else {
    // 在这个分支中，value 被收窄为 number
    console.log(value.toFixed(2));
  }
}
\`\`\`

### 6.2 instanceof 类型守卫

\`\`\`typescript
class Dog {
  bark() { console.log('Woof!'); }
}

class Cat {
  meow() { console.log('Meow!'); }
}

function makeSound(animal: Dog | Cat) {
  if (animal instanceof Dog) {
    animal.bark(); // 收窄为 Dog
  } else {
    animal.meow(); // 收窄为 Cat
  }
}
\`\`\`

### 6.3 in 语法类型守卫

\`\`\`typescript
interface Bird {
  fly(): void;
  layEggs(): void;
}

interface Fish {
  swim(): void;
  layEggs(): void;
}

function move(animal: Bird | Fish) {
  if ('fly' in animal) {
    animal.fly(); // 收窄为 Bird
  } else {
    animal.swim(); // 收窄为 Fish
  }
}
\`\`\`

### 6.4 类型谓词（自定义类型守卫）

\`\`\`typescript
// 使用 is 关键字定义类型谓词
function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function processValue(value: string | number) {
  if (isString(value)) {
    // value 被收窄为 string
    console.log(value.length);
  }
}

// 更复杂的例子
interface Car {
  wheels: number;
  drive(): void;
}

interface Boat {
  length: number;
  sail(): void;
}

function isCar(vehicle: Car | Boat): vehicle is Car {
  return (vehicle as Car).drive !== undefined;
}
\`\`\`

### 6.5 字面量类型守卫

\`\`\`typescript
type Shape = 'circle' | 'square' | 'triangle';

function getArea(shape: Shape, size: number): number {
  switch (shape) {
    case 'circle':
      return Math.PI * size * size;
    case 'square':
      return size * size;
    case 'triangle':
      return (Math.sqrt(3) / 4) * size * size;
    default:
      // 穷尽性检查
      const _exhaustive: never = shape;
      return _exhaustive;
  }
}
\`\`\`

> **面试加分**：类型守卫的核心是「类型收窄（Narrowing）」，TypeScript 通过控制流分析（Control Flow Analysis）实现自动收窄。

---

## 七、函数类型

### 7.1 函数类型注解

\`\`\`typescript
// 函数声明
function add(x: number, y: number): number {
  return x + y;
}

// 函数表达式（类型注解在变量上）
const addFn: (a: number, b: number) => number = function(x, y) {
  return x + y;
};

// 或使用类型别名
type AddFn = (a: number, b: number) => number;
const addFn2: AddFn = (x, y) => x + y;
\`\`\`

### 7.2 调用签名与构造签名

\`\`\`typescript
// 调用签名（Call Signature）— 描述函数的可调用形态
interface Callable {
  (x: number, y: number): number;
  description: string; // 函数也可以有属性
}

const add: Callable = (x, y) => x + y;
add.description = 'Add two numbers';

// 构造签名（Construct Signature）— 描述可被 new 调用的类型
interface Constructor {
  new (name: string): object;
}

function createInstance(ctor: Constructor, name: string) {
  return new ctor(name);
}
\`\`\`

### 7.3 函数重载

\`\`\`typescript
// TypeScript 的函数重载：同一个函数名，多个类型签名
// 重载签名
function pickCard(x: number): { suit: string; card: number };
function pickCard(x: string): { suit: string; card: number };

// 实现签名（需要兼容所有重载签名）
function pickCard(x: number | string): { suit: string; card: number } {
  if (typeof x === 'number') {
    return { suit: 'hearts', card: x };
  }
  return { suit: x, card: 7 };
}

// 使用
pickCard(5);   // ✅ 匹配第一个重载
pickCard('spades'); // ✅ 匹配第二个重载
// pickCard(true); // ❌ 没有匹配的重载
\`\`\`

> **面试要点**：TypeScript 的函数重载是编译时的，编译后仍然是 JavaScript 的单一函数。它与 Java/C++ 的真正的重载不同。

### 7.4 剩余参数

\`\`\`typescript
// 剩余参数（Rest Parameters）
function sum(...numbers: number[]): number {
  return numbers.reduce((total, n) => total + n, 0);
}

sum(1, 2, 3, 4); // 10

// 泛型剩余参数 — 元组类型的剩余参数
function merge<T extends unknown[]>(...arrays: T): T {
  return arrays;
}

const result = merge([1, 2], ['a', 'b']); // (number | string)[]
\`\`\`

---

## 八、泛型（Generics）

### 8.1 基本使用

\`\`\`typescript
// 泛型函数 — 在保证类型安全的前提下复用逻辑
function identity<T>(arg: T): T {
  return arg;
}

// 显式指定类型
identity<number>(42);   // number → number
identity<string>('hi'); // string → string

// 类型推断
identity(42); // 自动推断为 number

// 泛型接口
interface GenericResponse<T> {
  code: number;
  data: T;
  message: string;
}

type UserResponse = GenericResponse<{ id: number; name: string }>;
type ListResponse = GenericResponse<Array<{ id: number }>>;
\`\`\`

### 8.2 泛型约束（extends）

\`\`\`typescript
// 限制泛型参数必须具有某个结构
interface HasLength {
  length: number;
}

// T 必须有 length 属性
function logLength<T extends HasLength>(arg: T): T {
  console.log(arg.length);
  return arg;
}

logLength('hello');     // ✅ string 有 length
logLength([1, 2, 3]);   // ✅ array 有 length
// logLength(42);       // ❌ number 没有 length

// 更实际的例子
function getProperty<T, K extends keyof T>(obj: T, key: K): T[K] {
  return obj[key];
}

const user = { name: 'Alice', age: 30, email: 'alice@example.com' };
getProperty(user, 'name'); // ✅ string
getProperty(user, 'age');  // ✅ number
// getProperty(user, 'address'); // ❌ address 不在 keyof T 中
\`\`\`

### 8.3 使用受限值

\`\`\`typescript
// 结合联合类型实现受限泛型
type AllowedType = string | number | boolean;

function processValue<T extends AllowedType>(value: T): T {
  console.log(value);
  return value;
}

processValue('hello'); // ✅
processValue(42);      // ✅
processValue(true);    // ✅
// processValue([]);  // ❌ 数组不在 AllowedType 中
\`\`\`

> **面试关键词**：泛型约束（extends）使得泛型既能保持灵活性，又能限定在安全范围内，是实现类型安全的基石。

---

## 九、类型断言与类型别名

### 9.1 类型断言

\`\`\`typescript
// 类型断言：告诉 TypeScript「我知道这个值的类型是什么」

// 两种形式（效果等价）
let value: any = 'hello';

let len1: number = (value as string).length;   // as 语法（推荐）
let len2: number = (<string>value).length;     // 尖括号语法（JSX 中不可用）

// 非空断言
function processResult(result?: string | null) {
  // ! 表示断言值一定存在
  const value: string = result!;
  console.log(value.toUpperCase());
}

// 非空断言的实际场景
interface Config {
  url?: string;
}

function fetchData(config: Config) {
  // 明确知道 url 一定存在
  const url: string = config.url!;
}

// ⚠️ 类型断言不会改变运行时的值，它只在编译时起作用
\`\`\`

### 9.2 类型别名

\`\`\`typescript
// type 关键字定义类型别名
type Point = {
  x: number;
  y: number;
};

type ID = string | number;
type Callback<T> = (data: T) => void;

// 字符串字面量类型别名
type Direction = 'up' | 'down' | 'left' | 'right';
type StatusCode = 200 | 301 | 400 | 401 | 404 | 500;

function move(direction: Direction) {
  console.log(\`Moving \${direction}\`);
}

move('up');    // ✅
move('down');  // ✅
// move('north'); // ❌ Type '"north"' is not assignable to type 'Direction'
\`\`\`

### 9.3 interface vs type

| 维度 | interface | type alias |
|------|-----------|------------|
| **合并声明** | ✅ 支持（declaration merging） | ❌ 不支持 |
| **继承/扩展** | \`extends\` | \`&\`（交叉类型） |
| **Mapped Types** | ❌ | ✅ |
| **联合类型** | ❌ | ✅ |
| **性能** | 优先使用（编译更快） | 可替代 |
| **使用场景** | 定义对象形状 | 联合、交叉、工具类型 |

\`\`\`typescript
// 优先使用 interface 定义对象类型
interface User {
  name: string;
  age: number;
}

// 使用 type 定义联合、工具类型等
type Status = 'active' | 'inactive';
type Callback = (error: Error | null, data?: User) => void;
type PartialUser = Partial<User>;
\`\`\`

---

## 十、其他重要概念

### 10.1 类型谓词（Type Predicates）

\`\`\`typescript
// 类型谓词使用 "parameterName is Type" 语法
// 当函数返回 true 时，TypeScript 将参数收窄为指定类型

interface Cat {
  meow(): void;
  type: 'cat';
}

interface Dog {
  bark(): void;
  type: 'dog';
}

type Animal = Cat | Dog;

function isCat(animal: Animal): animal is Cat {
  return (animal as Cat).meow !== undefined;
}

function handleAnimal(animal: Animal) {
  if (isCat(animal)) {
    animal.meow(); // ✅ 收窄为 Cat
  }
}
\`\`\`

### 10.2 命名空间（Namespace）

\`\`\`typescript
// 命名空间 — 组织代码，防止全局命名冲突
// 早期 TS 的模块化方案，现在推荐使用 ES Module

namespace Validation {
  export interface StringValidator {
    isValid(s: string): boolean;
  }

  const emailRegex = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/;

  export class EmailValidator implements StringValidator {
    isValid(s: string): boolean {
      return emailRegex.test(s);
    }
  }
}

// 使用
const validator = new Validation.EmailValidator();
console.log(validator.isValid('test@example.com'));
\`\`\`

### 10.3 声明文件（.d.ts）

\`\`\`typescript
// .d.ts 是 TypeScript 的类型声明文件
// 用于为 JavaScript 库提供类型信息

// 示例：为 lodash 的某个函数编写声明
// lodash.d.ts
declare module 'lodash' {
  export function chunk<T>(array: T[], size?: number): T[][];
  export function debounce<T extends (...args: any[]) => any>(
    func: T,
    wait?: number
  ): (...args: Parameters<T>) => void;
}

// 三斜线指令 — 引用其他声明文件
/// <reference path="./lodash.d.ts" />
\`\`\`

### 10.4 文字类型（Literal Types）

\`\`\`typescript
// 字面量类型：将值本身作为类型
type Easing = 'ease-in' | 'ease-out' | 'ease-in-out';
type OneToFive = 1 | 2 | 3 | 4 | 5;
type TrueOrFalse = true | false;

function animate(easing: Easing, duration: number) {
  // 只能传入特定的字符串
}

animate('ease-in', 1000); // ✅
// animate('bounce', 1000); // ❌ Type '"bounce"' is not assignable to type 'Easing'

// const 声明自动推断为字面量类型
const PI = 3.14; // 类型为 3.14（字面量），而非 number
\`\`\`

### 10.5 模块作用域与 IIFE

\`\`\`typescript
// TypeScript 文件默认是全局作用域
// 当文件中有 import/export 时，成为模块作用域

// export {}; // 让文件变为模块

// IIFE（立即调用函数表达式）— 在 ES module 普及前用于隔离作用域
(function() {
  // 局部作用域，不会污染全局
  const privateVar = 'secret';
})();

// 现代替代方案：ES Module
export const publicVar = 'visible';
\`\`\`

---

## 十一、最佳实践与面试要点

### 11.1 类型设计原则

\`\`\`typescript
// ✅ 优先使用 type 而非字面量字符串
type Status = 'active' | 'inactive' | 'pending'; // 好

// ❌ 避免 magic string
function updateStatus(status: string) { /* 无法约束 */ }

// ✅ 使用 interface 定义 props / API 响应
// 使用 type 定义联合、计算类型

// ✅ 使用泛型约束代替 any
function first<T>(arr: T[]): T | undefined {
  return arr[0];
}

// ❌ 避免用 any 绕过类型
function firstBad(arr: any[]): any {
  return arr[0];
}

// ✅ 使用 readonly 标记不可变数据
interface Config {
  readonly apiUrl: string;
  readonly timeout: number;
}
\`\`\`

### 11.2 面试高频题

| 层级 | 问题 | 期望 |
|------|------|------|
| 入门 | TypeScript 有哪些基本类型？interface 和 type 的区别？ | 基础类型掌握、概念清晰 |
| 中等 | 泛型约束（extends）的作用？联合类型与交叉类型的区别？ | 理解类型系统的组合机制 |
| 进阶 | 类型守卫的实现方式有哪些？infer 关键字的作用？ | 高级类型操作 |
| 深入 | 协变与逆变、条件类型的递归展开、模板字面量类型 | 类型系统深度理解 |

### 11.3 常见追问

1. **any 和 unknown 的区别？** any 跳过了所有类型检查，unknown 必须收窄后才能使用。
2. **interface 可以合并吗？** 可以，同名 interface 会合并声明（Declaration Merging）。type 不支持。
3. **什么是类型收窄？** 通过 typeof、instanceof、in、类型谓词等方式，在条件分支中缩小类型的范围。
4. **什么是泛型约束？** 通过 \`extends\` 限制泛型参数的范围，使其满足特定结构。
5. **never 类型的用途？** 用于穷尽性检查（确保 switch/case 覆盖所有情况）和标记永不返回的函数。

---

## 十二、扩展延伸

### 相关话题

- **[JavaScript 数据类型](data-types-typeof.md)** — TypeScript 的类型系统建立在 JavaScript 的 7+1 种数据类型之上
- **[原型链与继承](prototype-inheritance.md)** — class 语法在 TS 中有类型增强（private/public/protected、abstract、implements）
- **工具类型（Utility Types）** — \`Partial<T>\`、\`Required<T>\`、\`Pick<T, K>\`、\`Omit<T, K>\` 等内置类型操作
- **条件类型（Conditional Types）** — \`T extends U ? X : Y\` 类型编程的基础
- **模板字面量类型（Template Literal Types）** — TS 4.1+ 的字符串模版类型操作

### 延伸思考

- **类型编程 vs 业务逻辑**：TypeScript 的类型系统是图灵完备的（可以在类型层面做条件判断、递归），但过度复杂的类型编程会降低代码可读性。平衡点是：类型应该**消除真实 Bug 的可能**，而不只是炫技。
- **strict 模式**：实际项目应始终开启 \`strict: true\`，它包含了 \`strictNullChecks\`、\`strictFunctionTypes\`、\`strictBindCallApply\` 等关键检查，能捕获大量潜在错误。
- **satisfies 操作符**（TS 4.9+）：既能验证类型，又能保留最具体的类型推断，是类型安全的新范式。
- **品牌类型（Branded Types）**：通过交叉类型创建名义类型（Nominal Type），解决 TS 结构类型系统无法区分同结构不同类型的问题。
`;export{n as default};
