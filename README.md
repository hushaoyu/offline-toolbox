# 小工具集 · Toolbox

纯前端、按需加载、离线可用的工具集合。所有工具都是静态页面，不依赖后端，不发起网络请求，内容只留在浏览器里。

## 架构

```
.
├── index.html              # 壳：工具清单、安装状态、文档中心、iframe 容器
├── registry.json           # 工具注册表（工具 + 文档清单）
├── manifest.webmanifest    # PWA 清单
├── sw.js                   # Service Worker
├── icons/
├── docs/                   # 工具文档（Markdown）
│   └── tools/face-note/knowledge/  # 面试知识正文，按分类目录存放
└── tools/
    ├── markdown-onenote/   # 约 58 KB
    ├── upload-lab/         # 约 65 KB（大文件上传实验室）
    └── study-desk/         # 约 112 KB（学习工作台，单文件）
```

- **壳**只预缓存自身（约 20 KB），不包含任何工具
- **工具**放在 `tools/<id>/`，点击时才加载，安装后写入 `toolbox-tool-<id>` 缓存
- **卸载**会删除对应的工具缓存，不影响其它工具
- 工具通过 `iframe` 挂载，样式和脚本完全隔离，因此可以混用不同技术栈

## 当前工具

| 工具 | 体积 | 说明 |
| --- | --- | --- |
| Markdown → OneNote | 约 58 KB | 粘贴或拖入 Markdown，一键复制富文本；也支持 `?src=` 直接打开仓库内文档 |
| 面试知识库 | — | 已整合到文档中心，按分类浏览 Markdown 正文；不再作为独立工具提供 |
| 大文件上传实验室 | 约 65 KB | 分片上传演示：切片、并发、暂停继续、刷新续传、失败重试、合并下载 |
| 学习工作台 | 约 112 KB | 定目标、拆阶段、每日打卡、任务计时与周复盘；数据只存本机，支持 JSON 备份 |

## 工具文档

文档清单登记在 [registry.json](./registry.json) 的 `documents` 字段。**只有登记过的文档才会出现在文档中心**——不扫描 `docs/` 目录，放了文件但没登记不会显示。

文档中心是独立视图（路由 `#/docs`）：桌面端点侧栏「文档」进入，移动端点顶栏「文档」按钮进入；正文按所属工具分组、以紧凑列表展示，分组标题可点击折叠，页面只展示工具卡片，不再被文档列表拉长。点击「阅读」，会用 Markdown → OneNote 的只读预览模式（`?view=preview`）打开：隐藏源文本，只保留预览和「复制富文本」，可直接粘进 OneNote。

### 登记规范

`documents` 每条包含以下字段：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `id` | 是 | 唯一标识，用于 `#/doc/<id>` 路由 |
| `tool` | 建议 | 所属工具 id（对应 `tools` 里的工具），决定分组；省略则归入「通用文档」 |
| `title` | 是 | 文档标题，不用再带工具名前缀，分组标题已显示工具名 |
| `desc` | 是 | 一句话说明，在列表里单行展示 |
| `path` | 是 | 相对站点根路径，约定放在 `./docs/tools/<工具id>/` 下 |
| `category` | 否 | 模块内分类；有值时文档中心显示「模块 → 分类 → 文档」，无值时归入「未分类」 |
| `no` | 是 | 文档唯一编号（如 `D001`），固定写入 registry，按添加顺序递增；文档中心展示该编号，方便在任务备注里引用具体文档 |

新增文档：把 `.md` 放进 `docs/tools/<工具id>/`，在 `documents` 里登记即可。需要分层时填写可选 `category`，文档中心会按分类分组；未填写的文档归入该模块的「未分类」。

### 技术文档规范

每个工具都应有一篇技术实现文档，默认路径为 `docs/tools/<工具id>/implementation.md`（upload-lab 的 `design.md` 兼任此角色，保留原路径）。登记到 `documents` 时 `tool` 填该工具 id、`title` 用「技术实现文档」。新工具上线时和代码一起提交，不后补。

文档面向「学习理解 + 面试复述」，统一包含以下章节（可按工具特性增删）：

1. **背景与目标**：解决什么问题，为什么这样做
2. **架构总览**：模块划分、数据流、关键选型理由
3. **关键实现**：核心链路的真实代码片段与解释
4. **踩坑与取舍**：踩过的问题、已知限制、为什么不选其它方案
5. **面试可讲点**：3–6 条可复述的知识点（问题 → 方案 → 取舍）

| 文档 | 直接打开 |
| --- | --- |
| [Markdown → OneNote · 技术实现文档](docs/tools/markdown-onenote/implementation.md) | [打开预览](./tools/markdown-onenote/index.html?src=../../docs/tools/markdown-onenote/implementation.md&view=preview) |
| [面试知识库 · 技术实现文档](docs/tools/face-note/implementation.md) | [打开预览](./tools/markdown-onenote/index.html?src=../../docs/tools/face-note/implementation.md&view=preview) |
| [大文件上传实验室 · 设计文档](docs/tools/upload-lab/design.md) | [打开预览](./tools/markdown-onenote/index.html?src=../../docs/tools/upload-lab/design.md&view=preview) |
| [大文件上传实验室 · 实施计划](docs/tools/upload-lab/plan.md) | [打开预览](./tools/markdown-onenote/index.html?src=../../docs/tools/upload-lab/plan.md&view=preview) |
| [学习工作台 · 技术实现文档](docs/tools/study-desk/implementation.md) | [打开预览](./tools/markdown-onenote/index.html?src=../../docs/tools/study-desk/implementation.md&view=preview) |
| [面试知识库 · Vue 专题设计](docs/tools/face-note/vue-topics.md) | [打开预览](./tools/markdown-onenote/index.html?src=../../docs/tools/face-note/vue-topics.md&view=preview) |
| [面试知识库 · React 专题设计](docs/tools/face-note/react-topics.md) | [打开预览](./tools/markdown-onenote/index.html?src=../../docs/tools/face-note/react-topics.md&view=preview) |

## 本地预览

在本目录启动静态服务器：

```bash
python -m http.server 8765
```

打开 http://localhost:8765 。如果 8765 被占用，换个端口即可，例如 `python -m http.server 8791`，然后访问 http://localhost:8791 。

不要直接双击 `index.html`：`registry.json` 需要经 HTTP 读取，`file://` 下 Service Worker 也不会注册。`localhost` 属于安全源，Service Worker 可正常注册，安装和离线缓存都能验证。

## 部署到 GitHub Pages

1. 推送到 GitHub 仓库
2. Settings → Pages → Source 选 `Deploy from a branch`
3. 分支 `main`，目录 `/ (root)`
4. 访问 `https://<用户名>.github.io/<仓库名>/`

清单、图标、SW 全部使用相对路径，放在仓库子路径下无需改配置。

> **不要删除根目录的 `.nojekyll`。** GitHub Pages 检测到 Jekyll 配置时会用 Jekyll 重建站点：它会把 `docs/**/*.md` 渲染成 HTML，导致 registry 里登记的 `.md` 路径 404；75+ 篇文档还会让构建极慢甚至失败，线上一直停留在旧版本（表现为手机端“检查更新”永远显示旧版本号）。`.nojekyll` 让 Pages 原样发布静态文件，是本项目正常更新的前提。

## 新增工具

1. 新建目录 `tools/<id>/index.html`，独立实现，不需要引入壳的代码
2. 在 [registry.json](./registry.json) 的 `tools` 数组加一条：

```json
{
  "id": "my-tool",
  "name": "工具名",
  "desc": "一句话说明",
  "icon": "MT",
  "entry": "./tools/my-tool/index.html",
  "version": "1.0.0",
  "size": "约 80 KB",
  "tags": ["标签"],
  "recommended": true,
  "assets": ["./tools/my-tool/index.html"]
}
```

3. `assets` 填安装时需要缓存的资源。只有一个入口文件时写入口即可；有独立 JS/CSS 的构建产物，把文件列表都列上，安装后才能立即离线。没列出的资源会在首次访问时由 SW 运行时缓存。

按需加载的 chunk 如果文件名带 hash（例如知识库正文），不必登记到 `assets`：首次访问时由 SW 运行时缓存。需要长期稳定的资源（入口、路由页、公共库）应配置成固定文件名，否则每次构建都要改 `assets`。

工具内部如果想返回首页，用 `<a href="../../index.html" target="_top">`，避免在 iframe 里套壳。

## 更新与缓存

- 改了壳：递增 [sw.js](./sw.js) 里的 `VERSION`（按 semver，如 `v2.0.0` → `v2.0.1`）
- 改了工具：递增 `registry.json` 里该工具的 `version`，首页会出现「更新」按钮
- 改了文档：文档 md 会被 SW 缓存，递增 `VERSION` 才会刷新已缓存的旧内容
- 工具目录不要再自带 Service Worker，缓存统一由壳负责（face-note 早期用代理 `sw.js` 过渡，1.1.0 起已随 PWA 插件移除）

## 体积说明

首次访问只下载壳（约 46 KB）。Markdown 工具约 58 KB、学习工作台约 110 KB、大文件上传实验室约 65 KB 都在点开或安装时才下载，因此 PWA 首次安装体积不会随工具数量增长。

面试知识库总目录约 1.4 MB，但首屏只加载书架（目录 + 搜索摘要索引，约 250 KB）；每篇正文是独立 chunk，点开才加载，打开过文档后会在空闲时间按顺序把其余正文补进缓存，因此首次进入很快，之后仍可全量离线。
