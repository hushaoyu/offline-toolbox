# Markdown → OneNote 技术实现文档

> 一句话定位：把 Markdown 转成「OneNote 粘贴后不掉样式」的富文本，核心难点不在 Markdown 解析，而在**剪贴板协议**和**目标软件对 HTML 的兼容性**。
>
> 面试定位：适合讲「浏览器剪贴板 API / 富文本复制 / 兼容性降级」，是一个小而完整的案例。

---

## 1. 要解决的问题

把 Markdown 粘进 OneNote，常见做法有三种，各有问题：

| 做法 | 问题 |
| --- | --- |
| 直接粘 Markdown 纯文本 | OneNote 不解析 Markdown，标题、列表全变成普通文字 |
| 粘 HTML 源码 | 同样不解析 |
| 复制网页渲染结果 | 浏览器默认只把**文本**放进剪贴板；就算带了 HTML，样式多来自外部 CSS，粘进 OneNote 会丢失 |

关键认知：**剪贴板里的 HTML 是「快照」，不会带上页面的 CSS**。所以复制前必须把样式内联到每个标签的 `style` 上，并且要针对 OneNote 的渲染怪癖做裁剪。

## 2. 架构总览

单文件实现（`tools/markdown-onenote/index.html`，约 58 KB），零构建、零依赖安装：

- `marked v12.0.2` 直接内联在页面里
- 无框架、无打包，保证双击本地文件也能用（`?src=` 拉取文档除外，需要 HTTP 环境）

数据流：

```
textarea 输入
  → marked.parse() 生成 HTML
  → 注入预览区 + applyInlineStyles() 打内联样式
  → 复制时 clone 预览 DOM
  → buildClipboardHtml() 针对 OneNote 二次改造
  → ClipboardItem 写入剪贴板（text/html + text/plain）
```

为什么选单文件而不是工程化：

1. 工具是「打开即用」的静态页，用户点开就要能用，加载链路越短越好
2. 入口只有一个文件，`registry.json` 的 `assets` 只需登记一项，安装即离线
3. 逻辑量（约 300 行 JS）不值得引入构建链

## 3. 渲染管线

输入防抖 120ms，避免每次按键都全量解析：

```js
function render() {
  preview.innerHTML = marked.parse(src.value);
  applyInlineStyles(preview);
}
src.addEventListener('input', function () {
  clearTimeout(timer);
  timer = setTimeout(render, 120);
});
```

`applyInlineStyles` 用一张「标签 → 样式串」的映射表遍历生成结果，把 `font-size / margin / color` 等全部写成元素的内联 `style`。这一步不是为网页预览服务的，而是**为了复制**：剪贴板快照只认内联样式。

## 4. 复制富文本：双格式 + 三级降级

### 4.1 主路径：异步剪贴板 API

```js
var item = new ClipboardItem({
  'text/html': new Blob([html], { type: 'text/html' }),
  'text/plain': new Blob([plain], { type: 'text/plain' })
});
navigator.clipboard.write([item]);
```

同时写两种格式是刻意设计：

- `text/html`：粘进 OneNote / Word 等富文本应用，保留排版
- `text/plain`：粘进记事本、终端时自动降级为 **Markdown 原文**，不丢内容

这就是 Web 剪贴板的标准做法——**同一份内容，多一种表示形式，由接收方挑它认识的那个**。

### 4.2 降级一：`execCommand('copy')`

`ClipboardItem` 在部分浏览器/非安全上下文不可用，此时走传统路径：

1. 创建一个离屏 `contentEditable` 容器（`position:fixed; left:-9999px`）
2. 把 HTML 塞进去
3. `Range.selectNodeContents()` + `Selection.addRange()` 选中
4. `document.execCommand('copy')`

`execCommand` 虽已标记废弃，但作为兼容兜底仍然普遍可用，比直接失败体验好得多。

### 4.3 降级二：提示手动复制

两级都失败时，提示用户手动全选预览区复制，保证功能有最后出口。

### 4.4 面试可讲点

- 为什么 `navigator.clipboard.write` 需要用户手势？——防滥用，脚本不能静默改写剪贴板
- 为什么 `ClipboardItem` 里要放 `text/plain`？——格式协商，接收方按优先级挑选
- `execCommand` 为什么还能用？——历史包袱但未移除，作为兜底成本极低

## 5. OneNote 兼容层（本工具最核心的部分）

`buildClipboardHtml()` 只操作**预览 DOM 的克隆**，不改动页面本身。针对 OneNote 的关键处理：

### 5.1 字体字号用 pt，写在块元素上

```js
var headingSizes = { H1: '18pt', H2: '15pt', H3: '12.75pt', H4: '11.25pt', H5: '10pt', H6: '9pt' };
```

OneNote 的粘贴引擎对继承样式支持很差：外层 `div` 上写了字体，里层段落不一定生效。因此把 `fontFamily / fontSize / lineHeight / margin` **直接写到每个 `h1-h6 / p / li` 上**，并统一用排版单位 `pt` 而不是 `px`。

### 5.2 代码块 → 单格表格

OneNote 会把 `<pre>` 的段落底色处理成「逐行高亮」，整块背景断成一条一条。解决办法：把整个 `<pre>` 替换成一个**单格 table**，用单元格承载底色和边框：

```js
var table = document.createElement('table');
var block = table.createTBody().insertRow().insertCell();
block.setAttribute('bgcolor', '#f2f6fb');
```

同时处理空白：

- 行尾换行 `\n` 移除（marked 会多加一个）
- 每行用 `<br>` 连接
- 制表符展开成 4 空格
- 行首/行尾空格和连续空格转成 `\u00a0`（不换行空格），防止 HTML 折叠空白导致缩进丢失；中间空格保留普通空格，避免整行变成不可断开的超长文本

### 5.3 引用块 → 段落前缀 + 缩进

带 `border-left` 的 `<blockquote>` 粘进 OneNote 会被渲染成真实表格（OneNote 用表格模拟左边条）。处理方式：

- 移除 `border-left` 和背景色
- 每个段落前插入 `<strong>引用｜</strong>` 作为视觉标识
- 缩进用段落自身的 `marginLeft: 12pt`

### 5.4 列表保留原生结构

`<ol>/<ul>` 不转表格，保留浏览器原生编号和嵌套，只把 `padding-left` 换成 `margin-left: 20pt`——OneNote 对列表的 padding 处理不一致，margin 更稳定。

这整套逻辑的本质：**不是还原网页外观，而是适配目标编辑器的渲染模型**。

## 6. URL 参数协议（与宿主壳的契约）

工具被壳以 iframe 方式嵌入，参数即接口：

| 参数 | 作用 |
| --- | --- |
| `?src=` | 加载同源 Markdown 文档，如 `?src=../../docs/tools/upload-lab/design.md` |
| `view=preview` | 只读模式：隐藏源码栏，只保留预览和复制按钮 |
| `embed` | 嵌入模式：隐藏工具自己的返回按钮，避免和壳的返回按钮重复 |

`?src=` 做了两层处理：

```js
var target = new URL(srcParam, location.href);      // 相对路径按当前页解析，适配 GitHub Pages 子路径
if (target && target.origin === location.origin) {  // 只允许同源
  fetch(target.href, { cache: 'no-cache' });
}
```

用 `new URL(src, base)` 而不是手工拼接字符串，是因为部署在仓库子路径下，相对路径要按实际页面地址解析；`origin` 比对则阻止它变成任意 URL 的代理阅读器。

## 7. 主题同步（跨 iframe）

壳切换主题时，iframe 里的工具要跟着变。两者同源，可以直接共享 `localStorage`：

```js
theme = localStorage.getItem('toolbox.theme');       // 优先读壳写入的主题
// 兜底：系统 prefers-color-scheme
window.addEventListener('storage', function (event) {
  if (event.key === 'toolbox.theme') apply(event.newValue);
});
```

要点：

- `storage` 事件只在**其他文档**修改时触发，iframe 与壳正好是不同文档，天然可用
- 同时同步 `<meta name="theme-color">`，移动端地址栏颜色一致
- 兜底逻辑让工具单独打开时也能跟随系统主题

## 8. 其他交互细节

- **拖拽本地文件**：`window` 上监听 `dragover` 阻止默认跳转，`drop` 里用 `file.text()` 读取，扩展名白名单 `.md/.markdown/.txt`。纯本地读取，不上传
- **分栏拖动**：`clampLeft()` 保证左栏不小于 240px、右栏不小于 320px，避免拖到不可用状态
- **清空按钮**：只读模式下隐藏，防止误操作

## 9. 缓存与部署

- 工具无独立 SW，注册根 `../../sw.js`（scope 覆盖整个站点），由壳统一做「按需缓存 + 卸载删除」
- `registry.json` 的 `assets` 只登记入口文件；改代码后递增工具 `version`，首页出现「更新」按钮
- 文档 md 也走 SW 缓存，改了文档要递增壳的 `VERSION`

## 10. 已知取舍

| 取舍 | 说明 |
| --- | --- |
| 未接 DOMPurify | 输入来自本地文件或仓库内文档，信任来源；如果要做公网「粘贴任意 HTML」版本，必须补消毒 |
| `execCommand` 保留 | 已废弃但兼容性最好，作为第二级降级 |
| 全量重渲染 | 大文档（数千行）每次输入都全量 parse，简单优先；真要优化可做分段渲染或 Worker |
| 固定样式表 | OneNote 主题差异（深色模式等）不做适配，保证浅色底粘贴效果稳定 |

## 11. 面试可讲点（速记）

1. **富文本复制的本质**：剪贴板是「多格式快照」，样式必须内联，外部 CSS 不跟随
2. **降级链设计**：`ClipboardItem` → `execCommand` → 手动，逐级兜底而不是直接失败
3. **兼容性思维**：同一份 HTML，浏览器渲染和 OneNote 渲染是两套模型，要为目标端做 DOM 改造（代码块转表格、引用转段落）
4. **接口即参数**：`?src / ?view / ?embed` 三个参数把工具变成可被宿主编排的组件
5. **同源 localStorage + storage 事件**：跨 iframe 同步主题的最小方案
