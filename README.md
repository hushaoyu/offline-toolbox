# 小工具集 · Toolbox

纯前端、离线可用的效率工具集合。所有工具都是单页静态应用，不依赖后端，不发起网络请求，内容只留在浏览器里。

## 工具列表

| 工具 | 说明 |
| --- | --- |
| [Markdown → OneNote](./markdown-onenote/) | 粘贴 Markdown，一键复制富文本，粘进 OneNote 保留标题、列表、代码块、表格样式 |

## 技术说明

- 原生 HTML / CSS / JavaScript，无构建步骤，克隆即可用
- `marked` 已内联，页面零外部依赖
- PWA：`manifest.webmanifest` + `sw.js`，支持安装到桌面与离线访问
- 分栏可拖动调整宽度，聚焦分隔条后可用 `←` / `→` 微调

## 本地预览

```bash
python -m http.server 8765
```

打开 http://localhost:8765 。

不要直接双击 `index.html`：`file://` 下 Service Worker 不会注册，页面本身仍可正常使用，但没有离线缓存和安装能力。

## 部署到 GitHub Pages

1. 推送到 GitHub 仓库
2. 仓库 Settings → Pages → Source 选 `Deploy from a branch`
3. 分支选 `main`，目录选 `/ (root)`，保存
4. 访问 `https://<用户名>.github.io/<仓库名>/`

`manifest` 与 `sw.js` 使用相对路径，放在仓库子路径下也能正常工作，无需改配置。

## 新增工具

1. 新建目录，例如 `my-tool/index.html`，按单页应用的方式实现
2. 在根目录 [index.html](./index.html) 的 `TOOLS` 数组里加一条记录
3. 可选：把新页面路径加入 [sw.js](./sw.js) 的 `PRECACHE`，并递增 `VERSION`，让它首次访问时就能离线

Service Worker 对静态资源采用运行时缓存，所以即使不改 `sw.js`，新工具在访问过一次后也会自动离线可用。

## 更新与缓存

改了任何页面后，把 [sw.js](./sw.js) 里的 `VERSION` 递增（如 `v1` → `v2`）。否则老用户可能继续看到缓存中的旧页面。

## 目录结构

```
.
├── index.html                 # 工具集首页
├── manifest.webmanifest       # PWA 清单
├── sw.js                      # Service Worker（导航网络优先 / 资源缓存优先）
├── icons/
│   ├── icon-192.png
│   └── icon-512.png
└── markdown-onenote/
    └── index.html             # Markdown → OneNote
```
