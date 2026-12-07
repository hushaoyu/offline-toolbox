# 面试知识库（face-note）技术实现文档

> 一句话定位：一个把 Markdown 知识库「编译进前端产物」的纯静态应用，零后端、可离线、全文搜索在本地完成。
>
> 面试定位：适合讲「静态应用的数据管线 / 客户端搜索 / 浏览器存储选型 / Service Worker 冲突排查」。

---

## 1. 背景与目标

需求：一个前端面试知识点查阅工具，要能按领域浏览、全文搜索、收藏、记录阅读次数，并且：

- 不依赖后端和数据库
- 可以离线使用（PWA）
- 作为工具箱的一个工具，被壳以 iframe 方式嵌入

结论：**内容即代码**——所有文档在构建期打进产物，运行时只剩「解析 + 检索 + 渲染」，没有任何网络请求。

## 2. 技术栈与工程结构

- Vue 3（组合式 API）+ Vite 构建
- Vue Router：`Home / Document / Favorites / Search` 四个路由页面，构建后按路由分包
- `marked`：Markdown → HTML
- `DOMPurify`：渲染前消毒
- `highlight.js`：代码块高亮（独立 chunk，按需加载）
- `lucide-vue-next`：图标
- 构建产物直接放在 `tools/face-note/` 下，`registry.json` 里逐个登记 `assets`，安装后可离线

分包结构（构建产物）：

```
assets/
├── index-*.js          # 入口 + 公共运行时
├── Home-*.js           # 首页：分类、难度筛选、列表
├── Document-*.js       # 文档阅读页：TOC、正文
├── Favorites-*.js      # 收藏页
├── Search-*.js         # 搜索页
├── knowledge-*.js      # 全部知识文档（约 1.1 MB）
└── highlight-*.js      # 代码高亮
```

知识数据单独成 chunk，意味着首屏（首页）不会阻塞在 1.1 MB 的文本上，路由切换时再按需加载。

## 3. 内容即代码：Markdown 知识库的数据管线

每篇知识文档是一段带 front-matter 的 Markdown：

```markdown
---
title: "Prompt Engineering 提示词工程：原理、技巧与实战"
category: "AI"
tags: ["prompt", "llm", "chatgpt"]
difficulty: "中等"
---

# 正文……
```

另有一篇 `index.md`，用表格充当「文档清单」：

```markdown
### 前端基础

| [闭包与作用域](js/closure.md) | 简单 | 闭包,作用域 |
```

运行时解析流程：

1. 用正则逐行匹配 `### 分类` 得到当前分类
2. 匹配表格行 `| [标题](路径) | 难度 | 标签 |`，把「简单/中等/高」映射为 `easy/medium/hard`
3. 汇总成文档索引数组 `{ title, category, tags, difficulty, filePath }`

这样做的收益：**新增一篇知识文档 = 加一个 md 文件 + 在 index.md 加一行表格**，不需要改任何组件代码；而清单和正文都是纯文本，diff 友好、可审查。

代价：全部文本打进 bundle（约 1.1 MB），换来的是零请求、可离线、搜索无延迟。对个人知识库这个量级，是划算的取舍。

## 4. 文档渲染

```js
preview.innerHTML = DOMPurify.sanitize(marked.parse(markdown));
```

- Markdown 由 `marked` 解析
- 结果**必须**过 `DOMPurify` 再进 `innerHTML`——即使内容是自己写的，也把「渲染层」和「信任边界」分开，避免以后接入外部内容时留下 XSS 口子

### 目录（TOC）

运行时用正则抽取 `## / ###` 标题生成目录，锚点做 slug 化：

```js
function slug(text) {
  return text.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '');
}
```

中文标题保留汉字、去掉标点和空格，保证 `#锚点` 可直接跳转。

## 5. 全文搜索：纯客户端打分

没有后端、没有索引库，直接对内存中的文档数组做一次线性扫描 + 权重打分：

| 命中位置 | 加分 |
| --- | --- |
| 标题 | +50 |
| 标签 | +20 |
| 正文 | +30 |

正文命中时截取命中词前后各 30 个字符作为上下文片段，用 `<mark>` 高亮，最后按总分降序返回。

```js
scores.sort((a, b) => b.score - a.score);
```

为什么不上 FlexSearch / IndexedDB 全文索引：

- 文档量在百篇量级，O(n) 扫描在毫秒级完成
- 索引本身也要构建、存储、随内容失效，收益不如复杂度
- 真正的瓶颈是首次加载 1.1 MB 文本，而不是检索本身

这是一个典型的「先量级、后方案」判断：**先证明需要，再引入复杂度**。

## 6. 收藏：localStorage

```js
const KEY = 'knowledge_base_favorites';
// 结构：[{ filePath, title, category, ... }]
```

- 读取：`JSON.parse`，解析失败返回空数组（`try/catch` 包裹，防止脏数据把应用打挂）
- 添加：按 `filePath` 去重后 `push`，立即写回
- 删除：按 `filePath` 过滤后写回
- 判断是否已收藏：`some(item => item.filePath === filePath)`

选 localStorage 的理由：数据量小（几十条）、需要同步读取来渲染「已收藏」状态、单用户单设备。

## 7. 阅读统计：IndexedDB

每次打开文档，累计阅读次数并记录时间戳。存储选型换成了 IndexedDB：

```js
// 数据库 FaceNoteReadStats（v1）
// object store: readStats，keyPath: filePath
// 记录：{ filePath, totalReadCount, lastReadTimestamp }
```

写入逻辑是「读旧值 → +1 → 写回」：

```js
const prev = await getRecord(filePath);
const next = (prev?.totalReadCount ?? 0) + 1;
await put({ filePath, totalReadCount: next, lastReadTimestamp: Date.now() });
```

为什么不用 localStorage：

| 维度 | localStorage | IndexedDB |
| --- | --- | --- |
| API | 同步字符串读写 | 异步、事务、结构化对象 |
| 容量 | 约 5 MB | 大得多 |
| 适用 | 少量键值 | 结构化、会增长的记录 |

统计会随使用持续增长，且不需要同步参与首屏渲染，异步的 IndexedDB 更合适。所有操作封装成 Promise，并在外层 `try/catch`——**统计失败不能影响阅读**，属于可降级的旁路功能。

## 8. 状态管理

没有引入 Pinia/Vuex，用组合式 API 自建了一个轻量 store（`useKnowledge`）：

- `documents`：文档索引数组
- `contentCache: Map`：已加载的 Markdown 正文缓存，避免重复解析
- `currentDocument`：当前打开文档
- `favorites`：收藏列表
- `readStats: Map`：filePath → 阅读次数

状态少、无跨应用共享需求，自建 store 比引入状态库更直接；`Map` 做缓存也天然支持按 filePath 查找。

## 9. Service Worker 的坑（最值得讲的排查故事）

背景：face-note 原本由 Vite PWA 插件生成 workbox SW，注册在 `/tools/face-note/` scope；工具箱壳也有自己的根 SW（scope 为整个站点）。两者同时接管同一个子路径，出了两个问题：

1. **更新失效**：workbox 的 `precacheAndRoute` 会优先返回构建时缓存的旧 `index.html`，壳的「更新」按钮写入了新资源也拿不到
2. **主题失效**：旧入口被缓存后，壳切换亮色主题注入的 class 不生效

难点：应用入口是压缩后的产物，无法修改其中的 SW 注册代码。最终方案——**保留同名 `sw.js`，把内容替换成「壳缓存代理」**：

1. `activate` 时删除所有 `workbox-precache` 开头的旧缓存
2. 导航请求：`fetch(request, { cache: 'reload' })` 绕过 HTTP 缓存，网络优先，离线回退壳缓存
3. 静态资源：缓存优先（读壳写入的 `toolbox-tool-face-note-v14`），未命中回网络并回填
4. 该缓存名必须与壳 `sw.js` 里的 `FACE_NOTE_CACHE` 保持一致——壳负责写入，工具 SW 负责读取

这个案例的通用经验：

- **同一 scope 只能有一个生效的 SW**，PWA 插件产物和手写 SW 会互相覆盖
- 排查「改了不生效」先看三层缓存：HTTP 缓存 → Cache Storage → SW 逻辑
- 无法改产物时，可以用「同名替换」的方式接管，但要把缓存名等契约显式写在注释里

## 10. 与壳的集成

- 壳用 iframe 打开工具，URL 带 `?v=<version>&embed=1`，版本号用于「更新」能力
- 嵌入模式下工具会给根节点加 `tb-embed` class，CSS 里把 header 的 `max-w-7xl` 限制解除，让工具栏和壳的右边界对齐；同时隐藏 header 里多余的分隔线
- 移动端：header `position: sticky`，把搜索框和难度筛选前置常驻首屏
- `focus-visible` 统一描边，保证键盘可达性

## 11. 已知取舍

| 取舍 | 说明 |
| --- | --- |
| 全量文本进 bundle | 换来零请求与离线，代价是首次加载 1.1 MB；文档量再大时应改为按需加载或预构建索引 |
| 线性搜索 | 百篇量级足够；千篇以上再考虑倒排索引 |
| 收藏只存本地 | 无账号体系，换设备不同步 |
| SW 代理方案 | 治标方案，根因是构建产物注册了自己 scope 的 SW；彻底解法是构建时关闭 PWA 插件 |

## 12. 面试可讲点（速记）

1. **内容即代码**：构建期把 Markdown 打包成数据模块，运行时只做解析和检索，天然离线
2. **搜索设计**：字段加权（50/20/30）+ 上下文片段 + 高亮，先量级后方案
3. **存储选型**：localStorage 适合小而同步的收藏；IndexedDB 适合会增长的异步统计
4. **安全边界**：`marked` 输出必须过 `DOMPurify`，哪怕是自有内容
5. **SW 冲突排查**：同一 scope 只有一个 SW；precache 优先返回旧入口是「改了不生效」的典型原因；`cache: 'reload'` 绕过 HTTP 缓存
6. **渐进增强**：统计、收藏都是旁路能力，失败时静默降级，不影响主流程
