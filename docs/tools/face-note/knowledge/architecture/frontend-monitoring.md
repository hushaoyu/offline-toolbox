# 前端监控体系：性能指标、异常采集与上报

前端监控的目标不是「收集很多数据」，而是回答三个问题：用户卡不卡、有没有报错、问题出在哪个版本和哪类用户。面试时按「指标 → 采集 → 上报 → 分析」四层讲，比堆 API 更清晰。

## 一、性能指标

### 1.1 核心指标

| 指标 | 含义 | 采集方式 |
| --- | --- | --- |
| PV / UV | 访问量 / 独立访客 | 路由变化、埋点上报 |
| FP | 首次绘制 | `PerformanceObserver('paint')` |
| FCP | 首次内容绘制 | `PerformanceObserver('paint')` |
| LCP | 最大内容绘制 | `PerformanceObserver('largest-contentful-paint')` |
| CLS | 累计布局偏移 | `PerformanceObserver('layout-shift')` |
| INP | 交互到下次绘制 | `PerformanceObserver('event')` |
| TTFB | 首字节时间 | `performance.timing` / Navigation Timing |
| 资源耗时 | JS/CSS/图片加载 | `PerformanceObserver('resource')` |

### 1.2 采集示例

```js
function observeLCP(report) {
  if (!('PerformanceObserver' in window)) return;
  const po = new PerformanceObserver((list) => {
    const entries = list.getEntries();
    const last = entries[entries.length - 1];
    report({ name: 'LCP', value: last.startTime, element: last.element?.tagName });
  });
  po.observe({ type: 'largest-contentful-paint', buffered: true });
}

function observeCLS(report) {
  let cls = 0;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (!entry.hadRecentInput) cls += entry.value;
    }
    report({ name: 'CLS', value: cls });
  }).observe({ type: 'layout-shift', buffered: true });
}
```

生产环境建议直接用 `web-vitals`，它处理了指标口径、页面隐藏、后台标签页等细节。

## 二、错误监控

### 2.1 资源错误与运行时错误

```js
window.addEventListener('error', (event) => {
  // 资源加载失败：event.target 是元素，没有 message
  if (event.target && event.target !== window) {
    report({
      type: 'resource',
      tag: event.target.tagName,
      url: event.target.src || event.target.href
    });
  } else {
    report({
      type: 'js',
      message: event.message,
      filename: event.filename,
      lineno: event.lineno,
      colno: event.colno,
      stack: event.error?.stack
    });
  }
}, true); // 必须捕获阶段，资源错误不冒泡

window.addEventListener('unhandledrejection', (event) => {
  report({
    type: 'promise',
    reason: event.reason?.stack || String(event.reason)
  });
});
```

### 2.2 框架错误

- Vue：`app.config.errorHandler`。
- React：Error Boundary 捕获渲染错误；事件回调里的错误仍需全局监听。
- 路由：`router.onError` 捕获懒加载失败。

### 2.3 接口异常

统一请求封装里采集：

- 状态码非 2xx、超时、断网。
- 请求方法、URL（脱敏）、耗时、重试次数。
- 业务错误码与后端 traceId 关联。
- 采样与去重：同一接口短时间大量失败只上报聚合结果。

```js
async function request(url, options) {
  const start = performance.now();
  try {
    const res = await fetch(url, options);
    report({
      type: 'api',
      url,
      status: res.status,
      duration: performance.now() - start,
      ok: res.ok
    });
    return res;
  } catch (err) {
    report({ type: 'api', url, error: String(err), duration: performance.now() - start });
    throw err;
  }
}
```

## 三、上报策略

### 3.1 sendBeacon

页面卸载时用 `sendBeacon`，不阻塞跳转：

```js
function send(data) {
  const body = JSON.stringify(data);
  if (navigator.sendBeacon) {
    navigator.sendBeacon('/log', new Blob([body], { type: 'application/json' }));
  } else {
    const img = new Image();
    img.src = '/log?data=' + encodeURIComponent(body);
  }
}
```

### 3.2 批量与节流

- 内存队列 + 定时批量上报（如 5 秒或 20 条）。
- 页面隐藏、`pagehide` 时强制 flush。
- 失败重试 + 本地缓存（IndexedDB），下次启动补发。
- 限制单页上报量，避免监控拖垮性能。

### 3.3 采样与降噪

- 按用户/会话采样：`hash(userId) % 100 < sampleRate`。
- 错误按「信息 + 文件 + 行号」聚合，只上报首次和计数。
- 过滤浏览器插件、爬虫、开发环境错误。
- 灰度版本单独标记，便于对比。

### 3.4 数据字段

至少包含：`appId`、`version`、`env`、`userId`、`sessionId`、`route`、`ua`、`timestamp`、`type`、`message`、`stack`、`traceId`。

## 四、埋点体系

| 类型 | 说明 | 示例 |
| --- | --- | --- |
| 手动埋点 | 业务代码显式上报 | 点击下单、提交表单 |
| 自动埋点 | 统一监听点击/路由 | 页面 PV、按钮点击 |
| 曝光埋点 | 元素进入视口 | 商品卡片曝光 |
| 性能埋点 | 指标采集 | LCP、接口耗时 |

曝光埋点用 `IntersectionObserver`，避免滚动事件频繁计算：

```js
const io = new IntersectionObserver((entries) => {
  entries.forEach((entry) => {
    if (entry.isIntersecting) {
      report({ type: 'exposure', id: entry.target.dataset.trackId });
      io.unobserve(entry.target);
    }
  });
}, { threshold: 0.5 });
```

## 五、监控平台落地

1. **采集 SDK**：统一初始化、插件化（性能、错误、接口、埋点）。
2. **上报通道**：`sendBeacon` + 批量 + 重试 + 采样。
3. **服务端**：接收、清洗、聚合、告警。
4. **可视化**：按版本、页面、设备、地区拆分；错误堆栈聚合；性能趋势。
5. **告警**：错误率、LCP 分位值、接口失败率超过阈值时通知。
6. **闭环**：每个告警能定位到版本、commit、接口和用户，修复后验证指标回落。

## 六、常见追问

**Q：为什么用 `sendBeacon` 而不是 `fetch`？**
`fetch` 在页面卸载时可能被中断；`sendBeacon` 由浏览器调度，不阻塞卸载，适合小数据量上报。大数据量用 `fetch` + `keepalive`。

**Q：资源错误为什么要在捕获阶段监听？**
资源加载错误不冒泡，只有捕获阶段能在 `window` 上拿到。

**Q：采样会不会漏掉关键错误？**
错误可以全量、性能可以采样；关键错误按聚合去重而不是简单丢弃。采样率按业务和流量动态调整。

**Q：如何避免监控影响性能？**
异步采集、批量上报、空闲时发送（`requestIdleCallback`）、限制队列长度、避免在关键路径做序列化。

## 七、面试答题模板

1. 目标：性能、错误、接口、用户行为四类数据。
2. 指标：FP/FCP/LCP/CLS/INP/TTFB，说明采集 API 和口径。
3. 错误：`error` 捕获阶段、`unhandledrejection`、框架 errorHandler、请求封装。
4. 上报：`sendBeacon`、批量、重试、采样、离线缓存。
5. 闭环：聚合、告警、定位版本、修复验证。
