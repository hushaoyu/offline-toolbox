# 大文件上传实验室 v1 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 md-toolbox 中新增纯前端工具 `upload-lab`，可交互演示大文件切片上传、并发、暂停/继续、取消、失败重试、刷新后断点续传与合并下载。

**Architecture:** 三层解耦。`virtual-file.js` 把真实文件与确定性虚拟文件统一成 `FileSource`；`uploader.js` 只做切片、并发池、重试和状态机，通过 `server` 接口通讯；`mock-server.js` 用 IndexedDB 冒充服务端（延迟、故障注入、分片落库、合并）。`app.js` 是唯一 DOM 层，订阅引擎事件渲染。

**Tech Stack:** 原生 ES Module + JSDoc、IndexedDB、Blob、Web Crypto（SHA-256）、CSS Grid。零构建，不新增 npm 依赖。

**Spec:** [design.md](./design.md)

## 全局约束

- 不新增 `package.json`、不引入构建工具、不使用 TypeScript 编译；类型只用 JSDoc 注释。
- 工具 id 固定为 `upload-lab`，所有资源只放在 `tools/upload-lab/` 下。
- 主题沿用壳的约定：`localStorage['toolbox.theme']`、`html[data-theme]`，token 名必须与壳一致：`--bg --surface --surface-2 --panel --border --border-strong --text --muted --faint --accent --accent-soft --accent-line --primary-text --display --sans --mono`，另加 `--success --danger --warning`。
- 参数取值固定：分片 `256KB / 1MB / 2MB / 4MB`，并发 `1 / 2 / 4 / 8`，带宽 `1 / 5 / 10 MB/s / 不限速`，失败率 `0% / 5% / 20%`；默认 50MB 虚拟文件、1MB 分片、并发 4、10MB/s、0%。
- `mock-server.js` 与 `uploader.js` 不得出现任何 DOM / `document` / `window` 引用；`app.js` 不得直接操作 IndexedDB。
- 用户可见文本一律用 `textContent` 写入，禁止用 `innerHTML` 拼接文件名等外部字符串。
- 日志上限 200 条；分片矩阵只改 `data-status`，不重建 DOM。
- 支持 `prefers-reduced-motion`；窗口宽度 < 900px 时单列布局。
- Task 1–6 不改 `registry.json`、`sw.js`、`README.md`；不执行任何 git 提交（需用户另行授权）。

## 文件结构

| 文件 | 职责 | 任务 |
|---|---|---|
| `tools/upload-lab/index.html` | 页面结构、主题引导脚本、模块入口 | 1 |
| `tools/upload-lab/styles.css` | token、布局、控件、分片矩阵、日志、响应式 | 1 |
| `tools/upload-lab/mock-server.js` | 假服务端：IndexedDB 落库、延迟、故障、合并、清理 | 2 |
| `tools/upload-lab/virtual-file.js` | `fromFile` / `fromVirtual` / 确定性字节生成 / 指纹 | 3 |
| `tools/upload-lab/uploader.js` | 切片、并发池、暂停/继续/取消、重试、完成 | 4 |
| `tools/upload-lab/app.js` | DOM 渲染、事件订阅、恢复横幅、日志 | 5、6 |
| `docs/tools/upload-lab/plan.md` | 本计划 | — |
| `registry.json` / `sw.js` / `README.md` | 接入与发布 | 7 |

## Task 1: 页面骨架与样式基座

**Files:**
- Create: `tools/upload-lab/index.html`
- Create: `tools/upload-lab/styles.css`

**Interfaces:**
- Consumes: 无
- Produces: 下列 DOM id，后续任务全部依赖：`backLink themeToggle stateBadge recoveryBanner recoveryText btnRecoveryResume btnRecoveryDiscard virtualSize btnUseVirtual btnPickReal realFileInput metaName metaSize metaSource metaKey preset chunkSize concurrency bandwidth failureRate progressBar progressText speedText etaText chunkCount btnStart btnPause btnCancel btnRetry btnDownload btnClear chunkMatrix matrixHint srvId srvChunk srvProgress srvStatus srvUsage logAuto logList`

- [ ] **Step 1: 写 `index.html`**

```html
<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>大文件上传实验室</title>
<link rel="manifest" href="../../manifest.webmanifest">
<meta name="theme-color" content="#0f1115">
<link rel="icon" href="../../icons/icon-192.png" type="image/png">
<script>
  // 主题同步：与工具集壳共用 toolbox.theme，storage 事件实时跟随壳切换。
  (function () {
    var THEME_KEY = 'toolbox.theme';
    function resolve() {
      var theme = null;
      try { theme = localStorage.getItem(THEME_KEY); } catch (e) {}
      if (theme !== 'light' && theme !== 'dark') {
        theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches
          ? 'light' : 'dark';
      }
      return theme;
    }
    function apply(theme) {
      document.documentElement.dataset.theme = theme;
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute('content', theme === 'light' ? '#f3f5f8' : '#0f1115');
    }
    apply(resolve());
    window.addEventListener('storage', function (event) {
      if (event.key === THEME_KEY && (event.newValue === 'light' || event.newValue === 'dark')) {
        apply(event.newValue);
      }
    });
  })();
</script>
<link rel="stylesheet" href="./styles.css">
</head>
<body>
<header class="app-header">
  <a class="back" id="backLink" href="../../index.html" target="_top"><span class="arrow" aria-hidden="true">←</span>工具集</a>
  <div class="title-wrap">
    <h1>大文件上传实验室</h1>
    <p>切片 · 并发 · 暂停继续 · 刷新续传 · 失败重试</p>
  </div>
  <span class="state-badge" id="stateBadge" data-state="idle">空闲</span>
  <button type="button" class="ghost icon-btn" id="themeToggle" aria-label="切换亮色 / 暗色主题" title="切换主题">🌙</button>
</header>

<section class="recovery" id="recoveryBanner" hidden>
  <p id="recoveryText"></p>
  <div class="recovery-actions">
    <button type="button" class="primary" id="btnRecoveryResume">恢复上传</button>
    <button type="button" class="ghost" id="btnRecoveryDiscard">删除会话</button>
  </div>
</section>

<main class="layout">
  <div class="col-main">
    <section class="panel">
      <h2 class="panel-title">1 · 选择文件</h2>
      <div class="row">
        <label class="field">
          <span>虚拟文件大小</span>
          <select id="virtualSize">
            <option value="20971520">20 MB</option>
            <option value="52428800" selected>50 MB</option>
            <option value="104857600">100 MB</option>
            <option value="209715200">200 MB</option>
          </select>
        </label>
        <button type="button" class="primary" id="btnUseVirtual">使用虚拟文件</button>
        <button type="button" class="ghost" id="btnPickReal">选择真实文件</button>
        <input type="file" id="realFileInput" hidden>
      </div>
      <dl class="meta-grid" id="fileMeta">
        <div><dt>文件</dt><dd id="metaName">—</dd></div>
        <div><dt>大小</dt><dd id="metaSize">—</dd></div>
        <div><dt>来源</dt><dd id="metaSource">—</dd></div>
        <div><dt>fileKey</dt><dd id="metaKey">—</dd></div>
      </dl>
    </section>

    <section class="panel">
      <h2 class="panel-title">2 · 上传参数</h2>
      <div class="row">
        <label class="field"><span>预设</span>
          <select id="preset">
            <option value="normal" selected>正常</option>
            <option value="weak">弱网</option>
            <option value="chaos">故障演练</option>
          </select>
        </label>
        <label class="field"><span>分片大小</span>
          <select id="chunkSize">
            <option value="262144">256 KB</option>
            <option value="1048576" selected>1 MB</option>
            <option value="2097152">2 MB</option>
            <option value="4194304">4 MB</option>
          </select>
        </label>
        <label class="field"><span>并发数</span>
          <select id="concurrency">
            <option value="1">1</option>
            <option value="2">2</option>
            <option value="4" selected>4</option>
            <option value="8">8</option>
          </select>
        </label>
        <label class="field"><span>模拟带宽</span>
          <select id="bandwidth">
            <option value="1048576">1 MB/s</option>
            <option value="5242880">5 MB/s</option>
            <option value="10485760" selected>10 MB/s</option>
            <option value="0">不限速</option>
          </select>
        </label>
        <label class="field"><span>失败率</span>
          <select id="failureRate">
            <option value="0" selected>0%</option>
            <option value="0.05">5%</option>
            <option value="0.2">20%</option>
          </select>
        </label>
      </div>
      <p class="hint">分片大小与并发数在下次开始上传时生效。</p>
    </section>

    <section class="panel">
      <h2 class="panel-title">3 · 进度与控制</h2>
      <div class="progress">
        <div class="progress-track"><div class="progress-bar" id="progressBar"></div></div>
        <div class="progress-meta">
          <span id="progressText">0%</span>
          <span id="speedText">0 MB/s</span>
          <span id="etaText">—</span>
          <span id="chunkCount">0 / 0 片</span>
        </div>
      </div>
      <div class="row actions">
        <button type="button" class="primary" id="btnStart" disabled>开始上传</button>
        <button type="button" class="ghost" id="btnPause" disabled>暂停</button>
        <button type="button" class="danger" id="btnCancel" disabled>取消上传</button>
        <button type="button" class="ghost" id="btnRetry" disabled>重试失败分片</button>
        <a class="button ghost" id="btnDownload" hidden download>下载合并结果</a>
        <button type="button" class="ghost" id="btnClear">清理所有数据</button>
      </div>
    </section>

    <section class="panel">
      <h2 class="panel-title">4 · 分片矩阵</h2>
      <div class="matrix" id="chunkMatrix" role="list" aria-label="分片上传状态"></div>
      <p class="hint" id="matrixHint">开始上传后显示每个分片的状态。</p>
    </section>

    <section class="panel">
      <h2 class="panel-title">5 · 原理速览</h2>
      <div class="cards">
        <article class="teach-card">
          <h3>切片</h3>
          <p><code>File.slice()</code> 只创建引用，不复制数据；最后一片通常小于 chunkSize，所以进度按字节算。</p>
        </article>
        <article class="teach-card">
          <h3>并发</h3>
          <p>队列只放缺失分片，N 个 worker 循环取任务。并发越高越快，但会抢占带宽与内存。</p>
        </article>
        <article class="teach-card">
          <h3>暂停</h3>
          <p>中止在途分片，已完成的分片保留。中止不是失败，不会进入重试队列。</p>
        </article>
        <article class="teach-card">
          <h3>断点续传</h3>
          <p>服务端记录已收分片；刷新后先对账，再只补缺失部分，不能相信本地计数。</p>
        </article>
        <article class="teach-card">
          <h3>取消</h3>
          <p>与暂停的区别：取消会删除服务端会话与全部分片，数据不可恢复。</p>
        </article>
        <article class="teach-card">
          <h3>重试与幂等</h3>
          <p>失败分片按指数退避重试；重复上传同一分片时服务端直接返回成功，不重复写入。</p>
        </article>
      </div>
    </section>
  </div>

  <aside class="col-side">
    <section class="panel">
      <h2 class="panel-title">服务端视角</h2>
      <dl class="meta-grid">
        <div><dt>会话</dt><dd id="srvId">—</dd></div>
        <div><dt>chunkSize</dt><dd id="srvChunk">—</dd></div>
        <div><dt>已收</dt><dd id="srvProgress">—</dd></div>
        <div><dt>状态</dt><dd id="srvStatus">—</dd></div>
        <div><dt>IndexedDB</dt><dd id="srvUsage">—</dd></div>
      </dl>
    </section>
    <section class="panel">
      <div class="panel-head">
        <h2 class="panel-title">事件日志</h2>
        <label class="switch"><input type="checkbox" id="logAuto" checked>自动滚动</label>
      </div>
      <ol class="log" id="logList" aria-live="polite"></ol>
    </section>
  </aside>
</main>

<script type="module" src="./app.js"></script>
</body>
</html>
```

- [ ] **Step 2: 验证结构**

Run: `python -m http.server 8765`（在仓库根目录），打开 `http://localhost:8765/tools/upload-lab/index.html`。
Expected: 页面无 JS 报错（控制台只有 `app.js` 404），五个面板与右侧两栏都能显示；`?v=1&embed=1` 参数不影响结构。

- [ ] **Step 3: 写 `styles.css`**

值与壳保持同一视觉基调；若壳日后调整配色，只需同步顶部这组变量。

```css
:root {
  color-scheme: dark;
  --bg: #0f1115;
  --surface: #151922;
  --surface-2: #1b202b;
  --panel: #121620;
  --border: #232936;
  --border-strong: #2f3746;
  --text: #e9edf5;
  --muted: #98a2b3;
  --faint: #6b7484;
  --accent: #6ea8fe;
  --accent-soft: rgba(110, 168, 254, 0.14);
  --accent-line: rgba(110, 168, 254, 0.4);
  --primary-text: #0b1220;
  --success: #3ecf8e;
  --danger: #ff6b6b;
  --warning: #f5b849;
  --chunk-pending: #262d3b;
  --chunk-active: var(--accent);
  --chunk-done: var(--success);
  --chunk-failed: var(--danger);
  --chunk-paused: var(--warning);
  --radius: 12px;
  --radius-sm: 7px;
  --display: "Noto Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
  --sans: "Noto Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

:root[data-theme="light"] {
  color-scheme: light;
  --bg: #f3f5f8;
  --surface: #ffffff;
  --surface-2: #eef1f6;
  --panel: #ffffff;
  --border: #dde2ea;
  --border-strong: #c8d0dc;
  --text: #141a24;
  --muted: #5b6678;
  --faint: #8a94a6;
  --accent: #2563eb;
  --accent-soft: rgba(37, 99, 235, 0.1);
  --accent-line: rgba(37, 99, 235, 0.35);
  --primary-text: #ffffff;
  --success: #10a36a;
  --danger: #d64545;
  --warning: #b7791f;
  --chunk-pending: #e6eaf1;
}

* { box-sizing: border-box; }

html, body { min-height: 100%; }

body {
  margin: 0;
  padding: 18px clamp(12px, 3vw, 28px) 40px;
  background: var(--bg);
  color: var(--text);
  font: 14px/1.55 var(--sans);
  -webkit-font-smoothing: antialiased;
}

h1, h2, h3 { margin: 0; font-family: var(--display); }

code {
  font-family: var(--mono);
  font-size: 0.92em;
  padding: 1px 5px;
  border-radius: 5px;
  background: var(--surface-2);
  color: var(--text);
}

.app-header {
  display: flex;
  align-items: center;
  gap: 14px;
  max-width: 1360px;
  margin: 0 auto 16px;
  flex-wrap: wrap;
}

.back {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--muted);
  text-decoration: none;
  font-size: 13px;
  padding: 5px 10px;
  border: 1px solid var(--border);
  border-radius: 999px;
}
.back:hover { color: var(--text); border-color: var(--border-strong); }

.title-wrap { flex: 1; min-width: 200px; }
.title-wrap h1 { font-size: 19px; letter-spacing: 0.2px; }
.title-wrap p { margin: 2px 0 0; color: var(--muted); font-size: 12px; }

.state-badge {
  padding: 4px 12px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--muted);
  font-size: 12px;
  font-family: var(--mono);
}
.state-badge[data-state="uploading"] { color: var(--accent); border-color: var(--accent-line); background: var(--accent-soft); }
.state-badge[data-state="paused"],
.state-badge[data-state="pausing"] { color: var(--warning); border-color: var(--warning); }
.state-badge[data-state="done"] { color: var(--success); border-color: var(--success); }
.state-badge[data-state="error"] { color: var(--danger); border-color: var(--danger); }

.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 340px;
  gap: 16px;
  max-width: 1360px;
  margin: 0 auto;
  align-items: start;
}
.col-main, .col-side { display: grid; gap: 16px; min-width: 0; }

.panel {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 16px;
}
.panel-title {
  font-size: 13px;
  color: var(--muted);
  letter-spacing: 0.4px;
  margin-bottom: 12px;
}
.panel-head { display: flex; align-items: center; justify-content: space-between; }

.row { display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-end; }
.actions { margin-top: 14px; }
.field { display: grid; gap: 4px; font-size: 12px; color: var(--muted); }
.field select {
  height: 32px;
  padding: 0 8px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--text);
  font: 13px var(--sans);
}
.field select:focus-visible,
button:focus-visible,
a.button:focus-visible { outline: 2px solid var(--accent-line); outline-offset: 2px; }

button, a.button {
  height: 32px;
  padding: 0 13px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-strong);
  background: var(--surface-2);
  color: var(--text);
  font: 13px var(--sans);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  text-decoration: none;
  transition: background 0.12s ease, border-color 0.12s ease, opacity 0.12s ease;
}
button:hover:not(:disabled) { border-color: var(--accent-line); }
button:disabled { opacity: 0.42; cursor: not-allowed; }

button.primary, a.primary {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--primary-text);
  font-weight: 600;
}
button.danger { border-color: var(--danger); color: var(--danger); background: transparent; }
button.ghost, a.ghost { background: transparent; }
.icon-btn { width: 32px; padding: 0; }

.hint { margin: 10px 0 0; color: var(--faint); font-size: 12px; }

.meta-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 10px 16px;
  margin: 14px 0 0;
}
.meta-grid div { min-width: 0; }
.meta-grid dt { color: var(--faint); font-size: 11px; }
.meta-grid dd {
  margin: 2px 0 0;
  font-family: var(--mono);
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.progress-track {
  height: 10px;
  border-radius: 999px;
  background: var(--surface-2);
  overflow: hidden;
}
.progress-bar {
  height: 100%;
  width: 0;
  border-radius: 999px;
  background: var(--accent);
  transition: width 0.15s linear;
}
.progress-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  margin-top: 8px;
  color: var(--muted);
  font-family: var(--mono);
  font-size: 12px;
}

.matrix {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(13px, 1fr));
  gap: 4px;
}
.chunk {
  aspect-ratio: 1 / 1;
  border-radius: 3px;
  background: var(--chunk-pending);
  transition: background 0.15s ease;
}
.chunk[data-status="active"] { background: var(--chunk-active); }
.chunk[data-status="done"] { background: var(--chunk-done); }
.chunk[data-status="failed"] { background: var(--chunk-failed); }
.chunk[data-status="paused"] { background: var(--chunk-paused); }

.cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: 10px;
}
.teach-card {
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  padding: 11px 12px;
}
.teach-card h3 { font-size: 12px; color: var(--accent); margin-bottom: 5px; }
.teach-card p { margin: 0; font-size: 12px; color: var(--muted); }

.log {
  margin: 0;
  padding: 0;
  list-style: none;
  max-height: 380px;
  overflow-y: auto;
  font-family: var(--mono);
  font-size: 11px;
  line-height: 1.7;
}
.log li {
  display: flex;
  gap: 8px;
  padding: 2px 0;
  border-bottom: 1px solid var(--border);
  word-break: break-word;
}
.log-time { color: var(--faint); flex: none; }
.log-text { color: var(--muted); }
.log li[data-level="success"] .log-text { color: var(--success); }
.log li[data-level="warn"] .log-text { color: var(--warning); }
.log li[data-level="error"] .log-text { color: var(--danger); }

.switch { display: inline-flex; align-items: center; gap: 5px; color: var(--faint); font-size: 11px; }

.recovery {
  max-width: 1360px;
  margin: 0 auto 16px;
  padding: 12px 16px;
  border: 1px solid var(--warning);
  border-radius: var(--radius);
  background: var(--surface);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
}
.recovery p { margin: 0; font-size: 13px; color: var(--text); }
.recovery-actions { display: flex; gap: 8px; }

@media (max-width: 900px) {
  .layout { grid-template-columns: minmax(0, 1fr); }
  .col-side { order: 2; }
}

@media (prefers-reduced-motion: reduce) {
  * { transition: none !important; animation: none !important; }
}
```

- [ ] **Step 4: 验证主题与响应式**

打开页面，控制台执行 `localStorage.setItem('toolbox.theme','light'); location.reload()`。
Expected: 浅色配色生效，`html[data-theme="light"]`；缩窄窗口到 900px 以下变单列，分片矩阵仍为方格。

- [ ] **Step 5: 暂存改动**

Run: `git status --short`
Expected: 只出现 `tools/upload-lab/index.html` 与 `tools/upload-lab/styles.css` 两个未跟踪文件；本计划不做提交。

## Task 2: 假服务端（IndexedDB）

**Files:**
- Create: `tools/upload-lab/mock-server.js`

**Interfaces:**
- Consumes: 无
- Produces:
  - `createMockServer(config?)` → 服务端实例，config 字段 `baseLatency`（ms，默认 60）、`jitter`（ms，默认 80）、`bandwidth`（字节/秒，默认 10MB）、`failureRate`（0–1，默认 0）；实例方法 `configure(partial)`、`initSession(meta, chunkSize)`、`getSession(id)`、`putChunk({ sessionId, index, blob, signal })`、`completeSession(id)`、`cancelSession(id)`、`listIncompleteSessions()`、`estimateStorage()`、`clearAll()`
  - `MockHttpError`：字段 `status`、`code`、`message`
  - `@typedef SessionView`：`id, fileKey, name, size, type, lastModified, source, seed, chunkSize, totalChunks, received, receivedBytes, status, createdAt, updatedAt, completedAt`
  - 返回值：`initSession` / `getSession` / `putChunk` → `SessionView`；`completeSession` → `{ blob, session }`；`cancelSession` → `{ freedBytes }`；`estimateStorage` → `{ supported, usage, quota }`

- [ ] **Step 1: 写完整模块**

```js
/**
 * 假服务端：用函数调用模拟 HTTP 接口，数据落 IndexedDB。
 * 不依赖 DOM，可单独在控制台里调用验证。
 */

const DB_NAME = 'toolbox-upload-lab';
const DB_VERSION = 1;
const SESSIONS = 'sessions';
const CHUNKS = 'chunks';

/**
 * @typedef {Object} SessionView
 * @property {string} id
 * @property {string} fileKey
 * @property {string} name
 * @property {number} size
 * @property {string} type
 * @property {number} lastModified
 * @property {'real'|'virtual'} source
 * @property {number} [seed]
 * @property {number} chunkSize
 * @property {number} totalChunks
 * @property {number[]} received
 * @property {number} receivedBytes
 * @property {'uploading'|'completed'} status
 * @property {number} createdAt
 * @property {number} updatedAt
 * @property {number} [completedAt]
 */

export class MockHttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'MockHttpError';
    this.status = status;
    this.code = code;
  }
}

function abortError() {
  return new DOMException('上传已中止', 'AbortError');
}

function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      reject(abortError());
      return;
    }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, Math.max(0, ms));
    function onAbort() {
      clearTimeout(timer);
      reject(abortError());
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

function promisify(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function done(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || abortError());
  });
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SESSIONS)) {
        const store = db.createObjectStore(SESSIONS, { keyPath: 'id' });
        store.createIndex('fileKey', 'fileKey', { unique: false });
      }
      if (!db.objectStoreNames.contains(CHUNKS)) {
        db.createObjectStore(CHUNKS, { keyPath: ['sessionId', 'index'] });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function toView(record) {
  return {
    id: record.id,
    fileKey: record.fileKey,
    name: record.name,
    size: record.size,
    type: record.type || '',
    lastModified: record.lastModified,
    source: record.source,
    seed: record.seed,
    chunkSize: record.chunkSize,
    totalChunks: record.totalChunks,
    received: [...record.received],
    receivedBytes: record.receivedBytes,
    status: record.status,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    completedAt: record.completedAt,
  };
}

export function createMockServer(initial = {}) {
  const config = {
    baseLatency: 60,
    jitter: 80,
    bandwidth: 10 * 1024 * 1024,
    failureRate: 0,
    ...initial,
  };
  let dbPromise = null;

  const db = () => {
    if (!dbPromise) dbPromise = openDatabase();
    return dbPromise;
  };

  function configure(partial) {
    Object.assign(config, partial || {});
  }

  async function findOpenSession(database, fileKey) {
    const tx = database.transaction(SESSIONS, 'readonly');
    const index = tx.objectStore(SESSIONS).index('fileKey');
    const list = await promisify(index.getAll(fileKey));
    const open = list.filter((item) => item.status !== 'completed');
    open.sort((a, b) => b.updatedAt - a.updatedAt);
    return open[0] || null;
  }

  async function initSession(meta, chunkSize) {
    if (!Number.isFinite(chunkSize) || chunkSize <= 0) {
      throw new MockHttpError(400, 'BAD_CHUNK_SIZE', '分片大小无效');
    }
    if (!meta || !meta.fileKey || !Number.isFinite(meta.size) || meta.size <= 0) {
      throw new MockHttpError(400, 'BAD_META', '文件信息不完整');
    }
    const database = await db();
    const existing = await findOpenSession(database, meta.fileKey);
    if (existing) {
      if (existing.chunkSize !== chunkSize) {
        throw new MockHttpError(
          409,
          'CHUNK_SIZE_MISMATCH',
          `会话 ${existing.id.slice(0, 8)} 使用 ${existing.chunkSize} 字节分片，请改回该值`,
        );
      }
      const record = { ...existing, updatedAt: Date.now(), status: 'uploading' };
      const tx = database.transaction(SESSIONS, 'readwrite');
      tx.objectStore(SESSIONS).put(record);
      await done(tx);
      return toView(record);
    }
    const totalChunks = Math.ceil(meta.size / chunkSize);
    const record = {
      id: crypto.randomUUID(),
      fileKey: meta.fileKey,
      name: meta.name,
      size: meta.size,
      type: meta.type || '',
      lastModified: meta.lastModified || 0,
      source: meta.source || 'real',
      seed: meta.seed,
      chunkSize,
      totalChunks,
      received: [],
      receivedBytes: 0,
      status: 'uploading',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const tx = database.transaction(SESSIONS, 'readwrite');
    tx.objectStore(SESSIONS).add(record);
    await done(tx);
    return toView(record);
  }

  async function getSession(sessionId) {
    const database = await db();
    const tx = database.transaction(SESSIONS, 'readonly');
    const record = await promisify(tx.objectStore(SESSIONS).get(sessionId));
    if (!record) throw new MockHttpError(404, 'SESSION_NOT_FOUND', '会话不存在');
    return toView(record);
  }

  async function putChunk({ sessionId, index, blob, signal }) {
    const byteLength = blob ? blob.size : 0;
    const latency = config.baseLatency + byteLength / config.bandwidth + Math.random() * config.jitter;
    await delay(latency, signal);
    if (Math.random() < config.failureRate) {
      throw new MockHttpError(500, 'INJECTED_FAULT', '服务端注入失败');
    }
    const database = await db();
    const tx = database.transaction([SESSIONS, CHUNKS], 'readwrite');
    const sessionStore = tx.objectStore(SESSIONS);
    const chunkStore = tx.objectStore(CHUNKS);
    const record = await promisify(sessionStore.get(sessionId));
    if (!record) {
      tx.abort();
      throw new MockHttpError(404, 'SESSION_NOT_FOUND', '会话不存在');
    }
    if (!Number.isInteger(index) || index < 0 || index >= record.totalChunks) {
      tx.abort();
      throw new MockHttpError(400, 'BAD_INDEX', '分片序号越界');
    }
    const exists = await promisify(chunkStore.getKey([sessionId, index]));
    if (exists !== undefined) {
      await done(tx);
      return toView(record);
    }
    chunkStore.put({ sessionId, index, blob, size: byteLength, receivedAt: Date.now() });
    record.received = [...record.received, index].sort((a, b) => a - b);
    record.receivedBytes += byteLength;
    record.updatedAt = Date.now();
    record.status = 'uploading';
    sessionStore.put(record);
    await done(tx);
    return toView(record);
  }

  async function completeSession(sessionId) {
    const database = await db();
    const tx = database.transaction([SESSIONS, CHUNKS], 'readonly');
    const record = await promisify(tx.objectStore(SESSIONS).get(sessionId));
    if (!record) throw new MockHttpError(404, 'SESSION_NOT_FOUND', '会话不存在');
    if (record.received.length !== record.totalChunks) {
      throw new MockHttpError(
        409,
        'INCOMPLETE',
        `还缺 ${record.totalChunks - record.received.length} 个分片`,
      );
    }
    const range = IDBKeyRange.bound([sessionId, 0], [sessionId, record.totalChunks - 1]);
    const chunks = await promisify(tx.objectStore(CHUNKS).getAll(range));
    chunks.sort((a, b) => a.index - b.index);
    const blob = new Blob(chunks.map((item) => item.blob), { type: record.type || '' });
    if (blob.size !== record.size) {
      throw new MockHttpError(500, 'MERGE_SIZE_MISMATCH', '合并后大小与文件不一致');
    }
    const updated = { ...record, status: 'completed', completedAt: Date.now(), updatedAt: Date.now() };
    const writeTx = database.transaction(SESSIONS, 'readwrite');
    writeTx.objectStore(SESSIONS).put(updated);
    await done(writeTx);
    return { blob, session: toView(updated) };
  }

  async function cancelSession(sessionId) {
    const database = await db();
    const tx = database.transaction([SESSIONS, CHUNKS], 'readwrite');
    const sessionStore = tx.objectStore(SESSIONS);
    const chunkStore = tx.objectStore(CHUNKS);
    const record = await promisify(sessionStore.get(sessionId));
    if (!record) {
      tx.abort();
      throw new MockHttpError(404, 'SESSION_NOT_FOUND', '会话不存在');
    }
    const range = IDBKeyRange.bound([sessionId, 0], [sessionId, Number.MAX_SAFE_INTEGER]);
    chunkStore.delete(range);
    sessionStore.delete(sessionId);
    await done(tx);
    return { freedBytes: record.receivedBytes };
  }

  async function listIncompleteSessions() {
    const database = await db();
    const tx = database.transaction(SESSIONS, 'readonly');
    const list = await promisify(tx.objectStore(SESSIONS).getAll());
    return list
      .filter((item) => item.status !== 'completed')
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(toView);
  }

  async function estimateStorage() {
    if (!navigator.storage || typeof navigator.storage.estimate !== 'function') {
      return { supported: false, usage: 0, quota: 0 };
    }
    try {
      const info = await navigator.storage.estimate();
      return { supported: true, usage: info.usage || 0, quota: info.quota || 0 };
    } catch (error) {
      return { supported: false, usage: 0, quota: 0 };
    }
  }

  async function clearAll() {
    const database = await db();
    const tx = database.transaction([SESSIONS, CHUNKS], 'readwrite');
    tx.objectStore(CHUNKS).clear();
    tx.objectStore(SESSIONS).clear();
    await done(tx);
    return { cleared: true };
  }

  return {
    configure,
    initSession,
    getSession,
    putChunk,
    completeSession,
    cancelSession,
    listIncompleteSessions,
    estimateStorage,
    clearAll,
  };
}
```

- [ ] **Step 2: 控制台验证接口**

打开工具页，在控制台执行：

```js
const { createMockServer } = await import('/tools/upload-lab/mock-server.js');
const server = createMockServer({ baseLatency: 0, jitter: 0, bandwidth: 1e9, failureRate: 0 });
const meta = { fileKey: 'demo-key', name: 'a.bin', size: 2048, type: '', lastModified: 1, source: 'virtual', seed: 7 };
const view = await server.initSession(meta, 1024);
view.totalChunks; // 2
await server.putChunk({ sessionId: view.id, index: 0, blob: new Blob([new Uint8Array(1024)]) });
await server.putChunk({ sessionId: view.id, index: 0, blob: new Blob([new Uint8Array(1024)]) }); // 幂等
(await server.getSession(view.id)).receivedBytes; // 1024
await server.completeSession(view.id); // 抛 MockHttpError 409 INCOMPLETE
await server.putChunk({ sessionId: view.id, index: 1, blob: new Blob([new Uint8Array(1024)]) });
const merged = await server.completeSession(view.id);
merged.blob.size; // 2048
(await server.listIncompleteSessions()).length; // 0
await server.clearAll();
```

Expected: 每行注释的值一致；重复分片不报错也不重复计数；未收齐时合并返回 409。

- [ ] **Step 3: 验证中止**

Step 2 末尾已经 `clearAll()`，这里新建一个会话再验证，不复用已删除的 `view`：

```js
const fresh = await server.initSession({ ...meta, fileKey: 'demo-abort' }, 1024);
const controller = new AbortController();
controller.abort();
try { await server.putChunk({ sessionId: fresh.id, index: 0, blob: new Blob([new Uint8Array(1024)]), signal: controller.signal }); }
catch (error) { console.log(error.name); } // AbortError
(await server.getSession(fresh.id)).received.length; // 0
await server.clearAll();
```

Expected: 输出 `AbortError`，且 `received` 仍为空。

## Task 3: 文件源与指纹

**Files:**
- Create: `tools/upload-lab/virtual-file.js`

**Interfaces:**
- Consumes: 无
- Produces:
  - `fromFile(file)` → `FileSource`：`{ name, size, type, lastModified, source: 'real', seed: undefined, slice(start, end): Blob, fingerprint(): Promise<string> }`
  - `fromVirtual(size, seed)` → `FileSource`：`source: 'virtual'`，`name` 形如 `demo-50MB.bin`，`lastModified` 固定为 `1700000000000`
  - `virtualBytes(seed, start, end)` → `Uint8Array`，同一 `seed` 下任意 `[start, end)` 字节恒定
  - `fingerprint` 返回 64 位十六进制；`crypto.subtle` 不可用时返回 `fallback:<name>|<size>|<lastModified>`

- [ ] **Step 1: 写完整模块**

```js
/**
 * 统一文件源：真实 File 与确定性虚拟文件。
 * 虚拟文件按固定 64KB 块生成，块内字节只由 (seed, blockIndex) 决定，
 * 因此刷新后重新生成的内容与上次完全一致，指纹也一致。
 */

const SAMPLE = 64 * 1024;
const GEN_BLOCK = 64 * 1024;
const VIRTUAL_LAST_MODIFIED = 1700000000000;

function genBlockBytes(seed, blockIndex) {
  const words = new Uint32Array(GEN_BLOCK / 4);
  let state = (seed ^ Math.imul(blockIndex + 1, 0x9e3779b9)) >>> 0;
  for (let i = 0; i < words.length; i += 1) {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    words[i] = (t ^ (t >>> 14)) >>> 0;
  }
  return new Uint8Array(words.buffer);
}

/**
 * 生成虚拟文件 [start, end) 区间的字节。
 * @param {number} seed
 * @param {number} start
 * @param {number} end
 * @returns {Uint8Array}
 */
export function virtualBytes(seed, start, end) {
  if (end <= start) return new Uint8Array(0);
  const out = new Uint8Array(end - start);
  const firstBlock = Math.floor(start / GEN_BLOCK);
  const lastBlock = Math.floor((end - 1) / GEN_BLOCK);
  for (let block = firstBlock; block <= lastBlock; block += 1) {
    const blockStart = block * GEN_BLOCK;
    const bytes = genBlockBytes(seed, block);
    const from = Math.max(start, blockStart);
    const to = Math.min(end, blockStart + GEN_BLOCK);
    out.set(bytes.subarray(from - blockStart, to - blockStart), from - start);
  }
  return out;
}

function hasSubtle() {
  return typeof crypto !== 'undefined' && !!crypto.subtle && typeof crypto.subtle.digest === 'function';
}

async function sha256Hex(input) {
  const buffer = input instanceof Blob ? await input.arrayBuffer() : input;
  const data = typeof buffer === 'string' ? new TextEncoder().encode(buffer) : buffer;
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function composeFingerprint(meta, read) {
  const base = `${meta.name}|${meta.size}|${meta.lastModified}`;
  if (!hasSubtle()) return `fallback:${base}`;
  if (meta.size <= SAMPLE * 2) {
    const whole = await read(0, meta.size);
    return sha256Hex(new Blob([base, whole]));
  }
  const headHash = await sha256Hex(await read(0, SAMPLE));
  const tailHash = await sha256Hex(await read(meta.size - SAMPLE, meta.size));
  return sha256Hex(`${base}|${headHash}|${tailHash}`);
}

/**
 * @param {File} file
 */
export function fromFile(file) {
  return {
    name: file.name,
    size: file.size,
    type: file.type || 'application/octet-stream',
    lastModified: file.lastModified,
    source: 'real',
    seed: undefined,
    slice(start, end) {
      return file.slice(start, end);
    },
    fingerprint() {
      return composeFingerprint(
        { name: file.name, size: file.size, lastModified: file.lastModified },
        (start, end) => file.slice(start, end).arrayBuffer(),
      );
    },
  };
}

/**
 * @param {number} size
 * @param {number} seed
 */
export function fromVirtual(size, seed) {
  const normalizedSeed = seed >>> 0;
  const meta = {
    name: `demo-${Math.round(size / (1024 * 1024))}MB.bin`,
    size,
    type: 'application/octet-stream',
    lastModified: VIRTUAL_LAST_MODIFIED,
    source: 'virtual',
    seed: normalizedSeed,
  };
  return {
    ...meta,
    slice(start, end) {
      return new Blob([virtualBytes(normalizedSeed, start, end)], { type: meta.type });
    },
    fingerprint() {
      return composeFingerprint(meta, (start, end) => virtualBytes(normalizedSeed, start, end));
    },
  };
}
```

- [ ] **Step 2: 控制台验证确定性**

```js
const { fromVirtual } = await import('/tools/upload-lab/virtual-file.js');
const a = fromVirtual(52428800, 123);
const b = fromVirtual(52428800, 123);
const c = fromVirtual(52428800, 124);
(await a.fingerprint()) === (await b.fingerprint()); // true
(await a.fingerprint()) === (await c.fingerprint()); // false
(await a.fingerprint()).length; // 64

const head = new Uint8Array(await (await a.slice(0, 262144)).arrayBuffer());
const piece = new Uint8Array(await (await a.slice(65536, 131072)).arrayBuffer());
head.slice(65536, 131072).every((byte, i) => byte === piece[i]); // true

const tail = await (await a.slice(52428800 - 1024, 52428800)).arrayBuffer();
new Uint8Array(tail).length; // 1024
```

Expected: 前两条为 `true` / `false`；跨块和跨分片边界取到的字节完全一致；末片长度正确。

- [ ] **Step 3: 验证真实文件路径**

随便选一个小文件（< 128KB），执行：

```js
const { fromFile } = await import('/tools/upload-lab/virtual-file.js');
const input = document.createElement('input'); input.type = 'file'; input.click();
```

选完文件后：

```js
const source = fromFile(input.files[0]);
await source.fingerprint(); // 64 位十六进制
await (await source.slice(0, 10)).arrayBuffer(); // 10 字节
```

Expected: 指纹长度 64；对同一文件重复计算得到相同值。

## Task 4: 上传引擎

**Files:**
- Create: `tools/upload-lab/uploader.js`

**Interfaces:**
- Consumes: `server` 实例（Task 2 的 `createMockServer` 返回值）、`FileSource`（Task 3）
- Produces:
  - `UPLOAD_STATE`：`idle|preparing|uploading|pausing|paused|completing|done|canceled|error`
  - `createUploader(server, options?)` → `{ selectSource, ensureFingerprint, configure, start, pause, resume, cancel, retryFailed, getState, getSnapshot, on }`
  - `on(type, handler)` 支持 `state|session|progress|chunk|log|done|error`，返回取消订阅函数
  - 事件负载：`state`/`session`/`progress` → snapshot（见下）；`chunk` → `{ index, status }`，status 为 `pending|active|done|failed|paused`；`log` → `{ level, text }`；`done` → `{ url, size, name }`；`error` → `{ message }`
  - snapshot 字段：`state, error, totalBytes, receivedBytes, totalChunks, doneChunks, failures, active, session, source`

- [ ] **Step 1: 写完整模块**

```js
/**
 * 上传引擎：切片、并发池、暂停/继续、取消、按片重试、合并。
 * 不接触 DOM，也不直接操作 IndexedDB，全部通过 server 接口完成。
 */

export const UPLOAD_STATE = Object.freeze({
  idle: 'idle',
  preparing: 'preparing',
  uploading: 'uploading',
  pausing: 'pausing',
  paused: 'paused',
  completing: 'completing',
  done: 'done',
  canceled: 'canceled',
  error: 'error',
});

const RETRY_LIMIT = 3;
const BASE_BACKOFF = 300;

export function createUploader(server, options = {}) {
  const settings = { chunkSize: 1024 * 1024, concurrency: 4, ...options };
  const listeners = new Map();

  let source = null;
  let fileKey = '';
  let session = null;
  let state = UPLOAD_STATE.idle;
  let error = null;
  let queue = [];
  let status = new Map();
  let failures = new Set();
  let active = new Map();
  let paused = false;
  let canceled = false;
  let runToken = 0;
  let objectUrl = '';

  function emit(type, payload) {
    const handlers = listeners.get(type);
    if (!handlers) return;
    handlers.forEach((handler) => handler(payload));
  }

  function log(level, text) {
    emit('log', { level, text });
  }

  function setState(next) {
    state = next;
    emit('state', snapshot());
  }

  function snapshot() {
    return {
      state,
      error: error ? { message: error.message, status: error.status, code: error.code } : null,
      totalBytes: session ? session.size : source ? source.size : 0,
      receivedBytes: session ? session.receivedBytes : 0,
      totalChunks: session ? session.totalChunks : 0,
      doneChunks: session ? session.received.length : 0,
      failures: [...failures].sort((a, b) => a - b),
      active: [...active.keys()].sort((a, b) => a - b),
      session,
      source: source
        ? { name: source.name, size: source.size, source: source.source, seed: source.seed, fileKey }
        : null,
    };
  }

  function setChunk(index, next) {
    status.set(index, next);
    emit('chunk', { index, status: next });
  }

  function resetChunkStatus() {
    status = new Map();
    failures.clear();
    if (!session) return;
    for (let index = 0; index < session.totalChunks; index += 1) {
      status.set(index, 'pending');
    }
    session.received.forEach((index) => status.set(index, 'done'));
  }

  function buildQueue() {
    if (!session) {
      queue = [];
      return;
    }
    const received = new Set(session.received);
    queue = [];
    for (let index = 0; index < session.totalChunks; index += 1) {
      if (!received.has(index)) queue.push(index);
    }
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function backoff(attempt) {
    return BASE_BACKOFF * 2 ** attempt + Math.random() * 100;
  }

  function abortAll() {
    active.forEach((controller) => controller.abort());
  }

  function revokeUrl() {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = '';
    }
  }

  function selectSource(next) {
    if (state === UPLOAD_STATE.uploading || state === UPLOAD_STATE.preparing) {
      throw new Error('上传进行中，不能更换文件');
    }
    revokeUrl();
    source = next;
    fileKey = '';
    session = null;
    error = null;
    paused = false;
    canceled = false;
    queue = [];
    status = new Map();
    failures.clear();
    setState(UPLOAD_STATE.idle);
  }

  async function ensureFingerprint() {
    if (!source) throw new Error('请先选择文件');
    if (!fileKey) {
      log('info', 'HASH 计算文件指纹…');
      fileKey = await source.fingerprint();
      log('success', `HASH fileKey=${fileKey.slice(0, 8)}`);
    }
    return fileKey;
  }

  function configure(partial) {
    Object.assign(settings, partial || {});
  }

  async function workerLoop(token) {
    while (token === runToken && !paused && !canceled) {
      const index = queue.shift();
      if (index === undefined) return;
      await uploadOne(index);
    }
  }

  async function run() {
    const token = ++runToken;
    const workers = [];
    for (let i = 0; i < Math.max(1, settings.concurrency); i += 1) {
      workers.push(workerLoop(token));
    }
    await Promise.all(workers);
  }

  async function uploadOne(index) {
    setChunk(index, 'active');
    for (let attempt = 0; attempt <= RETRY_LIMIT; attempt += 1) {
      if (paused || canceled || !session) {
        setChunk(index, paused || canceled ? 'paused' : 'pending');
        return;
      }
      const controller = new AbortController();
      active.set(index, controller);
      const start = index * settings.chunkSize;
      const blob = source.slice(start, Math.min(start + settings.chunkSize, source.size));
      try {
        session = await server.putChunk({
          sessionId: session.id,
          index,
          blob,
          signal: controller.signal,
        });
        active.delete(index);
        failures.delete(index);
        setChunk(index, 'done');
        log('success', `PUT  /upload/chunk/${index} 200 ${blob.size} B`);
        emit('progress', snapshot());
        return;
      } catch (err) {
        active.delete(index);
        if (err && err.name === 'AbortError') {
          setChunk(index, paused || canceled ? 'paused' : 'pending');
          if (paused && active.size === 0 && !canceled) setState(UPLOAD_STATE.paused);
          return;
        }
        if (err && err.name === 'QuotaExceededError') {
          error = err;
          log('error', `PUT  /upload/chunk/${index} 存储配额不足，停止上传`);
          setState(UPLOAD_STATE.error);
          emit('error', { message: '存储配额不足：请点「清理所有数据」后重试' });
          return;
        }
        if (err && err.status === 404) {
          active.delete(index);
          error = err;
          log('error', `PUT  /upload/chunk/${index} 404 会话已失效，停止上传`);
          setState(UPLOAD_STATE.error);
          emit('error', { message: err.message });
          return;
        }
        if (attempt === RETRY_LIMIT) {
          failures.add(index);
          setChunk(index, 'failed');
          log('error', `PUT  /upload/chunk/${index} ${err.status || 'ERR'} 重试耗尽`);
          emit('progress', snapshot());
          return;
        }
        log('warn', `PUT  /upload/chunk/${index} ${err.status || 'ERR'} 第 ${attempt + 1} 次失败，退避重试`);
        await sleep(backoff(attempt));
      }
    }
  }

  async function complete() {
    setState(UPLOAD_STATE.completing);
    log('info', 'POST /upload/complete 合并分片');
    try {
      const result = await server.completeSession(session.id);
      session = result.session;
      revokeUrl();
      objectUrl = URL.createObjectURL(result.blob);
      setState(UPLOAD_STATE.done);
      log('success', `COMPLETE 校验通过 ${result.blob.size} B`);
      emit('done', { url: objectUrl, size: result.blob.size, name: session.name });
    } catch (err) {
      error = err;
      setState(UPLOAD_STATE.error);
      log('error', `COMPLETE ${err.status || ''} ${err.message}`);
      emit('error', { message: err.message });
    }
  }

  async function start() {
    if (!source) throw new Error('请先选择文件');
    if (state === UPLOAD_STATE.uploading || state === UPLOAD_STATE.preparing) return;
    paused = false;
    canceled = false;
    error = null;
    setState(UPLOAD_STATE.preparing);
    try {
      await ensureFingerprint();
      log('info', `POST /upload/init chunkSize=${settings.chunkSize}`);
      session = await server.initSession(
        {
          fileKey,
          name: source.name,
          size: source.size,
          type: source.type,
          lastModified: source.lastModified,
          source: source.source,
          seed: source.seed,
        },
        settings.chunkSize,
      );
    } catch (err) {
      error = err;
      setState(UPLOAD_STATE.error);
      emit('error', { message: err.message });
      return;
    }
    resetChunkStatus();
    emit('session', snapshot());
    if (session.received.length > 0) {
      log('warn', `RESUME 复用会话，已收 ${session.received.length}/${session.totalChunks}`);
    }
    log('info', `会话 ${session.id.slice(0, 8)}，共 ${session.totalChunks} 片`);
    buildQueue();
    setState(UPLOAD_STATE.uploading);
    await run();
    if (state !== UPLOAD_STATE.uploading) return;
    if (failures.size > 0) {
      error = new Error(`有 ${failures.size} 个分片重试耗尽`);
      setState(UPLOAD_STATE.error);
      return;
    }
    await complete();
  }

  function pause() {
    if (state !== UPLOAD_STATE.uploading) return;
    paused = true;
    runToken += 1;
    setState(UPLOAD_STATE.pausing);
    log('warn', `PAUSE 中止 ${active.size} 个在途分片`);
    abortAll();
    if (active.size === 0) setState(UPLOAD_STATE.paused);
  }

  async function resume() {
    if (state !== UPLOAD_STATE.paused || !session) return;
    paused = false;
    setState(UPLOAD_STATE.uploading);
    log('info', 'GET  /upload/status 对账');
    try {
      session = await server.getSession(session.id);
    } catch (err) {
      error = err;
      setState(UPLOAD_STATE.error);
      emit('error', { message: err.message });
      return;
    }
    resetChunkStatus();
    emit('session', snapshot());
    buildQueue();
    log('info', `待补 ${queue.length} 片`);
    await run();
    if (state !== UPLOAD_STATE.uploading) return;
    if (failures.size > 0) {
      error = new Error(`有 ${failures.size} 个分片重试耗尽`);
      setState(UPLOAD_STATE.error);
      return;
    }
    await complete();
  }

  async function cancel() {
    if (!session) {
      canceled = true;
      paused = true;
      runToken += 1;
      setState(UPLOAD_STATE.canceled);
      return;
    }
    paused = true;
    canceled = true;
    runToken += 1;
    setState(UPLOAD_STATE.pausing);
    abortAll();
    log('warn', 'DELETE /upload/session 删除会话与分片');
    try {
      await server.cancelSession(session.id);
      log('success', '已取消，服务端数据已清理');
    } catch (err) {
      log('error', `DELETE /upload/session ${err.status || 'ERR'} ${err.message}`);
    }
    session = null;
    queue = [];
    status = new Map();
    failures.clear();
    revokeUrl();
    setState(UPLOAD_STATE.canceled);
  }

  async function retryFailed() {
    if (!session || paused || state === UPLOAD_STATE.uploading) return;
    const list = [...failures];
    if (!list.length) return;
    failures.clear();
    list.forEach((index) => {
      status.set(index, 'pending');
      queue.push(index);
      emit('chunk', { index, status: 'pending' });
    });
    error = null;
    log('info', `RETRY 重新排队 ${list.length} 片`);
    setState(UPLOAD_STATE.uploading);
    await run();
    if (state !== UPLOAD_STATE.uploading) return;
    if (failures.size > 0) {
      error = new Error(`有 ${failures.size} 个分片重试耗尽`);
      setState(UPLOAD_STATE.error);
      return;
    }
    await complete();
  }

  function on(type, handler) {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(handler);
    return () => listeners.get(type).delete(handler);
  }

  return {
    selectSource,
    ensureFingerprint,
    configure,
    start,
    pause,
    resume,
    cancel,
    retryFailed,
    getState: () => state,
    getSnapshot: snapshot,
    on,
  };
}
```

- [ ] **Step 2: 用临时脚本验证引擎（不依赖 UI）**

页面里执行：

```js
const [{ createMockServer }, { fromVirtual }, { createUploader }] = await Promise.all([
  import('/tools/upload-lab/mock-server.js'),
  import('/tools/upload-lab/virtual-file.js'),
  import('/tools/upload-lab/uploader.js'),
]);
const server = createMockServer({ baseLatency: 0, jitter: 0, bandwidth: 1e9, failureRate: 0 });
const engine = createUploader(server, { chunkSize: 1024 * 1024, concurrency: 4 });
const done = new Promise((resolve) => engine.on('done', resolve));
await engine.selectSource(fromVirtual(4 * 1024 * 1024, 9));
await engine.start();
const result = await done;
result.size; // 4194304
engine.getState(); // 'done'
(await (await fetch(result.url)).arrayBuffer()).byteLength; // 4194304
```

Expected: 4MB 文件按 4 片并发上传，最终状态 `done`，下载地址可读且长度正确。

- [ ] **Step 3: 验证暂停、取消、刷新续传**

```js
// 暂停
const slow = createMockServer({ baseLatency: 300, jitter: 100, bandwidth: 1024 * 1024, failureRate: 0 });
const e2 = createUploader(slow, { chunkSize: 1024 * 1024, concurrency: 2 });
await e2.selectSource(fromVirtual(8 * 1024 * 1024, 11));
const running = e2.start();
await new Promise((r) => setTimeout(r, 500));
e2.pause();
await running;
e2.getState(); // 'paused'
const snapshot = e2.getSnapshot();
snapshot.doneChunks > 0 && snapshot.doneChunks < 8; // true

// 继续
await e2.resume();
e2.getState(); // 'done'

// 取消
const e3 = createUploader(slow, { chunkSize: 1024 * 1024, concurrency: 2 });
await e3.selectSource(fromVirtual(8 * 1024 * 1024, 12));
const running3 = e3.start();
await new Promise((r) => setTimeout(r, 300));
await e3.cancel();
await running3.catch(() => {});
e3.getState(); // 'canceled'
(await slow.listIncompleteSessions()).length; // 0
```

Expected: 暂停后 `paused` 且已完成分片数介于 0 与 8 之间；继续后能补齐并 `done`；取消后无未完成会话。

> 刷新页面前的完整验证放在 Task 5、Task 6，因为需要 UI 触发。

## Task 5: 页面接线（选择、参数、控制、进度、日志、矩阵）

**Files:**
- Create: `tools/upload-lab/app.js`

**Interfaces:**
- Consumes: `createMockServer`（Task 2）、`fromFile` / `fromVirtual`（Task 3）、`createUploader` / `UPLOAD_STATE`（Task 4）、Task 1 的全部 DOM id
- Produces: `app.js` 内部函数 `useSource(source, opts)`、`startUpload()`、`applyConfig()`、`log(level, text)`、`renderState(snapshot)`、`renderProgress(snapshot)`、`renderFileMeta(source)`、`resetMatrix(totalChunks)`、`setChunkStatus(index, status)`、`fmtBytes(bytes)`，供 Task 6 复用

- [ ] **Step 1: 写 `app.js`**

```js
import { createMockServer } from './mock-server.js';
import { fromFile, fromVirtual } from './virtual-file.js';
import { createUploader, UPLOAD_STATE } from './uploader.js';

const $ = (id) => document.getElementById(id);
const MB = 1024 * 1024;
const MAX_LOGS = 200;

const PRESETS = {
  normal: { bandwidth: 10 * MB, failureRate: 0 },
  weak: { bandwidth: 1 * MB, failureRate: 0.05 },
  chaos: { bandwidth: 5 * MB, failureRate: 0.2 },
};

const STATE_LABEL = {
  idle: '空闲',
  preparing: '准备中',
  uploading: '上传中',
  pausing: '暂停中',
  paused: '已暂停',
  completing: '合并中',
  done: '已完成',
  canceled: '已取消',
  error: '出错',
};

const CHUNK_LABEL = {
  pending: '待上传',
  active: '上传中',
  done: '已完成',
  failed: '失败',
  paused: '已暂停',
};

const el = {
  backLink: $('backLink'),
  themeToggle: $('themeToggle'),
  stateBadge: $('stateBadge'),
  virtualSize: $('virtualSize'),
  btnUseVirtual: $('btnUseVirtual'),
  btnPickReal: $('btnPickReal'),
  realFileInput: $('realFileInput'),
  metaName: $('metaName'),
  metaSize: $('metaSize'),
  metaSource: $('metaSource'),
  metaKey: $('metaKey'),
  preset: $('preset'),
  chunkSize: $('chunkSize'),
  concurrency: $('concurrency'),
  bandwidth: $('bandwidth'),
  failureRate: $('failureRate'),
  progressBar: $('progressBar'),
  progressText: $('progressText'),
  speedText: $('speedText'),
  etaText: $('etaText'),
  chunkCount: $('chunkCount'),
  btnStart: $('btnStart'),
  btnPause: $('btnPause'),
  btnCancel: $('btnCancel'),
  btnRetry: $('btnRetry'),
  btnDownload: $('btnDownload'),
  btnClear: $('btnClear'),
  chunkMatrix: $('chunkMatrix'),
  matrixHint: $('matrixHint'),
  logAuto: $('logAuto'),
  logList: $('logList'),
};

const server = createMockServer();
const uploader = createUploader(server);

let currentSource = null;
let matrixCells = [];
let speedSample = { time: 0, bytes: 0, speed: 0 };

function fmtBytes(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1;
  return `${value.toFixed(digits)} ${units[unit]}`;
}

function log(level, text) {
  const item = document.createElement('li');
  item.dataset.level = level;
  const time = document.createElement('span');
  time.className = 'log-time';
  time.textContent = new Date().toLocaleTimeString('zh-CN', { hour12: false });
  const body = document.createElement('span');
  body.className = 'log-text';
  body.textContent = text;
  item.append(time, body);
  el.logList.append(item);
  while (el.logList.children.length > MAX_LOGS) el.logList.firstElementChild.remove();
  if (el.logAuto.checked) el.logList.scrollTop = el.logList.scrollHeight;
}

function applyConfig() {
  const bandwidth = Number(el.bandwidth.value);
  server.configure({
    bandwidth: bandwidth > 0 ? bandwidth : Infinity,
    failureRate: Number(el.failureRate.value),
  });
  uploader.configure({
    chunkSize: Number(el.chunkSize.value),
    concurrency: Number(el.concurrency.value),
  });
}

function sampleSpeed(receivedBytes) {
  const now = performance.now();
  if (!speedSample.time) {
    speedSample = { time: now, bytes: receivedBytes, speed: 0 };
    return 0;
  }
  const seconds = (now - speedSample.time) / 1000;
  if (seconds < 0.4) return speedSample.speed;
  const delta = Math.max(0, receivedBytes - speedSample.bytes);
  speedSample = { time: now, bytes: receivedBytes, speed: delta / seconds };
  return speedSample.speed;
}

function renderProgress(snapshot) {
  const percent = snapshot.totalBytes ? (snapshot.receivedBytes / snapshot.totalBytes) * 100 : 0;
  el.progressBar.style.width = `${Math.min(100, percent).toFixed(2)}%`;
  el.progressText.textContent = `${percent.toFixed(1)}%`;
  const speed = snapshot.state === UPLOAD_STATE.uploading ? sampleSpeed(snapshot.receivedBytes) : 0;
  el.speedText.textContent = speed > 0 ? `${(speed / MB).toFixed(2)} MB/s` : '0 MB/s';
  const remaining = Math.max(0, snapshot.totalBytes - snapshot.receivedBytes);
  if (remaining === 0 && snapshot.totalBytes > 0) {
    el.etaText.textContent = '已完成';
  } else if (speed > 0) {
    el.etaText.textContent = `剩余约 ${Math.ceil(remaining / speed)}s`;
  } else {
    el.etaText.textContent = '—';
  }
  el.chunkCount.textContent = `${snapshot.doneChunks} / ${snapshot.totalChunks} 片`;
}

function renderState(snapshot) {
  el.stateBadge.dataset.state = snapshot.state;
  el.stateBadge.textContent = STATE_LABEL[snapshot.state] || snapshot.state;
  const busy = ['preparing', 'uploading', 'pausing', 'completing'].includes(snapshot.state);
  const canStart = !!currentSource && ['idle', 'canceled', 'done', 'error', 'paused'].includes(snapshot.state);
  el.btnStart.disabled = !canStart;
  el.btnStart.textContent = snapshot.state === 'paused' ? '继续上传' : '开始上传';
  el.btnPause.disabled = snapshot.state !== 'uploading';
  el.btnCancel.disabled = !(busy || snapshot.state === 'paused');
  el.btnRetry.disabled = busy || snapshot.state === 'paused' || snapshot.failures.length === 0;
  el.btnClear.disabled = busy;
  if (snapshot.state === 'preparing') {
    el.btnDownload.hidden = true;
    el.btnDownload.removeAttribute('href');
  }
  renderProgress(snapshot);
}

function renderFileMeta(source) {
  el.metaName.textContent = source.name;
  el.metaSize.textContent = fmtBytes(source.size);
  el.metaSource.textContent = source.source === 'virtual' ? `虚拟文件 seed=${source.seed}` : '真实文件';
  el.metaKey.textContent = '计算中…';
}

function resetMatrix(totalChunks) {
  matrixCells = [];
  el.chunkMatrix.replaceChildren();
  if (!totalChunks) {
    el.matrixHint.hidden = false;
    return;
  }
  const fragment = document.createDocumentFragment();
  for (let index = 0; index < totalChunks; index += 1) {
    const cell = document.createElement('div');
    cell.className = 'chunk';
    cell.dataset.status = 'pending';
    cell.setAttribute('role', 'listitem');
    cell.setAttribute('aria-label', `分片 ${index}，待上传`);
    cell.title = `分片 ${index}，待上传`;
    cell.addEventListener('click', () => {
      if (cell.dataset.status === 'failed') {
        uploader.retryFailed();
        return;
      }
      log('info', `分片 ${index}：${CHUNK_LABEL[cell.dataset.status] || cell.dataset.status}`);
    });
    fragment.append(cell);
    matrixCells.push(cell);
  }
  el.chunkMatrix.append(fragment);
  el.matrixHint.hidden = true;
}

function setChunkStatus(index, next) {
  const cell = matrixCells[index];
  if (!cell) return;
  cell.dataset.status = next;
  cell.title = `分片 ${index}，${CHUNK_LABEL[next] || next}`;
  cell.setAttribute('aria-label', cell.title);
}

async function useSource(source) {
  try {
    await uploader.selectSource(source);
  } catch (error) {
    log('error', error.message);
    return;
  }
  currentSource = source;
  speedSample = { time: 0, bytes: 0, speed: 0 };
  renderFileMeta(source);
  resetMatrix(0);
  el.btnDownload.hidden = true;
  el.btnDownload.removeAttribute('href');
  el.progressBar.style.width = '0%';
  el.progressText.textContent = '0%';
  renderState(uploader.getSnapshot());
  const key = await uploader.ensureFingerprint();
  el.metaKey.textContent = key.slice(0, 16);
  log('info', `已选择 ${source.name}（${fmtBytes(source.size)}）`);
}

async function startUpload() {
  if (!currentSource) return;
  applyConfig();
  speedSample = { time: 0, bytes: 0, speed: 0 };
  try {
    await uploader.start();
  } catch (error) {
    log('error', `启动失败：${error.message}`);
    renderState(uploader.getSnapshot());
  }
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem('toolbox.theme', theme);
  } catch (error) {
    /* 隐私模式下写入失败可以忽略 */
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'light' ? '#f3f5f8' : '#0f1115');
  el.themeToggle.textContent = theme === 'light' ? '🌙' : '☀️';
}

el.themeToggle.addEventListener('click', () => {
  applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
});
applyTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

el.btnUseVirtual.addEventListener('click', async () => {
  const size = Number(el.virtualSize.value);
  const seed = (Math.random() * 0x100000000) >>> 0;
  await useSource(fromVirtual(size, seed));
});

el.btnPickReal.addEventListener('click', () => el.realFileInput.click());

el.realFileInput.addEventListener('change', async () => {
  const file = el.realFileInput.files && el.realFileInput.files[0];
  el.realFileInput.value = '';
  if (!file) return;
  await useSource(fromFile(file));
});

el.preset.addEventListener('change', () => {
  const preset = PRESETS[el.preset.value] || PRESETS.normal;
  el.bandwidth.value = String(preset.bandwidth);
  el.failureRate.value = String(preset.failureRate);
  applyConfig();
});

el.btnStart.addEventListener('click', async () => {
  if (!currentSource) return;
  if (uploader.getState() === UPLOAD_STATE.paused) {
    try {
      await uploader.resume();
    } catch (error) {
      log('error', `继续失败：${error.message}`);
      renderState(uploader.getSnapshot());
    }
    return;
  }
  await startUpload();
});

el.btnPause.addEventListener('click', () => uploader.pause());
el.btnCancel.addEventListener('click', async () => {
  if (!window.confirm('将删除服务端已上传的分片，确定取消？')) return;
  await uploader.cancel();
});
el.btnRetry.addEventListener('click', () => uploader.retryFailed());

uploader.on('state', renderState);
uploader.on('progress', renderState);
uploader.on('log', ({ level, text }) => log(level, text));
uploader.on('chunk', ({ index, status }) => setChunkStatus(index, status));
uploader.on('session', (snapshot) => {
  resetMatrix(snapshot.totalChunks);
  if (snapshot.session) {
    snapshot.session.received.forEach((index) => setChunkStatus(index, 'done'));
    log('info', `服务端会话 ${snapshot.session.id.slice(0, 8)}，chunkSize=${snapshot.session.chunkSize}`);
  }
});
uploader.on('done', ({ url, size, name }) => {
  el.btnDownload.href = url;
  el.btnDownload.download = name;
  el.btnDownload.hidden = false;
  log('success', `可下载 ${name}（${fmtBytes(size)}）`);
});
uploader.on('error', ({ message }) => log('error', message));

window.addEventListener('beforeunload', (event) => {
  const state = uploader.getState();
  if (state === 'uploading' || state === 'preparing' || state === 'completing') {
    event.preventDefault();
    event.returnValue = '';
  }
});

applyConfig();
renderState(uploader.getSnapshot());
log('info', '就绪：先选择虚拟文件或真实文件');
```

- [ ] **Step 2: 验证基础流程**

打开 `http://localhost:8765/tools/upload-lab/index.html`，选 20MB 虚拟文件 → 开始上传。
Expected: 状态徽标依次 `准备中 → 上传中 → 合并中 → 已完成`；分片矩阵从灰色变绿；进度到 100%；出现「下载合并结果」，点击后得到 20MB 文件。

- [ ] **Step 3: 验证暂停、继续、取消**

开始上传后立刻点暂停：分片矩阵停在部分绿色，状态 `已暂停`，按钮文字变「继续上传」。
点继续：补齐剩余分片并完成。
重新选文件后开始，点取消：状态 `已取消`，矩阵清空，日志出现 `DELETE /upload/session`。

- [ ] **Step 4: 验证失败重试与预设**

把预设切到「故障演练」，选 20MB 文件开始。Expected: 日志出现 `第 n 次失败，退避重试`；若有分片耗尽重试，矩阵出现红色，`重试失败分片` 可点击，点击后补齐并完成。

- [ ] **Step 5: 验证主题与窄屏**

点右上角主题按钮。Expected: 明暗切换，刷新后保持；`localStorage['toolbox.theme']` 与壳一致。

## Task 6: 服务端面板、存储用量、恢复横幅、清理与嵌入模式

**Files:**
- Modify: `tools/upload-lab/app.js`

**Interfaces:**
- Consumes: Task 5 的 `useSource` / `startUpload` / `fmtBytes` / `log` / `resetMatrix` / `renderState`、`server` / `uploader` 实例
- Produces: `renderServer(snapshot)`、`refreshStorage()`、`checkRecovery()`、`hideRecovery()`、`resumeRecovery()`，以及 `pendingRealRecovery` 状态

- [ ] **Step 1: 在 `app.js` 末尾追加以下代码**

```js
let recoverySession = null;
let pendingRealRecovery = null;

function renderServer(snapshot) {
  const session = snapshot.session;
  $('srvId').textContent = session ? session.id.slice(0, 8) : '—';
  $('srvChunk').textContent = session ? `${session.chunkSize} B` : '—';
  $('srvProgress').textContent = session
    ? `${session.received.length} / ${session.totalChunks}（${fmtBytes(session.receivedBytes)}）`
    : '—';
  $('srvStatus').textContent = session ? session.status : '无会话';
}

async function refreshStorage() {
  const info = await server.estimateStorage();
  const cell = $('srvUsage');
  if (!info.supported) {
    cell.textContent = '不可用';
    return;
  }
  cell.textContent = `${fmtBytes(info.usage)} / ${fmtBytes(info.quota)}`;
}

function hideRecovery() {
  recoverySession = null;
  $('recoveryBanner').hidden = true;
}

async function checkRecovery() {
  let sessions = [];
  try {
    sessions = await server.listIncompleteSessions();
  } catch (error) {
    log('error', `IndexedDB 不可用：${error.message}`);
    return;
  }
  const latest = sessions[0];
  if (!latest) return;
  recoverySession = latest;
  $('recoveryBanner').hidden = false;
  $('recoveryText').textContent =
    `发现未完成上传：${latest.name}，已收 ${latest.received.length}/${latest.totalChunks} 片` +
    `（${fmtBytes(latest.receivedBytes)}），共 ${sessions.length} 个未完成会话`;
}

async function resumeRecovery() {
  if (!recoverySession) return;
  if (recoverySession.source === 'virtual') {
    await useSource(fromVirtual(recoverySession.size, recoverySession.seed));
    await startUpload();
    return;
  }
  pendingRealRecovery = recoverySession;
  el.realFileInput.click();
}

$('btnRecoveryResume').addEventListener('click', resumeRecovery);

$('btnRecoveryDiscard').addEventListener('click', async () => {
  if (!recoverySession) return;
  try {
    await server.cancelSession(recoverySession.id);
    log('warn', '已删除未完成会话');
  } catch (error) {
    log('warn', `会话已不存在：${error.message}`);
  }
  hideRecovery();
  renderServer(uploader.getSnapshot());
  refreshStorage();
});

el.btnClear.addEventListener('click', async () => {
  if (!window.confirm('将删除本工具在 IndexedDB 中的全部上传数据，继续？')) return;
  if (['uploading', 'preparing', 'pausing', 'completing'].includes(uploader.getState())) return;
  if (uploader.getSnapshot().session) await uploader.cancel();
  await server.clearAll();
  el.logList.replaceChildren();
  log('success', '已清理全部上传数据');
  hideRecovery();
  if (currentSource) await uploader.selectSource(currentSource);
  resetMatrix(0);
  renderState(uploader.getSnapshot());
  renderServer(uploader.getSnapshot());
  refreshStorage();
});
```

- [ ] **Step 2: 让服务端面板跟随状态**

把 Task 5 里的 `state` / `progress` / `session` 三个订阅替换为下面版本（`chunk` / `log` / `done` / `error` 保持不变）：

```js
uploader.on('state', (snapshot) => {
  renderState(snapshot);
  renderServer(snapshot);
});
uploader.on('progress', (snapshot) => {
  renderState(snapshot);
  renderServer(snapshot);
});
uploader.on('session', (snapshot) => {
  resetMatrix(snapshot.totalChunks);
  if (snapshot.session) {
    snapshot.session.received.forEach((index) => setChunkStatus(index, 'done'));
  }
  renderServer(snapshot);
  refreshStorage();
  if (snapshot.session) {
    log('info', `服务端会话 ${snapshot.session.id.slice(0, 8)}，chunkSize=${snapshot.session.chunkSize}`);
  }
});
```

- [ ] **Step 3: 替换真实文件选择逻辑，支持指纹校验恢复**

用下面版本替换 Task 5 的 `el.realFileInput.addEventListener('change', ...)` 整段：

```js
el.realFileInput.addEventListener('change', async () => {
  const file = el.realFileInput.files && el.realFileInput.files[0];
  el.realFileInput.value = '';
  if (!file) return;
  const source = fromFile(file);
  if (pendingRealRecovery) {
    const expected = pendingRealRecovery;
    pendingRealRecovery = null;
    const key = await source.fingerprint();
    el.metaKey.textContent = key.slice(0, 16);
    if (key !== expected.fileKey) {
      log('error', '文件指纹不一致，不是同一个文件，已放弃恢复');
      return;
    }
    await useSource(source);
    await startUpload();
    return;
  }
  await useSource(source);
});
```

- [ ] **Step 4: 选择文件时收起恢复横幅，启动时刷新用量**

在 `useSource` 内 `currentSource = source;` 下一行插入 `hideRecovery();`。
在 `uploader.on('done', ...)` 回调末尾追加 `refreshStorage();`。
把文件末尾的初始化段落：

```js
applyConfig();
renderState(uploader.getSnapshot());
log('info', '就绪：先选择虚拟文件或真实文件');
```

替换为：

```js
applyConfig();
renderState(uploader.getSnapshot());
renderServer(uploader.getSnapshot());
log('info', '就绪：先选择虚拟文件或真实文件');

if (new URLSearchParams(location.search).get('embed') === '1') el.backLink.hidden = true;

checkRecovery();
refreshStorage();
```

- [ ] **Step 5: 验证刷新续传（虚拟文件）**

选 100MB 虚拟文件、分片 1MB、并发 4，上传约 3 秒后刷新页面。

Expected: 顶部出现黄色横幅「发现未完成上传：demo-100MB.bin，已收 x/100 片」；点「恢复上传」后日志显示 `RESUME 复用会话` 与 `待补 n 片`，只补缺失分片，最终完成且总字节数正确；分片矩阵中此前已完成的分片一开始就是绿色。

- [ ] **Step 6: 验证刷新续传（真实文件）**

选一个 10MB 以上的真实文件，上传一半后刷新，点「恢复上传」，在文件选择框里先选一个别的文件。

Expected: 日志出现「文件指纹不一致，不是同一个文件，已放弃恢复」，不会续传。
再次点「恢复上传」并选择原文件：日志显示复用会话、补传缺失分片并完成。

- [ ] **Step 7: 验证清理与嵌入模式**

点「清理所有数据」并确认。Expected: 弹窗确认后矩阵与日志清空、恢复横幅消失、服务端面板回到「无会话」、`srvUsage` 数值下降。
访问 `index.html?embed=1`。Expected: 左上「← 工具集」隐藏，其余布局不变。

## Task 7: 接入 registry、SW 与 README

**Files:**
- Modify: `registry.json`
- Modify: `sw.js:12`
- Modify: `README.md`

**Interfaces:**
- Consumes: 已完成的 `tools/upload-lab/` 六个文件
- Produces: 壳可以列出、安装、离线缓存该工具；版本号与文档一致

- [ ] **Step 1: 在 `registry.json` 的 `face-note` 条目之后插入**

```json
    {
      "id": "upload-lab",
      "name": "大文件上传实验室",
      "desc": "纯前端模拟大文件分片上传：切片、并发、暂停继续、刷新续传、失败重试与合并下载。",
      "icon": "UP",
      "entry": "./tools/upload-lab/index.html",
      "version": "1.0.0",
      "size": "约 65 KB",
      "tags": ["上传", "断点续传", "IndexedDB", "并发"],
      "recommended": true,
      "assets": [
        "./tools/upload-lab/index.html",
        "./tools/upload-lab/styles.css",
        "./tools/upload-lab/mock-server.js",
        "./tools/upload-lab/uploader.js",
        "./tools/upload-lab/virtual-file.js",
        "./tools/upload-lab/app.js"
      ]
    }
```

Expected: `JSON.parse` 通过；`tools` 数组长度变为 3。

- [ ] **Step 2: 提升 SW 版本**

把 [sw.js](file:///f:/study/trae/md-toolbox/sw.js#L12-L12) 的 `const VERSION = 'v1.3.6';` 改为 `const VERSION = 'v1.4.0';`。
Expected: 重新访问壳后控制台提示新版本，激活后旧壳缓存被清理；`PRECACHE` 与 `toolCacheName` 无需改动。

- [ ] **Step 3: 更新 README 三处**

1）架构树：

```text
└── tools/
    ├── markdown-onenote/   # 46 KB
    ├── face-note/          # 约 2.3 MB（Vue 3 + Vite 构建产物）
    └── upload-lab/         # 约 65 KB（大文件上传实验室）
```

2）当前工具表新增一行：

```markdown
| 大文件上传实验室 | 约 65 KB | 分片上传演示：切片、并发、暂停继续、刷新续传、失败重试、合并下载 |
```

3）体积说明末尾追加一句：

```markdown
大文件上传实验室约 65 KB，同样是点开时才下载。
```

- [ ] **Step 4: 壳接入验证**

`python -m http.server 8765`，打开 `http://localhost:8765`。
Expected: 首页出现「大文件上传实验室」卡片（图标 UP）；点开后 iframe 内页面正常、主题跟随壳；点「安装」后 Application → Cache Storage 出现 `toolbox-tool-upload-lab-v1.4.0`，包含六个文件；断网刷新仍能打开。

- [ ] **Step 5: 按验收标准逐条走查**

| # | 操作 | 预期 |
|---|---|---|
| 1 | 50MB 虚拟文件、1MB、并发 4、0% 失败 | 完成，下载文件 52428800 B |
| 2 | 约 40% 时暂停 | 在途中止，已完成分片保留；继续后日志只出现缺失分片并完成 |
| 3 | 上传中刷新 | 出现恢复横幅；恢复虚拟文件后从已收分片继续 |
| 4 | 真实文件刷新后选同名不同内容文件 | 指纹拦截，不续传；选原文件可续传 |
| 5 | 失败率 20% | 失败分片可见、自动重试；「重试失败分片」可恢复；`sessions.received` 无重复 |
| 6 | 取消上传 | 会话与分片删除，`srvUsage` 下降，UI 复位 |
| 7 | 配额不足 | 日志与状态显示配额提示，可点「清理所有数据」恢复 |
| 8 | 离线、明暗主题、窄屏、`prefers-reduced-motion` | 均可正常使用，无溢出 |
| 9 | 暂停/继续连续 3 次 | 最终片数等于 totalChunks，下载大小正确 |
| 10 | 观察日志 | 请求顺序、200/404/500 状态码、重试次数与实际操作一致 |

- [ ] **Step 6: 确认没有真实网络请求**

DevTools → Network，清空后完整跑一次上传。
Expected: 除页面静态资源外，无 XHR/Fetch 请求；Application → IndexedDB 有 `toolbox-upload-lab`，两个 store 的数据随上传增长。

- [ ] **Step 7: 交付检查**

Run: `git status --short`
Expected: 修改 `registry.json`、`sw.js`、`README.md`，新增 `tools/upload-lab/` 六个文件与 `docs/tools/upload-lab/` 两个文档。按用户要求提交前先确认，不擅自 commit。

