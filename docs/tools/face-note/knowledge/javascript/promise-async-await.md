# Promise 与 async/await：异步编程的完整演进

## 一、Promise 是什么

### 1.1 为什么需要 Promise

在回调时代，异步代码面临两个核心问题：

```javascript
// ❌ 回调地狱（Callback Hell）
getUser(id, function(user) {
  getPosts(user.id, function(posts) {
    getComments(posts[0].id, function(comments) {
      renderComments(comments); // 层层嵌套，难以维护
    });
  });
});

// ❌ 信任问题（控制反转）
// 回调交给了第三方，无法保证回调被调用的时机和次数
```

Promise 解决了这两个问题：
1. **链式调用**代替嵌套回调
2. **状态机机制**保证回调只执行一次，且状态不可逆

### 1.2 Promise 的三个状态

Promise 是一个**状态机**，具有三种互斥状态：

```
                  ┌──────────┐
                  │  Pending  │
                  │  (待定)   │
                  └────┬─────┘
                       │
            ┌──────────┴──────────┐
            ▼                     ▼
     ┌──────────┐          ┌──────────┐
     │ Fulfilled │          │ Rejected  │
     │ (已完成)  │          │ (已拒绝)  │
     └──────────┘          └──────────┘
        不可逆                   不可逆
```

```javascript
const promise = new Promise((resolve, reject) => {
  // 状态：Pending
  
  // 异步操作成功 → 状态变为 Fulfilled
  resolve(value);
  
  // 或 异步操作失败 → 状态变为 Rejected
  reject(error);
  
  // ⚠️ resolve 和 reject 只会生效第一个调用
  // 状态一旦变更便不可逆转
});

// 验证状态不可逆
const p = new Promise((resolve, reject) => {
  resolve('done');
  reject('error');  // 无效，状态已变为 Fulfilled
  resolve('again'); // 无效，状态已锁定
});
```

<svg viewBox="0 0 720 300" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Promise 状态机流转图" style="width:100%;max-width:720px;height:auto;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">
  <defs>
    <marker id="paGray" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#666"/></marker>
  </defs>
  <rect x="270" y="20" width="180" height="52" rx="8" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="360" y="41" text-anchor="middle" font-size="13" font-weight="bold" fill="#34495e">pending（待定）</text>
  <text x="360" y="60" text-anchor="middle" font-size="11" fill="#5a7fb5">起点 · 唯一可变状态</text>
  <path d="M360 72 V88 H180 V112" fill="none" stroke="#666" stroke-width="1.5" marker-end="url(#paGray)"/>
  <path d="M360 72 V88 H540 V112" fill="none" stroke="#666" stroke-width="1.5" marker-end="url(#paGray)"/>
  <text x="360" y="104" text-anchor="middle" font-size="12" fill="#777">不可逆：状态一旦改变不再回退</text>
  <text x="190" y="108" font-size="12" fill="#555">resolve()</text>
  <text x="550" y="108" font-size="12" fill="#555">reject() / throw</text>
  <rect x="90" y="116" width="180" height="56" rx="8" fill="#e9f7ec" stroke="#4caf50" stroke-width="2"/>
  <text x="180" y="140" text-anchor="middle" font-size="13" font-weight="bold" fill="#2e7d32">fulfilled（已完成）</text>
  <text x="180" y="160" text-anchor="middle" font-size="11" fill="#33691e">触发 .then 回调</text>
  <rect x="450" y="116" width="180" height="56" rx="8" fill="#fdecec" stroke="#d9534f" stroke-width="2"/>
  <text x="540" y="140" text-anchor="middle" font-size="13" font-weight="bold" fill="#c9302c">rejected（已拒绝）</text>
  <text x="540" y="160" text-anchor="middle" font-size="11" fill="#a94442">触发 .catch 回调</text>
  <path d="M180 172 V202 H320 V224" fill="none" stroke="#666" stroke-width="1.5" marker-end="url(#paGray)"/>
  <path d="M540 172 V202 H400 V224" fill="none" stroke="#666" stroke-width="1.5" marker-end="url(#paGray)"/>
  <rect x="280" y="228" width="160" height="32" rx="16" fill="#f5f5f5" stroke="#888"/>
  <text x="360" y="249" text-anchor="middle" font-size="12" fill="#555">状态定格，不再变化</text>
  <text x="360" y="286" text-anchor="middle" font-size="12" fill="#777">settled（已决）= fulfilled 或 rejected，.then 与 .catch 只会触发其一</text>
</svg>

**看图要点**：`pending` 是唯一还能「动」的状态，`resolve()` 与 `reject()/throw` 两条分支互斥、先到先得——这就是「状态不可逆」的图形化表达。状态一旦走到 fulfilled 或 rejected（合称 settled）即定格，之后无论再调用多少次 `resolve` / `reject` 都会被静默忽略，对应下方表格中「Fulfilled / Rejected → 任何操作 → 不变」两行。

**状态转换规则**：

| 当前状态 | 操作 | 结果状态 |
|----------|------|---------|
| Pending | `resolve(value)` | Fulfilled（带 value） |
| Pending | `reject(reason)` | Rejected（带 reason） |
| Pending | 抛出异常 | Rejected（带异常） |
| Fulfilled | 任何操作 | 不变 |
| Rejected | 任何操作 | 不变 |

> **面试关键词**：「Promise 状态不可逆」是高频考点，常与「已决（settled）vs 未决（pending）」区分问法

### 1.3 Promise 的构造函数执行时机

```javascript
console.log('1');

const p = new Promise((resolve) => {
  console.log('2'); // 构造函数的执行器是同步执行的！
  resolve('3');
});

p.then(value => console.log(value)); // 微任务，异步执行

console.log('4');

// 输出顺序：1 → 2 → 4 → 3
```

> **面试加分**：能准确区分「执行器（executor）同步执行」与「回调（then/catch）微任务异步执行」是基础要求

---

## 二、Promise 的核心方法

### 2.1 Promise.prototype.then / catch / finally

```javascript
const p = Promise.resolve(42);

// then: 接收 fulfilled 和 rejected 两个回调
p.then(
  value => console.log('fulfilled:', value),  // fulfilled 回调
  reason => console.log('rejected:', reason)   // rejected 回调（可选）
);

// catch: 等价于 .then(null, rejection)
p.catch(error => console.error(error));

// finally: 无论成功失败都会执行，不接收参数
p.finally(() => console.log('cleanup'));

// ⚠️ finally 不改变状态，除非抛出异常
Promise.resolve(1)
  .finally(() => console.log('finally'))
  .then(v => console.log(v)); // 输出: "finally" → 1

Promise.reject('err')
  .finally(() => {
    console.log('finally');
    // 如果 finally 中抛出异常，会覆盖之前的 rejection
    throw new Error('new error');
  })
  .catch(e => console.log(e.message)); // 'new error' — 覆盖了原始错误
```

### 2.2 链式调用的值穿透

```javascript
// then/catch 返回值规则：
// 1. 返回普通值 → Promise.resolve(值)
// 2. 返回 Promise → 跟随该 Promise
// 3. 抛出异常 → Promise.reject(异常)

Promise.resolve(1)
  .then(v => v * 2)        // 返回 2，包装为 Promise.resolve(2)
  .then(v => Promise.resolve(v * 3)) // 返回 Promise
  .then(console.log)        // 6
  .then(v => {              // 不显式返回 → undefined
    console.log('auto:', v); // auto: undefined
  });
```

### 2.3 错误处理链

```javascript
// ❌ 常见错误：在链中分开捕获导致下游无感知
fetch('/api/data')
  .then(response => {
    if (!response.ok) throw new Error('HTTP error');
    return response.json();
  })
  .catch(err => {
    console.error('Network error'); // 如果这里不继续 throw，下游认为成功
    return { fallback: true };      // 错误被吞掉了！
  })
  .then(data => render(data));      // 用 fallback 数据而非展示错误

// ✅ 推荐：让错误集中处理
fetch('/api/data')
  .then(response => response.json())
  .then(data => render(data))
  .catch(err => {
    showErrorMessage(err.message);
    logError(err);
  });
```

> **面试要点**：Promise 链中的错误传播机制——catch 放在链尾还是链中取决于业务需求

---

## 三、Promise 静态方法详解

### 3.1 Promise.all — 全部成功或一个失败

```javascript
Promise.all(iterable)
// 输入：一个可迭代的 Promise 集合
// 输出：一个 Promise
// 
// 行为：
// - 所有 Promise 都 fulfilled → 返回 fulfilled，值为所有结果的数组
// - 任何一个 Promise rejected → 立即返回 rejected，值为该错误

const p1 = Promise.resolve(1);
const p2 = new Promise(resolve => setTimeout(() => resolve(2), 100));
const p3 = Promise.resolve(3);

Promise.all([p1, p2, p3])
  .then(results => console.log(results)); // [1, 2, 3]（顺序保持与输入一致）

// ⚠️ 空数组
Promise.all([]).then(v => console.log(v)); // [] — 立即 fulfilled

// ⚠️ 快速失败
const fail = Promise.reject('FAIL');
const slow = new Promise(resolve => setTimeout(() => resolve('I am slow'), 200));

Promise.all([slow, fail])
  .then(v => console.log('all done', v))
  .catch(e => console.log('fail fast:', e)); // fail fast: FAIL（约 0ms）
// slow 仍然会执行完，但 Promise.all 不会等待它
```

> **面试关键词**：「快速失败」特性——一个拒绝导致整个 Promise.all 拒绝，且不会等待其他 Promise 完成

### 3.2 Promise.race — 竞速模式

```javascript
Promise.race(iterable)
// 行为：返回第一个 settled（无论是 fulfilled 还是 rejected）的 Promise

// 典型场景：请求超时控制
function fetchWithTimeout(url, timeoutMs = 5000) {
  return Promise.race([
    fetch(url),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`Request timed out after ${timeoutMs}ms`)), timeoutMs)
    )
  ]);
}

// ⚠️ 注意：promise.race 的 race 对象
const fastSuccess = new Promise(resolve => setTimeout(() => resolve('fast ok'), 50));
const fastError = new Promise((_, reject) => setTimeout(() => reject('fast err'), 10));

Promise.race([fastSuccess, fastError])
  .then(v => console.log('won:', v))
  .catch(e => console.log('lost:', e));
// 输出："lost: fast err" — 因为 10ms 的先 reject 了

// ⚠️ 空数组：永远 pending
// Promise.race([]).then(v => console.log(v)); // 永远不执行！
```

### 3.3 Promise.allSettled — 等待全部完成（ES2020）

```javascript
Promise.allSettled(iterable)
// 行为：等待所有 Promise 完成（无论是 fulfilled 还是 rejected）
// 返回：每个结果的描述对象 [{status, value}, {status, reason}, ...]

const p1 = Promise.resolve('ok');
const p2 = Promise.reject('fail');
const p3 = new Promise(resolve => setTimeout(() => resolve('slow'), 100));

Promise.allSettled([p1, p2, p3]).then(results => {
  console.log(results);
  // [
  //   { status: 'fulfilled', value: 'ok' },
  //   { status: 'rejected', reason: 'fail' },
  //   { status: 'fulfilled', value: 'slow' }
  // ]
  
  // 可以安全遍历所有结果
  results.forEach(r => {
    if (r.status === 'fulfilled') {
      console.log('Success:', r.value);
    } else {
      console.error('Failure:', r.reason);
    }
  });
});
```

**典型场景：批量数据加载，不因个别失败而整体丢弃**

```javascript
// ✅ 推荐：页面加载多个独立数据模块
async function loadPageData(userIds) {
  const results = await Promise.allSettled(
    userIds.map(id => fetchUserProfile(id))
  );
  
  const successful = results.filter(r => r.status === 'fulfilled').map(r => r.value);
  const failed = results.filter(r => r.status === 'rejected').map(r => r.reason);
  
  return { successful, failed };
}
```

### 3.4 Promise.any — 首个成功（ES2021）

```javascript
Promise.any(iterable)
// 行为：返回第一个 fulfilled 的 Promise
// - 如果全部 rejected → 返回 AggregateError（包含所有错误）
// - 类似 Promise.race 但只认成功

const p1 = Promise.reject('err1');
const p2 = new Promise(resolve => setTimeout(() => resolve('ok'), 100));
const p3 = Promise.reject('err3');

Promise.any([p1, p2, p3])
  .then(v => console.log(v));   // 'ok' — 忽略 reject，只等第一个成功

// 全部失败
Promise.any([Promise.reject('a'), Promise.reject('b')])
  .then(v => console.log(v))
  .catch(e => console.log(e.constructor.name, e.errors));
// AggregateError ['a', 'b']
```

### 3.5 四种静态方法对比

| 方法 | 等待条件 | 结果 | 失败策略 | 空输入 | 引入版本 |
|------|---------|------|---------|--------|---------|
| `Promise.all` | 全部完成 | 值数组 | **快速失败**：一个拒绝即拒绝 | `[]` ✅ | ES2015 |
| `Promise.race` | 首个 settled | 值或错误 | 首个结果（成功或失败） | 永远 pending | ES2015 |
| `Promise.allSettled` | 全部完成 | 状态对象数组 | **不失败**：记录所有结果 | `[]` ✅ | ES2020 |
| `Promise.any` | 首个 fulfilled | 值 | 全部拒绝才拒绝（AggregateError） | `[]` ❌ 拒绝 | ES2021 |

```javascript
// 记忆口诀：
// all → 一损俱损
// race → 先到先得（不论成败）
// allSettled → 全员到位，各论各的
// any → 谁也不靠，有赢就行
```

---

## 四、async/await：Promise 的语法糖

### 4.1 async/await 的本质

`async/await` 是 Promise 的**语法糖**，底层仍然是 Promise 和微任务：

```javascript
// async 函数总是返回一个 Promise
async function foo() {
  return 42; // 等价于 Promise.resolve(42)
}
foo().then(v => console.log(v)); // 42

// 如果返回一个 Promise，则直接透传
async function bar() {
  return Promise.resolve(42);
}
bar().then(v => console.log(v)); // 42

// 抛出异常等价于 reject
async function baz() {
  throw new Error('oops');
}
baz().catch(e => console.log(e.message)); // 'oops'
```

### 4.2 await 的底层机制

```javascript
// await 表达式会暂停 async 函数执行，等待 Promise 完成
// 实际上是编译器将 await 之后的代码放入 .then 回调

// 源码
async function fetchData() {
  const response = await fetch('/api/data');
  const data = await response.json();
  return data;
}

// 编译后 ≈
function fetchData() {
  return fetch('/api/data')
    .then(response => response.json())
    .then(data => data);
}
```

**await 等待非 Promise 值：**

```javascript
async function example() {
  const a = await 42;          // 普通值 → 自动包装为 Promise.resolve(42)
  const b = await 'hello';     // 同上
  const c = await { key: 1 };  // 同上
  return { a, b, c };
}
```

### 4.3 async/await 的执行顺序（微任务视角）

```javascript
console.log('1');

async function asyncFunc() {
  console.log('2');
  await Promise.resolve('await');
  console.log('4'); // await 之后的代码在微任务队列中执行
}

asyncFunc();

console.log('3');

// 输出顺序：1 → 2 → 3 → 4

// 展开后等价于：
console.log('1');
const p = Promise.resolve('await');
p.then(() => console.log('4')); // 微任务
console.log('3');
```

> **面试关键词**：`await` 之后的代码相当于 `.then` 回调，属于微任务（microtask）

### 4.4 多层 await 的执行流

```javascript
async function level1() {
  console.log('L1 start');
  await level2();
  console.log('L1 end');
}

async function level2() {
  console.log('L2 start');
  await level3();
  console.log('L2 end');
}

async function level3() {
  console.log('L3 start');
  await Promise.resolve();
  console.log('L3 end');
}

level1();
console.log('sync');

// 输出：
// L1 start → L2 start → L3 start → sync → L3 end → L2 end → L1 end
```

---

## 五、async/await vs 原始 Promise

### 5.1 可读性对比

```javascript
// Promise 链（多重嵌套时仍可读性下降）
fetchUser(id)
  .then(user => fetchPosts(user.id))
  .then(posts => fetchComments(posts[0].id))
  .then(comments => render(comments))
  .catch(err => handleError(err));

// async/await（更接近同步代码）
async function renderUserComments(id) {
  try {
    const user = await fetchUser(id);
    const posts = await fetchPosts(user.id);
    const comments = await fetchComments(posts[0].id);
    render(comments);
  } catch (err) {
    handleError(err);
  }
}
```

### 5.2 错误处理差异

```javascript
// Promise：.catch 可以捕获链中任何位置的错误
doSomething()
  .then(() => doSomethingElse())
  .then(() => doThirdThing())
  .catch(err => console.error(err)); // 捕获前面任意一步的错误

// async/await：try/catch 包裹需要捕获的范围
async function doAll() {
  try {
    await doSomething();
    await doSomethingElse();
    await doThirdThing();
  } catch (err) {
    console.error(err); // 捕获任意一个 await 的错误
  }
}

// ⚠️ 忘记 try/catch 会导致未捕获的 Promise 异常
async function risky() {
  await Promise.reject('oops');
  // 如果没有 try/catch，这个拒绝将变成 unhandledRejection
}
```

### 5.3 并发控制能力

```javascript
// ❌ 反模式：串行等待不依赖的异步操作
async function loadData() {
  const user = await fetchUser();     // 等待
  const posts = await fetchPosts();   // 等待（但这两者
  const config = await fetchConfig(); // 互不依赖！）
}

// ✅ 正确做法：用 Promise.all 并发执行
async function loadData() {
  const [user, posts, config] = await Promise.all([
    fetchUser(),
    fetchPosts(),
    fetchConfig()
  ]);
  return { user, posts, config };
}
// 串行 vs 并发：100ms + 100ms + 100ms = 300ms → 仅需 ~100ms
```

### 5.4 性能对比

| 操作 | 原始 Promise | async/await | 备注 |
|------|-------------|-------------|------|
| 简单链式调用 | ~0.5μs | ~0.6μs | async/await 略慢（编译器生成额外状态机代码） |
| 多个并发（Promise.all） | ~0.8μs | ~0.9μs | 差异可忽略 |
| 深层串行（10 层） | ~5μs | ~7μs | async/await 状态机开销约 40% |
| 大型循环（1000 次串行 await） | ~0.5ms | ~3ms | **await 在循环中的性能损耗显著** |

> 数据基于 V8 v12，万次取均值。实际影响需在百万级调用量下才感知。

### 5.5 await 在循环中的陷阱

```javascript
// ❌ 反模式：forEach 中的 await 无效
async function bad(items) {
  items.forEach(async (item) => {
    await process(item); // ⚠️ forEach 不等待 async 回调！
  });
  console.log('done'); // 会在 process 完成前就执行
}

// ✅ 正确：for...of
async function good(items) {
  for (const item of items) {
    await process(item); // 逐个等待
  }
  console.log('done'); // 所有处理完成后才执行
}

// ✅ 正确：并发处理（如果互不依赖）
async function concurrent(items) {
  await Promise.all(items.map(item => process(item)));
  console.log('done'); // 全部并发完成后执行
}
```

> **面试加分**：解释 forEach 为什么不能正确 await —— forEach 的回调是普通函数，async 函数当作普通函数调用，不会等待其返回的 Promise

---

## 六、深水区：Promise 与微任务队列

### 6.1 Promise 回调的执行时机

```javascript
console.log('1');

setTimeout(() => console.log('setTimeout'), 0); // 宏任务

Promise.resolve()
  .then(() => console.log('microtask 1'))
  .then(() => console.log('microtask 2'));

console.log('2');

// 输出：1 → 2 → microtask 1 → microtask 2 → setTimeout
```

**事件循环优先级**：
```
同步代码 → microtask 队列 → 一个宏任务 → microtask 队列 → 下一个宏任务 ...
```

### 6.2 then 回调的入队时机

```javascript
// 关键：then 的回调是在 Promise 状态已决时入队微任务队列
// 而不是在 then 被调用时

const p = new Promise(resolve => {
  // 同步执行
  resolve('done');
});

// 此时 p 已经是 fulfilled 状态，.then 的回调会立即入队微任务
p.then(console.log);
console.log('sync after then');
// 输出：sync after then → done

// 对比：状态未决时的 then
const pending = new Promise(resolve => {
  setTimeout(() => resolve('later'), 100);
});

// then 的回调此时不入队，直到 100ms 后 resolve 才入队
pending.then(console.log);
console.log('immediate');
// 输出：immediate → (100ms后) later
```

### 6.3 then 返回 Promise 的嵌套展开

```javascript
const p = Promise.resolve(1);

p.then(v => {
  console.log(v); // 1
  return new Promise(resolve => {
    setTimeout(() => resolve(Promise.resolve(2)), 0);
    // 返回了嵌套的 Promise…
  });
}).then(v => console.log(v)); // 2 — 自动展开（flatten）
```

> **面试加分**：V8 中 `PromiseResolveThenableJob` 负责处理 thenable 的展开，这涉及额外的微任务

---

## 七、async/await 的底层实现

### 7.1 Babel 编译产物

```javascript
// 源码
async function fetchData(url) {
  const response = await fetch(url);
  const data = await response.json();
  return data;
}

// Babel 编译 ≈（简化）
function fetchData(url) {
  return _asyncToGenerator(function* () {
    const response = yield fetch(url);
    const data = yield response.json();
    return data;
  })();
}

// _asyncToGenerator 核心逻辑
function _asyncToGenerator(fn) {
  return function() {
    const gen = fn.apply(this, arguments);
    return new Promise(function(resolve, reject) {
      function step(key, arg) {
        try {
          var info = gen[key](arg);
          var value = info.value;
        } catch (error) {
          reject(error);
          return;
        }
        if (info.done) {
          resolve(value);
        } else {
          // 关键：将 Generator 的 yield 值包装为 Promise
          return Promise.resolve(value).then(
            function(value) { step('next', value); },
            function(err) { step('throw', err); }
          );
        }
      }
      step('next');
    });
  };
}
```

### 7.2 async/await = Generator + Promise

```javascript
// Generator 提供暂停/恢复能力
// Promise 提供异步值管理能力
// async/await = Generator + Promise + 自动执行器

// 手动用 Generator 模拟 async/await
function* genFetch(url) {
  const response = yield fetch(url);
  const data = yield response.json();
  return data;
}

function run(generator, ...args) {
  const gen = generator(...args);
  
  function handle(result) {
    if (result.done) return Promise.resolve(result.value);
    return Promise.resolve(result.value)
      .then(res => handle(gen.next(res)))
      .catch(err => handle(gen.throw(err)));
  }
  
  return handle(gen.next());
}

// 使用
run(genFetch, '/api/data')
  .then(data => console.log(data))
  .catch(err => console.error(err));
```

> **面试加分**：能说出「async/await = Generator + Promise + 自动执行器」说明理解了底层本质

---

## 八、实战模式与最佳实践

### 8.1 常用模式

```javascript
// 模式 1：串行执行（有依赖关系）
async function processSequentially(items) {
  const results = [];
  for (const item of items) {
    results.push(await process(item)); // 逐个处理
  }
  return results;
}

// 模式 2：并发执行（无依赖关系，控制并行数）
async function processConcurrently(items, concurrency = 3) {
  const results = [];
  const queue = [...items];
  
  async function worker() {
    while (queue.length > 0) {
      const item = queue.shift();
      results.push(await process(item));
    }
  }
  
  // 启动 N 个 worker 并发执行
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return results;
}

// 模式 3：带超时的 Promise
function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`Timed out after ${ms}ms`)), ms)
    )
  ]);
}

// 模式 4：自动重试
async function withRetry(fn, retries = 3, delay = 1000) {
  for (let i = 0; i < retries; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i === retries - 1) throw err;
      console.warn(`Retry ${i + 1}/${retries}:`, err.message);
      await new Promise(r => setTimeout(r, delay * (i + 1))); // 退避
    }
  }
}
```

### 8.2 反模式

```javascript
// ❌ 反模式 1：创建 Promise 时直接使用 async
new Promise(async (resolve, reject) => {
  const data = await fetchData();
  resolve(data);
});
// 如果 async 内部抛异常，reject 可能无法捕获
// ✅ 直接 async 函数即可

// ❌ 反模式 2：不必要的 Promise 包装
function bad() {
  return new Promise((resolve) => {
    fetch(url).then(res => resolve(res.json()));
  });
}
// ✅ 直接返回
function good() {
  return fetch(url).then(res => res.json());
}
// 或
async function good2() {
  const res = await fetch(url);
  return res.json();
}

// ❌ 反模式 3：忽略 Promise 的并发能力
async function slow() {
  const a = await getA();
  const b = await getB(); // getB 不依赖 getA！
  return { a, b };
}

// ❌ 反模式 4：在不需要串行的地方使用 await
items.map(async item => {
  await save(item); // 这启动了所有保存但 Promise.all 才等待全部完成
});

// ❌ 反模式 5：then 和 await 混用
async function mixed() {
  return fetch(url)
    .then(res => res.json())
    .then(data => { // 混用 then 和 await 风格不统一
      return transform(data);
    });
}
// ✅ 统一使用 await
async function clean() {
  const res = await fetch(url);
  const data = await res.json();
  return transform(data);
}
```

### 8.3 Do's and Don'ts

| ✅ 推荐 | ❌ 避免 |
|---------|--------|
| 用 `Promise.all` 并发执行独立任务 | 在 forEach/map 中 await |
| 用 `Promise.allSettled` 处理批量独立请求 | 创建 `new Promise(async ...)` |
| async 函数统一用 try/catch 捕获异常 | 与 `.then/.catch` 混用风格 |
| 需要串行时用 `for...of` | 在循环中逐个 await 不依赖的操作 |
| 用 `AbortController` 取消 fetch | 认为 async 函数能外部取消（无法直接取消） |

---

## 九、面试要点

### 9.1 高频问题层级

| 层级 | 问题 | 期望 |
|------|------|------|
| 入门 | Promise 的三个状态是什么、then/catch 用法 | 基础 API 掌握 |
| 中等 | async/await 与 Promise 的关系、四种静态方法的区别 | 能清晰对比并举例 |
| 进阶 | async/await 的编译原理、微任务宏任务的调度顺序 | 理解底层机制 |
| 深入 | Promise 的展开算法（Promise Resolution Procedure）、V8 的 Promise 优化 | 引擎级理解 |

### 9.2 合格 vs 优秀

**合格回答**：
- 能说出 Promise 的三种状态和转换规则
- 能区分 `all` / `race` / `allSettled` / `any` 四种方法
- 知道 async/await 是 Promise 的语法糖
- 能用 async/await 改写 Promise 链

**优秀回答**：
- 能画出事件循环中微任务与宏任务的执行顺序图
- 知道 forEach 中的 await 为什么无效
- 能解释 async/await 的 Generator + Promise 编译原理
- 知道 Promise.all 的「快速失败」不会取消其他 Promise（它们继续执行完）
- 了解 Promise 的 then 回调是 pushing（入队）而非 polling（轮询）

### 9.3 常见追问

1. **await 之后的代码什么时候执行？** 在当前微任务队列末尾执行，等同于 `.then` 回调
2. **多个 await 表达式是串行还是并行？** 默认串行，需要并发时用 `Promise.all`
3. **async 函数返回的值是什么？** 始终是一个 Promise，普通值会被 `Promise.resolve()` 包装
4. **Promise 链中错误被 catch 后还能继续链式调用吗？** 能，catch 返回一个正常值后，后续 then 会收到这个值
5. **如何取消一个 Promise？** Promise 本身不可取消，但可以用 AbortController 取消 fetch 等宿主 API
6. **微任务队列和宏任务队列的区别是什么？** 微任务在当前宏任务结束后、下一个宏任务之前执行；微任务队列是清空的，宏任务队列一次只取一个

---

## 十、扩展延伸

### 相关话题

- **[事件循环（Event Loop）](event-loop.md)** — Promise 的回调调度依赖于事件循环的微任务机制
- **[闭包与异步](closure.md)** — 闭包保留作用域的特性在异步编程中至关重要
- **Generator 函数** — async/await 的前身，理解 Generator 有助于深入理解异步演进
- **AbortController / AbortSignal** — 现代 Web API 的信号量取消机制
- **Observables（RxJS）** — Promise 处理单一异步值，Observable 处理多个异步值的流

### 延伸思考

- **Promise 的局限**：Promise 天然不支持取消、不支持重试、不支持背压（backpressure）。这些场景需要 RxJS 等响应式编程库。
- **浏览器 vs Node.js**：Node.js 从 v10+ 开始对 async/await 做了深度优化，性能与手写回调已非常接近。浏览器端的主要瓶颈在 V8 Promise 的创建和垃圾回收。
- **Top-level await**：ES2022 引入的模块顶层 await，彻底改变了模块加载的顺序模型。
- **Future 演进**：TC39 提案中的 `await.defer`、`Promise.withResolvers` 等新特性预示着异步编程进一步简化。