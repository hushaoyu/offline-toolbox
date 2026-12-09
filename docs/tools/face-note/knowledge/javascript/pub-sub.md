# 手写发布订阅：一次性订阅、取消订阅与错误隔离

发布订阅（EventEmitter）是前端面试的高频手写题，也是组件通信、埋点、微前端通信和状态管理的基础设施。面试官通常不只看能不能写出来，还会追问「一次性订阅怎么实现」「取消订阅为什么没生效」「某个监听器报错会不会影响其他监听器」。

## 一、先明确语义

一个最小可用的发布订阅需要满足：

- `on(event, handler)`：订阅，返回取消订阅函数。
- `once(event, handler)`：只触发一次，触发后自动移除。
- `off(event, handler)`：取消指定订阅；不传 `handler` 时清空该事件。
- `emit(event, ...args)`：同步触发所有监听器，按订阅顺序执行。
- 错误隔离：一个监听器抛错，不阻断其他监听器。
- 避免泄漏：组件卸载时必须能取消订阅。

关键设计选择：

| 选择 | 方案 | 说明 |
| --- | --- | --- |
| 数据结构 | `Map<string, Set<Function>>` | 查找 O(1)，Set 天然去重 |
| 触发方式 | 同步 | 行为可预测，便于测试；异步场景由调用方决定 |
| 错误处理 | 逐个 try/catch | 单个监听器异常不影响其他监听器 |
| once 实现 | 包装函数 + 标记 | `off` 时要能通过原函数找到包装函数 |

## 二、完整实现

```js
class EventEmitter {
  constructor() {
    this.events = new Map();
  }

  on(event, handler) {
    if (typeof handler !== 'function') {
      throw new TypeError('handler must be a function');
    }
    if (!this.events.has(event)) this.events.set(event, new Set());
    this.events.get(event).add(handler);
    return () => this.off(event, handler);
  }

  once(event, handler) {
    const wrapper = (...args) => {
      this.off(event, wrapper);
      return handler.apply(this, args);
    };
    // 关键：让 off(event, handler) 也能移除 once 包装
    wrapper.origin = handler;
    return this.on(event, wrapper);
  }

  off(event, handler) {
    const set = this.events.get(event);
    if (!set) return;
    if (!handler) {
      this.events.delete(event);
      return;
    }
    for (const fn of set) {
      if (fn === handler || fn.origin === handler) {
        set.delete(fn);
        break;
      }
    }
    if (!set.size) this.events.delete(event);
  }

  emit(event, ...args) {
    const set = this.events.get(event);
    if (!set || !set.size) return false;
    // 复制一份，避免监听器内部 on/off 影响本次遍历
    [...set].forEach((fn) => {
      try {
        fn.apply(this, args);
      } catch (err) {
        // 生产环境应接入监控，而不是静默吞掉
        if (typeof console !== 'undefined') console.error('[EventEmitter]', event, err);
      }
    });
    return true;
  }

  clear() {
    this.events.clear();
  }
}
```

## 三、几个容易写错的点

### 3.1 once 与 off 的对应关系

只用 `wrapper` 移除自己还不够。用户可能这样写：

```js
const handler = () => {};
emitter.once('ready', handler);
emitter.off('ready', handler); // 期望取消，但 Set 里存的是 wrapper
```

因此要给 `wrapper` 挂一个 `origin` 指向原函数，`off` 同时比较两者。也可以用 `WeakMap<origin, wrapper>` 维护映射。

### 3.2 emit 时复制监听器列表

如果直接 `set.forEach`，监听器内部调用 `off` 会改变 Set，导致遍历行为不确定。先 `[...set]` 复制一份，保证「本次触发的监听器集合」在开始时确定。

### 3.3 错误隔离

同步 emit 中一个监听器抛错，默认会中断后续监听器。用 try/catch 包住每个调用，并统一上报。不要吞掉错误，至少 `console.error` 或接入监控。

### 3.4 内存泄漏

- 组件卸载时调用 `off` 或执行 `on` 返回的取消函数。
- 长生命周期对象（全局 emitter）持有短生命周期回调，会导致回调里的 DOM/组件无法回收。
- 可以用 `WeakRef` 或 `FinalizationRegistry` 做兜底，但不要把弱引用当成常规解法，优先明确生命周期。

## 四、进阶扩展

```js
// 通配符：order:* 匹配 order:created
emit(event, ...args) {
  const exact = this.events.get(event);
  const wildcard = [...this.events.keys()]
    .filter((key) => key.endsWith('*') && event.startsWith(key.slice(0, -1)))
    .flatMap((key) => [...this.events.get(key)]);
  // 合并去重后执行
}

// 只保留最后一次：适合输入搜索
onLatest(event, handler) {
  this.off(event);
  return this.on(event, handler);
}

// 异步串行：适合需要按顺序执行的钩子
async emitAsync(event, ...args) {
  for (const fn of this.events.get(event) || []) {
    await fn(...args);
  }
}
```

## 五、与观察者模式的区别

| 维度 | 发布订阅 | 观察者模式 |
| --- | --- | --- |
| 耦合 | 发布者和订阅者不直接认识，通过事件中心解耦 | Subject 直接维护 Observer 列表 |
| 通信 | 事件名 + 参数 | 固定接口 `update()` |
| 典型场景 | 跨组件、跨模块通信 | 数据源与视图绑定 |
| 风险 | 事件名散落、难追踪 | 耦合更紧，但调用链清晰 |

## 六、面试答题模板

1. 先说数据结构：`Map<event, Set<handler>>`，查找快、天然去重。
2. 再说 once：包装函数触发前先 `off`，并保留 `origin` 支持按原函数取消。
3. 再说 off：不传 handler 清空事件；传了要同时匹配包装函数。
4. 再说 emit：复制列表、逐个 try/catch、返回是否有监听器。
5. 最后说边界：组件卸载取消订阅、错误上报、避免在 emit 中修改集合。

## 七、自测用例

```js
const bus = new EventEmitter();
let count = 0;
const off = bus.on('tick', () => count++);
bus.emit('tick');
bus.emit('tick');
off();
bus.emit('tick');
// count === 2

bus.once('ready', () => count++);
bus.emit('ready');
bus.emit('ready');
// count 只加 1

let reached = false;
bus.on('boom', () => { throw new Error('x'); });
bus.on('boom', () => { reached = true; });
bus.emit('boom');
// reached === true
```
