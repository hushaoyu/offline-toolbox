# 面试知识库（face-note）

> 本目录是**构建产物**，不是源码。改功能请去源码仓库，改完重新构建再同步回来。

| 项 | 值 |
| --- | --- |
| 源码仓库 | https://github.com/hushaoyu/faceNote |
| 分支 | master |
| 本地路径 | `E:\personal\fy\app\faceNote` |
| 技术栈 | Vue 3 + Vite + Pinia + vue-router + highlight.js（按需注册语言） |
| 构建 | `npm run build`，输出到源码仓库的 `dist/` |

## 同步到工具集

1. 源码仓库执行 `npm run build`
2. 把 `dist/` 下的 `index.html`、`assets/`、`icons/` 覆盖到本目录
3. 更新 `registry.json` 里该工具的 `version`；只有增删产物文件时才需要改 `assets`
4. 首页打开该工具确认无 404，再点「安装」并断网验证离线可用

> 产物文件名不带 hash，但大小写不敏感：`Search.js`（视图）和 `search.js`（图标）在 Windows 上会被去重成 `search2.js`。换平台构建后请核对一次 `assets` 列表。

## 两个约定

- 缓存桶名固定为 `toolbox-tool-face-note`，由壳 [sw.js](../../sw.js) 的 `toolCacheName()` 生成。
- 本目录**不带 Service Worker**。源码已移除 `vite-plugin-pwa`，缓存完全交给壳；产物文件名固定（`assets/[name].js`，不带 hash），所以 `registry.json` 的 `assets` 列表可以长期复用，只有增删文件时才需要改。
