# 面试知识库（face-note）

> 本目录是**构建产物**，不是源码。改功能请去源码仓库，改完重新构建再同步回来。

| 项 | 值 |
| --- | --- |
| 源码仓库 | https://github.com/hushaoyu/faceNote |
| 分支 | master |
| 本地路径 | 任意位置；由 faceNote 的 `toolbox.config.json` 指定，不写死 |
| 技术栈 | Vue 3 + Vite + Pinia + vue-router + highlight.js（按需注册语言） |
| 构建 | `npm run build`，输出到源码仓库的 `dist/` |

## 同步到工具集

faceNote 已内置同步脚本，`npm run build` 结束后自动执行（`postbuild`）。

1. 首次使用：把 faceNote 根目录的 `toolbox.config.example.json` 复制为 `toolbox.config.json`，填入 `toolboxDir`（工具集仓库路径；该文件已 gitignore，不会提交）
2. `npm run build`：构建 → 覆盖本目录 → 自动重写 registry 的 `version` 与全量 `assets`
3. 只检查不写入：`node scripts/sync-toolbox.mjs --dry-run`
4. 指定版本：`node scripts/sync-toolbox.mjs --version 1.5.0`

未配置路径时脚本只提示并跳过，不影响构建。工具集目录按特征文件识别（`registry.json` + `sw.js` + `tools/`），换机器、改文件夹名都不影响。

> `assets` 由脚本扫描产物全量生成（含正文 hash chunk），不再手工维护；漏列会导致离线时文章正文加载失败。


> 产物文件名不带 hash，但大小写不敏感：`Search.js`（视图）和 `search.js`（图标）在 Windows 上会被去重成 `search2.js`。换平台构建后请核对一次 `assets` 列表。

## 两个约定

- 缓存桶名固定为 `toolbox-tool-face-note`，由壳 [sw.js](../../sw.js) 的 `toolCacheName()` 生成。
- 本目录**不带 Service Worker**。源码已移除 `vite-plugin-pwa`，缓存完全交给壳；产物文件名固定（`assets/[name].js`，不带 hash），所以 `registry.json` 的 `assets` 列表可以长期复用，只有增删文件时才需要改。
