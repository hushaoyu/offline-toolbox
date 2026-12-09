# 面试知识库整合到文档中心设计

- 日期：2026-12-09
- 状态：待用户确认
- 作者：TraeCode
- 方案：方案 A（最小整合）

## 1. 背景与目标

当前“面试知识库”是独立 Vue SPA 工具，知识正文以 Markdown 编写，但构建后被打进 `tools/face-note/assets/*.js`，当前仓库只保留了构建产物和少量设计文档。用户希望：

1. 将面试知识库的正文 Markdown 迁回当前仓库。
2. 通过文档中心现有的 Markdown 预览方式阅读。
3. 给文档中心增加通用的“模块 → 分类 → 文档”层级。
4. 下架独立面试知识库工具，不再维护单独 SPA。

## 2. 已确认决策

| 编号 | 决策 |
| --- | --- |
| D1 | 源码在 `E:\personal\fy\app\faceNote`，正文 Markdown 可迁回当前仓库。 |
| D2 | 只保留“文档浏览 + 分类导航”，放弃搜索、收藏、阅读统计、难度筛选、PWA 等独立工具能力。 |
| D3 | 文档中心增加通用可选 `category` 字段，不新增 `modules` 注册表。 |
| D4 | 迁移时剥离 front-matter，不改现有 Markdown 预览器。 |
| D5 | 采用方案 A：最小整合；保留 face-note 工具对象但标记 `hidden: true`，用于保留文档分组名称。 |
| D6 | 知识正文里的手写目录移除另开专项，本次不改正文内容。 |
| D7 | 预览效果以现有预览器为准，不增强代码高亮、TOC 侧栏或滚动高亮。 |

## 3. 范围

### 3.1 本次范围

- 将 `E:\personal\fy\app\faceNote\src\knowledgeBase\**\*.md` 中的知识正文迁移到当前仓库。
- 在 [registry.json](file:///f:/study/trae/md-toolbox/registry.json) 的 `documents[]` 中登记迁移后的文档。
- 修改 [index.html](file:///f:/study/trae/md-toolbox/index.html) 的 `renderDocs()`，支持模块下分类层级。
- 给 face-note 工具对象增加 `hidden: true`，并过滤隐藏工具卡片。
- 删除 `tools/face-note/` 构建产物目录。
- 验证文档列表、分类层级、预览打开和旧链接跳转。

### 3.2 不在本次范围

- 不修改 Markdown 预览器 [markdown-onenote/index.html](file:///f:/study/trae/md-toolbox/tools/markdown-onenote/index.html)。
- 不实现全文搜索、收藏、阅读统计、难度/标签筛选、PWA、TOC 侧栏。
- 不移除知识正文中的手写目录，迁移后另开专项。
- 不改动外部源码目录 `E:\personal\fy\app\faceNote`。

## 4. 现状分析

- 文档中心由 [registry.json](file:///f:/study/trae/md-toolbox/registry.json#L169-L219) 的 `documents[]` 驱动，不扫描 `docs/` 目录。
- [renderDocs()](file:///f:/study/trae/md-toolbox/index.html#L827-L880) 当前按 `doc.tool` 做一级分组。
- [openDoc()](file:///f:/study/trae/md-toolbox/index.html#L1047-L1062) 把文档 `path` 转成 `?view=preview&src=...`，复用 Markdown → OneNote 的只读预览。
- [showToolFrame()](file:///f:/study/trae/md-toolbox/index.html#L1004-L1032) 按需创建或复用一个iframe：文档列表只渲染元数据，正文只在点击文档后由预览器读取，因此懒加载依然有效。
- faceNote 源码中的 Markdown 带 `title / category / tags / difficulty` front-matter，解析规则见 [parser.ts](file:///E:/personal/fy/app/faceNote/src/utils/parser.ts#L28-L60)。

## 5. 详细设计

### 5.1 数据模型与迁移

#### 5.1.1 数据模型

- `documents[]` 新增可选字段 `category?: string`。
  - 有 `category`：文档归入该分类。
  - 无 `category`：文档归入“未分类”。
- `tools[]` 新增可选字段 `hidden?: boolean`。
  - `hidden: true` 的工具不展示为可点击工具卡片。
  - `findTool()` 仍能按 id 找到它，用于文档分组名称解析。
- `tool` 字段继续表示文档所属模块，不新增 `modules` 注册表。

#### 5.1.2 迁移来源与目标

- 来源：`E:\personal\fy\app\faceNote\src\knowledgeBase\**\*.md`。
- 排除：`src/knowledgeBase/index.md`，它是 faceNote 内部目录索引，文档中心以 `registry.json` 为唯一数据源。
- 目标目录：`docs/tools/face-note/knowledge/<categorySlug>/<原文件名>.md`。
- `categorySlug` 规则：`category.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '')`，例如 `Next.js` → `nextjs`。

#### 5.1.3 单篇文档映射

| 目标字段 | 来源与规则 |
| --- | --- |
| `id` | `face-note-<categorySlug>-<fileSlug>`；`fileSlug` 为原文件名去 `.md` 后按同一 slug 规则处理；重复时追加 `-2`、`-3`。 |
| `tool` | 固定 `face-note`。 |
| `title` | front-matter 的 `title`；为空时取正文第一个 `# 标题`。 |
| `desc` | 正文首个 `>` 引用块或首个非空段落；去除 Markdown 标记后截断约 80 个字符；仍为空时取 `title`。 |
| `category` | front-matter 的 `category` 原值，例如 `JavaScript`、`Next.js`、`Other`。 |
| `path` | `./docs/tools/face-note/knowledge/<categorySlug>/<原文件名>.md`。 |

#### 5.1.4 front-matter 处理

- 迁移时剥离开头的 `--- ... ---` 块，正文从第一个 `# 标题` 开始。
- 预览器不感知 front-matter，保持零改动。
- 元数据只写入 `registry.json`，不在 Markdown 文件中重复保留。

#### 5.1.5 现有 face-note 文档

[registry.json](file:///f:/study/trae/md-toolbox/registry.json#L177-L197) 中现有 3 篇 face-note 文档保留原路径和顺序，补充：

```json
"category": "项目文档"
```

迁移产生的新条目追加在这 3 篇之后，不打乱现有顺序。

#### 5.1.6 迁移执行方式

- 使用一次性 Node 脚本完成迁移：读取源码目录、解析 front-matter、剥离 YAML、写入目标文件、更新 `registry.json`。
- 脚本执行完成后删除，不作为仓库长期文件保留。

### 5.2 文档中心渲染

修改 [renderDocs()](file:///f:/study/trae/md-toolbox/index.html#L827-L880)：

1. 一级分组仍按 `doc.tool`，名称沿用 `docGroupName(doc)`。
2. 二级分组按 `doc.category || '未分类'`。
3. 仅当某个模块内存在至少一篇带 `category` 的文档时，才渲染分类子层。
4. 模块内没有任何分类时，保持原来的扁平列表，不给其他工具增加多余层级。
5. “未分类”始终排在最后。
6. 分类顺序按 `documents[]` 中首次出现的顺序稳定排列，便于通过登记顺序控制展示顺序；文档在分类内保持登记顺序。
7. 模块计数为模块内文档总数；分类计数为该分类内文档数。

DOM 结构：

```text
.doc-group                       模块
  button.doc-group-head          模块标题 + 总数（现有）
  .doc-category                  分类
    button.doc-category-head     分类标题 + 数量（新增，可折叠）
    .doc-list                    文档列表（复用现有）
      .doc-row ...
```

交互：

- 模块折叠行为不变。
- 分类默认展开；点击分类标题切换 `aria-expanded` 与 `.is-collapsed`。
- 折叠状态刷新后不持久化，与现有模块行为一致。
- `makeDocRow()`、`#/doc/:id` 路由和 `?view=preview&src=...` 预览参数不变。

样式：

- 在 [现有文档样式](file:///f:/study/trae/md-toolbox/index.html#L241-L285) 附近新增 `.doc-category`、`.doc-category-head`、`.doc-category-title`、`.doc-category-count` 及折叠规则。
- 分类列表相对模块列表做轻量缩进，不新增全局主题变量。

### 5.3 工具下架与旧入口

- face-note 工具对象不删除，而是在 [registry.json](file:///f:/study/trae/md-toolbox/registry.json#L22-L124) 中增加 `"hidden": true`。
- 外壳渲染工具卡片时过滤 `hidden` 工具；`installed` 中残留旧 id 时也过滤，不显示卡片。
- `findTool()` 保持一致，`docGroupName()` 仍能显示“面试知识库”。
- 删除 `tools/face-note/` 整个目录及其 README。
- 保留 `docs/tools/face-note/`，用于存放迁移后的知识正文和原有 3 篇项目文档。
- 旧链接 `#/tool/face-note` 在 `openTool()` 中检测到 `tool.hidden` 后重定向到 `#/docs`。
- 外部源码 `E:\personal\fy\app\faceNote` 不做任何修改。

### 5.4 验证与已知限制

#### 5.4.1 验证清单

1. `registry.json` 可被 `JSON.parse` 正常解析。
2. 迁移后文档数 = 源码 Markdown 数（排除 `index.md`）+ 原有文档数。
3. 迁移目录中无 front-matter；抽查 3 篇的 `path` 能在预览器打开。
4. 打开 `#/docs`：face-note 模块显示“模块 → 分类 → 文档”，其他模块仍保持扁平列表。
5. 点开任一篇知识文档：顶部无 YAML，正文正常渲染。
6. 分类折叠可用；模块折叠仍可用。
7. 首页工具列表不再出现“面试知识库”卡片。
8. `#/tool/face-note` 会跳回 `#/docs`。
9. 文档列表加载时不会请求正文；只有打开某篇文档后才由预览器读取该篇 Markdown。

#### 5.4.2 已知限制

- 预览效果以 [markdown-onenote/index.html](file:///f:/study/trae/md-toolbox/tools/markdown-onenote/index.html) 当前能力为准，不增强代码高亮、TOC 侧栏或滚动高亮。
- 知识正文中的手写目录锚点可能与预览器生成的标题 id 不一致；本次不处理，迁移后另开专项移除正文目录。
- 仓库没有自动化测试框架，本轮采用一次性脚本校验和浏览器人工验收。

#### 5.4.3 错误处理

- 不为“文档丢失”新增兜底逻辑。`registry.json` 是唯一数据源，路径错误按现有预览器行为处理。

## 6. 验收标准

- 所有迁移文档在文档中心可见，并按分类组织。
- 文档预览顶部不出现 front-matter。
- 独立面试知识库工具入口消失，旧链接可安全跳转。
- 其他工具的文档列表保持原有扁平结构，无视觉回归。
- 文档正文保持按需加载，列表页不预加载正文。
- 无新增搜索、收藏、统计、PWA 等能力。

## 7. 后续专项

- 专项一：移除知识正文中的手写目录段落，并同步清理相关锚点约定。
- 专项二（可选）：评估是否需要将 `category` 的展示值中文化，例如 `JavaScript` → `JavaScript/TypeScript`、`Other` → `其他`。

## 8. 影响文件清单

| 文件 | 变更 |
| --- | --- |
| `registry.json` | `documents[]` 增加 `category` 与迁移条目；face-note 工具增加 `hidden: true`。 |
| `index.html` | `renderDocs()` 支持分类子层；工具卡片过滤 `hidden`；`openTool()` 处理 hidden 工具跳转。 |
| `index.html` CSS | 增加 `.doc-category` 相关样式。 |
| `docs/tools/face-note/knowledge/**/*.md` | 新增迁移后的知识正文，front-matter 已剥离。 |
| `tools/face-note/**` | 删除。 |

## 9. 规格自检

| 检查项 | 结果 |
| --- | --- |
| Placeholder scan | 无 `TBD`、`TODO`、未完成章节。 |
| Internal consistency | 保留 hidden 工具对象与“工具下架”目标一致；文档分组名称不会退化。 |
| Scope check | 聚焦单次迁移与文档中心分类，未混入预览器增强或搜索能力。 |
| Ambiguity check | 迁移来源、排除项、slug、id、desc、分类顺序和旧链接行为均已明确。 |
