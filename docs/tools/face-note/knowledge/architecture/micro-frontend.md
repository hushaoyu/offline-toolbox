# 微前端架构：样式隔离、JS 沙箱与 Module Federation

微前端解决的是「一个大型前端应用被多个团队长期并行开发」的问题，不是简单的代码拆分。面试时先说清适用边界，再讲隔离与通信，最后落到 qiankun / Module Federation 的取舍。

## 一、什么时候需要微前端

适合：

- 多个团队独立开发、独立发布，但需要统一入口和导航。
- 老系统需要逐步迁移，不能一次性重写。
- 不同子应用技术栈不同（Vue 2、Vue 3、React 并存）。
- 子应用需要独立部署、独立回滚。

不适合：

- 单团队、小项目，拆分只会增加通信和构建成本。
- 子应用之间强耦合、频繁共享状态。
- 没有统一的发布规范和监控体系。

## 二、三种集成方式

| 方式 | 隔离性 | 体验 | 适用场景 |
| --- | --- | --- | --- |
| iframe | 最强，天然隔离 JS/CSS | 路由、弹窗、通信、性能较差 | 老系统嵌入、强隔离场景 |
| JS 沙箱 + 动态加载 | 中等，需要自己实现隔离 | 接近单页应用 | qiankun、single-spa |
| Module Federation | 构建期/运行期共享模块 | 体验好，依赖共享复杂 | 同技术栈、Webpack 5 / Rspack |

## 三、样式隔离

### 3.1 常用方案

- **CSS Modules / scoped**：构建期把类名改成唯一值，成本低，但管不住全局样式和第三方组件。
- **Shadow DOM**：浏览器原生隔离，最彻底；缺点是 React/Vue 事件、弹窗挂载、主题变量需要额外适配。
- **iframe**：天然隔离；缺点是通信和路由体验差。
- **运行时前缀**：给子应用根节点加唯一属性，配合 `postcss` 自动加前缀；qiankun 的 `experimentalStyleIsolation` 就是类似思路。
- **严格隔离**：qiankun `strictStyleIsolation` 使用 Shadow DOM。

### 3.2 常见坑

- 子应用重置了 `body`、`html` 样式，影响主应用。
- 全局弹窗、Toast 挂到 `document.body`，逃出子应用容器。
- 主题变量通过 CSS 变量注入，隔离后变量无法继承。
- 第三方组件库样式被主应用覆盖。

实践建议：主应用提供 CSS 变量和设计 token，子应用只消费不覆盖；弹窗统一挂到主应用容器；对确实需要全局的样式做白名单。

## 四、JS 沙箱

### 4.1 快照沙箱

激活时记录 `window` 上的属性快照，卸载时恢复。

```js
class SnapshotSandbox {
  constructor() {
    this.snapshot = {};
    this.modified = {};
  }
  active() {
    this.snapshot = { ...window };
    Object.keys(this.modified).forEach((key) => { window[key] = this.modified[key]; });
  }
  inactive() {
    Object.keys(window).forEach((key) => {
      if (!(key in this.snapshot)) delete window[key];
      else if (window[key] !== this.snapshot[key]) this.modified[key] = window[key];
    });
    Object.keys(this.snapshot).forEach((key) => { window[key] = this.snapshot[key]; });
  }
}
```

问题：只能单实例运行，无法同时激活多个子应用；全量遍历 `window` 有性能开销。

### 4.2 Proxy 沙箱

用 `Proxy` 劫持子应用对 `window` 的读写，每个子应用一份独立的 `fakeWindow`。

```js
function createProxySandbox() {
  const fakeWindow = Object.create(null);
  return new Proxy(fakeWindow, {
    get(target, key) {
      if (key in target) return target[key];
      return window[key];
    },
    set(target, key, value) {
      target[key] = value;
      return true;
    },
    has(target, key) {
      return key in target || key in window;
    }
  });
}
```

难点：`window` 上的原生方法、事件、定时器需要正确绑定；`document`、`location` 也要处理；`with` 语句或构建期注入可以缩小改造范围。

### 4.3 iframe 沙箱

用隐藏 iframe 的 `window` 作为执行上下文，天然隔离。缺点是跨 iframe 传对象需要处理、调试成本高。

## 五、应用通信

| 方式 | 特点 | 适用 |
| --- | --- | --- |
| Props / 主应用下发 | 简单、单向 | 主应用向子应用传用户、主题 |
| 全局事件总线 | 解耦、易滥用 | 少量跨应用事件 |
| 共享状态（如 Redux/Pinia 实例） | 强一致，耦合高 | 同技术栈、状态简单 |
| URL / 路由参数 | 可刷新、可分享 | 页面级状态 |
| `postMessage` | 跨 iframe、跨源安全 | iframe 集成 |

建议：通信协议集中定义事件名和 payload 类型；禁止子应用直接修改主应用 store；跨应用调用加超时和错误处理。

## 六、qiankun 与 Module Federation

### qiankun

- 基于 single-spa，负责子应用注册、生命周期、沙箱、样式隔离。
- 子应用需要暴露 `bootstrap`、`mount`、`unmount`。
- 适合异构技术栈、渐进迁移。
- 注意：公共依赖重复加载、路由冲突、子应用独立运行与嵌入运行两套入口。

### Module Federation

```js
// 主应用 webpack.config.js
new ModuleFederationPlugin({
  name: 'shell',
  remotes: { shop: 'shop@https://cdn.example.com/remoteEntry.js' },
  shared: { react: { singleton: true }, 'react-dom': { singleton: true } }
});
```

- 运行期共享模块，避免重复打包 React/Vue。
- `shared` 的 `singleton`、`requiredVersion` 配置不当会出现多实例问题（React hooks 报错、Context 不共享）。
- 更适合同技术栈、构建体系统一的团队。

### 取舍

| 维度 | qiankun | Module Federation |
| --- | --- | --- |
| 技术栈 | 可异构 | 倾向同栈 |
| 隔离 | 自带沙箱/样式隔离 | 需要自己控制 |
| 依赖共享 | 较弱 | 强 |
| 迁移成本 | 低，老应用可直接接入 | 需要改构建 |
| 调试 | 生命周期清晰 | 依赖共享问题较隐蔽 |

## 七、生产落地清单

- 子应用支持独立运行和嵌入运行两种模式。
- 统一路由基座，避免 history 冲突。
- 统一登录态、权限、主题、埋点、错误上报。
- 公共依赖版本收敛，避免多份 React/Vue。
- 子应用加载失败要有兜底页和重试。
- 发布顺序、回滚策略、灰度方案提前约定。
- 监控按子应用维度拆分，能定位到具体团队。

## 八、面试答题模板

1. 先讲问题：多团队并行、异构技术栈、渐进迁移。
2. 再讲隔离：样式（CSS Modules/Shadow DOM/iframe）与 JS（快照/Proxy/iframe 沙箱）。
3. 再讲通信：props、事件总线、共享状态、URL、postMessage。
4. 再讲方案：qiankun 适合异构迁移，Module Federation 适合同栈共享依赖。
5. 最后讲边界：不是所有项目都需要微前端；隔离、依赖、监控、发布规范才是落地难点。
