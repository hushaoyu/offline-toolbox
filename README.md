# 小工具集 · Toolbox

纯前端、按需加载、离线可用的工具集合。所有工具都是静态页面，不依赖后端，不发起网络请求，内容只留在浏览器里。

## 架构

```
.
├── index.html              # 壳：工具清单、安装状态、iframe 容器
├── registry.json           # 工具注册表（工具 + 文档清单）
├── manifest.webmanifest    # PWA 清单
├── sw.js                   # Service Worker
├── icons/
├── docs/                   # 工具文档（Markdown）
└── tools/
    ├── markdown-onenote/   # 约 58 KB
    ├── face-note/          # 约 2.3 MB（Vue 3 + Vite 构建产物）
    └── upload-lab/         # 约 65 KB（大文件上传实验室）
```

- **壳**只预缓存自身（约 20 KB），不包含任何工具
- **工具**放在 `tools/<id>/`，点击时才加载，安装后写入 `toolbox-tool-<id>` 缓存
- **卸载**会删除对应的工具缓存，不影响其它工具
- 工具通过 `iframe` 挂载，样式和脚本完全隔离，因此可以混用不同技术栈

## 当前工具

| 工具 | 体积 | 说明 |
| --- | --- | --- |
| Markdown → OneNote | 约 58 KB | 粘贴或拖入 Markdown，一键复制富文本；也支持 `?src=` 直接打开仓库内文档 |
| 面试知识库 | 约 2.3 MB | 前端面试知识点查阅：15+ 领域、全文搜索、收藏夹 |
| 大文件上传实验室 | 约 65 KB | 分片上传演示：切片、并发、暂停继续、刷新续传、失败重试、合并下载 |

## 工具文档

文档清单登记在 [registry.json](./registry.json) 的 `documents` 字段。首页「文档」区块点击「阅读」，会用 Markdown → OneNote 的只读预览模式（`?view=preview`）打开：隐藏源文本，只保留预览和「复制富文本」，可直接粘进 OneNote。

| 文档 | 直接打开 |
| --- | --- |
| [大文件上传实验室 · 设计文档](docs/tools/upload-lab/design.md) | [打开预览](./tools/markdown-onenote/index.html?src=../../docs/tools/upload-lab/design.md&view=preview) |
| [大文件上传实验室 · 实施计划](docs/tools/upload-lab/plan.md) | [打开预览](./tools/markdown-onenote/index.html?src=../../docs/tools/upload-lab/plan.md&view=preview) |

新增文档：把 `.md` 放进 `docs/`，在 `documents` 里登记 `id / title / desc / path`（`path` 相对站点根，如 `./docs/xxx.md`）即可。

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

工具内部如果想返回首页，用 `<a href="../../index.html" target="_top">`，避免在 iframe 里套壳。

## 更新与缓存

- 改了壳：递增 [sw.js](./sw.js) 里的 `VERSION`（`v2` → `v3`）
- 改了工具：递增 `registry.json` 里该工具的 `version`，首页会出现「更新」按钮
- 改了文档：文档 md 会被 SW 缓存，递增 `VERSION` 才会刷新已缓存的旧内容
- 工具自带的 Service Worker（如 face-note）保留不动，它只作用于自己的子路径，和根 SW 不冲突

## 体积说明

首次访问只下载壳（约 20 KB）。Markdown 工具约 58 KB、面试知识库 2.3 MB 都在点开或安装时才下载，因此 PWA 首次安装体积不会随工具数量增长。大文件上传实验室约 65 KB，同样是点开时才下载。
