# 面试知识库整合到文档中心 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将面试知识库源码中的 Markdown 正文迁回当前仓库，通过文档中心按模块和分类浏览，并把独立 face-note 工具下架。

**Architecture:** 静态站点不引入构建步骤；一次性 Node 脚本完成 Markdown 迁移和 registry 登记，之后由 `index.html` 直接读取 `registry.json` 渲染分组。face-note 工具对象保留但标记 `hidden: true`，仅用于文档分组名称解析和旧链接重定向。

**Tech Stack:** 原生 HTML/CSS/JavaScript（沿用现有 ES5 风格：`var`、`function`）、Node.js 一次性迁移脚本、`registry.json` 作为唯一数据源、Markdown → OneNote 只读预览。

**Spec:** `docs/superpowers/specs/2026-12-09-interview-kb-docs-center-integration-design.md`

## Global Constraints

- 不修改 `tools/markdown-onenote/index.html`，预览效果以现有能力为准。
- 不改动外部源码 `E:\personal\fy\app\faceNote`。
- `registry.json` 是文档中心唯一数据源；文档正文不通过扫描目录发现。
- `documents[]` 只增加可选 `category?: string`；不新增 `modules` 注册表。
- `tools[]` 只增加可选 `hidden?: boolean`；`findTool()` 和 `docGroupName()` 行为保持不变。
- 迁移正文必须剥离开头 `--- ... ---` front-matter。
- 迁移脚本放在系统临时目录，执行完成后不留在仓库。
- 每个 Task 结束必须提交；不执行 `git push`。
- 仓库无自动化测试框架；用 Node 断言脚本和浏览器人工验收代替。

---

## File Structure

| 文件 | 责任 |
| --- | --- |
| `registry.json` | 工具注册表与文档清单；登记分类字段、迁移文档，并标记 face-note 为隐藏工具。 |
| `docs/tools/face-note/knowledge/<categorySlug>/<file>.md` | 迁移后的面试知识正文，已剥离 front-matter。 |
| `index.html` | 文档中心分类渲染、工具卡片隐藏过滤、旧工具链接重定向、分类样式。 |
| `README.md` | 同步工具清单和文档登记规范，说明分类字段。 |
| `tools/face-note/**` | 下架后删除整个目录。 |
| `sw.js` | 已确认无 face-note 预缓存引用，不修改。 |

---

## Task 1: 迁移知识正文并登记文档

**Files:**
- Create: `docs/tools/face-note/knowledge/**/*.md`
- Modify: `registry.json:169-219`

**Interfaces:**
- Consumes: 外部源码 `E:/personal/fy/app/faceNote/src/knowledgeBase/**/*.md`，front-matter 字段 `title` 与 `category`。
- Produces: `documents[]` 中 `tool === 'face-note'` 的条目；每条含可选 `category`；新条目 `id` 形如 `face-note-javascript-react-basics`。

- [ ] **Step 1: 创建一次性迁移脚本**

Create `C:\Users\Administrator\AppData\Local\Temp\migrate-face-note.cjs` with exactly:

```js
const fs = require('fs');
const path = require('path');

const SRC = 'E:/personal/fy/app/faceNote/src/knowledgeBase';
const DEST = 'f:/study/trae/md-toolbox/docs/tools/face-note/knowledge';
const REGISTRY = 'f:/study/trae/md-toolbox/registry.json';

function slug(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '');
}

function parseMarkdown(file) {
  const raw = fs.readFileSync(file, 'utf8');
  let body = raw;
  const meta = {};
  const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);

  if (fm) {
    body = raw.slice(fm[0].length);
    fm[1].split(/\r?\n/).forEach((line) => {
      const kv = line.match(/^(\w+):\s*(.*)$/);
      if (!kv) return;
      meta[kv[1]] = kv[2].trim().replace(/^['"]|['"]$/g, '');
    });
  }

  const h1 = body.match(/^#\s+(.+)$/m);
  const title = meta.title || (h1 ? h1[1].trim() : path.basename(file, '.md'));

  const quote = body.match(/^>\s*(.+)$/m);
  const paragraph = body
    .split(/\r?\n/)
    .find((line) => /^\S/.test(line) && !/^#/.test(line) && !/^>/.test(line));
  const descSource = quote ? quote[1] : paragraph || '';
  const desc =
    descSource
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/[`*_~]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || title;

  return { meta, body: body.replace(/^\s*\n/, ''), title, desc };
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).reduce((files, entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return files.concat(walk(full));
    if (entry.name.endsWith('.md') && entry.name !== 'index.md') files.push(full);
    return files;
  }, []);
}

const registry = JSON.parse(fs.readFileSync(REGISTRY, 'utf8'));
if (!Array.isArray(registry.documents)) throw new Error('registry.documents is not an array');

const faceNoteIndexes = registry.documents
  .map((doc, index) => (doc.tool === 'face-note' ? index : -1))
  .filter((index) => index >= 0);
if (!faceNoteIndexes.length) throw new Error('No face-note documents found in registry');

faceNoteIndexes.forEach((index) => {
  registry.documents[index].category = '项目文档';
});

const existingIds = new Set(registry.documents.map((doc) => doc.id));
const usedIds = new Set(existingIds);
const files = walk(SRC);
const newDocs = [];

files.forEach((file) => {
  const parsed = parseMarkdown(file);
  const category = parsed.meta.category || 'Other';
  const categorySlug = slug(category) || 'other';
  const fileSlug = slug(path.basename(file, '.md')) || 'doc';
  const baseId = `face-note-${categorySlug}-${fileSlug}`;
  let id = baseId;
  let suffix = 2;
  while (usedIds.has(id)) {
    id = `${baseId}-${suffix}`;
    suffix += 1;
  }
  usedIds.add(id);

  const relativePath = `docs/tools/face-note/knowledge/${categorySlug}/${path.basename(file)}`;
  const absolutePath = path.join('f:/study/trae/md-toolbox', relativePath);
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
  fs.writeFileSync(absolutePath, parsed.body, 'utf8');

  newDocs.push({
    id,
    tool: 'face-note',
    title: parsed.title,
    desc: parsed.desc,
    category,
    path: `./${relativePath.replace(/\\/g, '/')}`
  });
});

const insertAt = faceNoteIndexes[faceNoteIndexes.length - 1] + 1;
registry.documents.splice(insertAt, 0, ...newDocs);
fs.writeFileSync(REGISTRY, `${JSON.stringify(registry, null, 2)}\n`, 'utf8');

console.log(`Migrated ${newDocs.length} documents into ${insertAt}`);
```

- [ ] **Step 2: Run the migration script**

Run:

```powershell
node C:\Users\Administrator\AppData\Local\Temp\migrate-face-note.cjs
```

Expected: output like `Migrated 66 documents into 197` (exact count may match source Markdown count excluding `index.md`).

- [ ] **Step 3: Validate registry JSON and migrated files**

Run:

```powershell
node -e "JSON.parse(require('fs').readFileSync('registry.json','utf8')); console.log('registry JSON ok')"
```

Expected: `registry JSON ok`.

Run:

```powershell
node -e "const fs=require('fs');const count=d=>fs.readdirSync(d,{withFileTypes:true}).reduce((n,e)=>n+(e.isDirectory()?count(d+'/'+e.name):e.name.endsWith('.md')?1:0),0);const src=count('E:/personal/fy/app/faceNote/src/knowledgeBase')-1;const dst=count('docs/tools/face-note/knowledge');if(src!==dst)throw new Error(src+' != '+dst);console.log('source',src,'destination',dst)"
```

Expected: source count equals destination count.

Run:

```powershell
node -e "const fs=require('fs'),p='docs/tools/face-note/knowledge';const files=[];(function w(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const q=d+'/'+e.name;e.isDirectory()?w(q):e.name.endsWith('.md')&&files.push(q)}})(p);if(files.some(f=>fs.readFileSync(f,'utf8').startsWith('---')))throw new Error('front-matter found');console.log('no front-matter in',files.length,'files')"
```

Expected: `no front-matter in N files`.

- [ ] **Step 4: Remove the temporary migration script**

Run:

```powershell
Remove-Item C:\Users\Administrator\AppData\Local\Temp\migrate-face-note.cjs -Force
```

Expected: no output.

- [ ] **Step 5: Commit**

```powershell
git add registry.json docs/tools/face-note/knowledge
git commit -m "feat: migrate interview knowledge docs into docs center"
```

---

## Task 2: Add category grouping to the docs center

**Files:**
- Modify: `index.html:241-285` (CSS)
- Modify: `index.html:827-880` (`renderDocs()`)

**Interfaces:**
- Consumes: `documents[].category?: string` from Task 1; `makeDocRow(doc)` unchanged; `docGroupName(doc)` unchanged.
- Produces: DOM with `.doc-group > .doc-group-head + .doc-group-body`; optional `.doc-category > .doc-category-head + .doc-list`.

- [ ] **Step 1: Add category CSS and update module collapse selector**

Replace this existing rule:

```css
  .doc-group.is-collapsed .doc-list { display: none; }
```

with:

```css
  .doc-group-body { display: flex; flex-direction: column; gap: 10px; }
  .doc-group.is-collapsed .doc-group-body { display: none; }
  .doc-category { display: flex; flex-direction: column; }
  .doc-category-head {
    display: flex; align-items: baseline; gap: 8px; width: 100%;
    margin: 2px 0 4px; padding: 2px 0 2px 14px;
    background: transparent; border: 0; color: inherit; font: inherit;
    text-align: left; cursor: pointer;
  }
  .doc-category-caret {
    width: 12px; flex: 0 0 auto; color: var(--faint);
    font: 10px var(--mono); transition: transform .15s;
  }
  .doc-category.is-collapsed .doc-category-caret { transform: rotate(-90deg); }
  .doc-category-head:hover .doc-category-title { color: var(--accent); }
  .doc-category-title { font-size: 12px; font-weight: 600; color: var(--muted); }
  .doc-category-count { font: 10px var(--mono); color: var(--faint); }
  .doc-category.is-collapsed .doc-list { display: none; }
  .doc-category .doc-row { padding-left: 26px; }
```

- [ ] **Step 2: Replace `renderDocs()` with the category-aware implementation**

Replace lines `827-880` with:

```js
  function renderDocs() {
    var groups = [];
    var groupMap = {};
    documents.forEach(function (doc) {
      var key = doc.tool || '';
      if (!groupMap[key]) {
        groupMap[key] = { name: docGroupName(doc), docs: [], hasCategory: false };
        groups.push(groupMap[key]);
      }
      groupMap[key].docs.push(doc);
      if (doc.category) groupMap[key].hasCategory = true;
    });

    var frag = document.createDocumentFragment();
    groups.forEach(function (group) {
      var section = document.createElement('div');
      section.className = 'doc-group';

      var head = document.createElement('button');
      head.type = 'button';
      head.className = 'doc-group-head';
      head.setAttribute('aria-expanded', 'true');
      var caret = document.createElement('span');
      caret.className = 'doc-group-caret';
      caret.setAttribute('aria-hidden', 'true');
      caret.textContent = '▾';
      var title = document.createElement('span');
      title.className = 'doc-group-title';
      title.textContent = group.name;
      var count = document.createElement('span');
      count.className = 'doc-group-count';
      count.textContent = group.docs.length + ' 篇';
      head.appendChild(caret);
      head.appendChild(title);
      head.appendChild(count);
      head.addEventListener('click', function () {
        var collapsed = section.classList.toggle('is-collapsed');
        head.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      });

      var body = document.createElement('div');
      body.className = 'doc-group-body';

      if (group.hasCategory) {
        var categories = [];
        var categoryMap = {};
        group.docs.forEach(function (doc) {
          var key = doc.category || '未分类';
          if (!categoryMap[key]) {
            categoryMap[key] = { name: key, docs: [] };
            categories.push(categoryMap[key]);
          }
          categoryMap[key].docs.push(doc);
        });
        categories.sort(function (a, b) {
          if (a.name === '未分类') return 1;
          if (b.name === '未分类') return -1;
          return 0;
        });

        categories.forEach(function (category) {
          var cat = document.createElement('div');
          cat.className = 'doc-category';

          var catHead = document.createElement('button');
          catHead.type = 'button';
          catHead.className = 'doc-category-head';
          catHead.setAttribute('aria-expanded', 'true');
          var catCaret = document.createElement('span');
          catCaret.className = 'doc-category-caret';
          catCaret.setAttribute('aria-hidden', 'true');
          catCaret.textContent = '▾';
          var catTitle = document.createElement('span');
          catTitle.className = 'doc-category-title';
          catTitle.textContent = category.name;
          var catCount = document.createElement('span');
          catCount.className = 'doc-category-count';
          catCount.textContent = category.docs.length + ' 篇';
          catHead.appendChild(catCaret);
          catHead.appendChild(catTitle);
          catHead.appendChild(catCount);
          catHead.addEventListener('click', function () {
            var collapsed = cat.classList.toggle('is-collapsed');
            catHead.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
          });

          var catList = document.createElement('div');
          catList.className = 'doc-list';
          category.docs.forEach(function (doc) { catList.appendChild(makeDocRow(doc)); });

          cat.appendChild(catHead);
          cat.appendChild(catList);
          body.appendChild(cat);
        });
      } else {
        var list = document.createElement('div');
        list.className = 'doc-list';
        group.docs.forEach(function (doc) { list.appendChild(makeDocRow(doc)); });
        body.appendChild(list);
      }

      section.appendChild(head);
      section.appendChild(body);
      frag.appendChild(section);
    });

    docsGrid.replaceChildren(frag);
    docsMeta.textContent = documents.length;
    docsTotal.textContent = documents.length + ' DOCS';
    navDocsCount.textContent = documents.length;
    docsEmpty.hidden = documents.length > 0;
  }
```

- [ ] **Step 3: Verify rendering in the browser**

Run:

```powershell
python -m http.server 4173
```

Open `http://localhost:4173/#/docs`.

Expected:
- 面试知识库分组下出现分类标题，如 `JavaScript`、`CSS`、`项目文档`。
- 其他工具分组仍为扁平文档列表，没有分类标题。
- 点击分类标题只折叠该分类；点击模块标题仍折叠整个模块。
- 点击任一知识文档能打开只读预览，正文顶部不显示 YAML。

- [ ] **Step 4: Commit**

```powershell
git add index.html
git commit -m "feat: support category grouping in docs center"
```

---

## Task 3: Hide face-note tool and redirect old link

**Files:**
- Modify: `registry.json:22-124`
- Modify: `index.html:882-899` (`render()`)
- Modify: `index.html:1034-1043` (`openTool()`)
- Delete: `tools/face-note/**`

**Interfaces:**
- Consumes: `registry` from `registry.json`, `findTool(id)` unchanged, `installed` array unchanged.
- Produces: `visibleTools` used only by `render()`; hidden face-note tool still discoverable by `findTool('face-note')` for `docGroupName()`.

- [ ] **Step 1: Mark face-note as hidden in registry**

In `registry.json`, inside the face-note tool object, replace:

```json
      "desc": "前端面试知识点查阅：15+ 技术领域、全文搜索、收藏夹，覆盖 JS、CSS、网络、框架与构建。",
```

with:

```json
      "desc": "已整合到文档中心，按分类阅读面试知识正文。",
      "hidden": true,
```

Then replace the entire `assets` array of that tool (lines `36-123`) with:

```json
      "assets": []
```

Keep `id`, `name`, `icon`, `entry`, `version`, `tags` and `recommended` unchanged.

- [ ] **Step 2: Filter hidden tools from the cards**

In `render()`, replace lines `882-899` with:

```js
  function render() {
    var visibleTools = registry.filter(function (tool) { return !tool.hidden; });
    var owned = installed
      .map(function (item) { return findTool(item.id); })
      .filter(function (tool) { return tool && !tool.hidden; });
    installedGrid.replaceChildren.apply(installedGrid, owned.map(makeCard));
    installedEmpty.hidden = owned.length > 0;
    installedCount.textContent = owned.length ? '（' + owned.length + '）' : '';
    installedMeta.textContent = owned.length;
    navInstalledCount.textContent = owned.length;

    var rest = visibleTools.filter(function (tool) {
      return !installed.some(function (item) { return item.id === tool.id; });
    });
    recommendGrid.replaceChildren.apply(recommendGrid, rest.map(makeCard));
    recommendMeta.textContent = rest.length;
    navRecommendCount.textContent = rest.length;
    toolTotal.textContent = visibleTools.length + ' TOOLS';
    loadError.hidden = true;
    renderDocs();
  }
```

- [ ] **Step 3: Redirect hidden tool routes**

In `openTool()`, replace:

```js
    if (!tool) { location.hash = ''; return; }
```

with:

```js
    if (!tool || tool.hidden) { location.hash = '#/docs'; return; }
```

- [ ] **Step 4: Delete the old tool directory**

Run:

```powershell
git rm -r tools/face-note
```

Expected: output lists deleted files under `tools/face-note/`.

- [ ] **Step 5: Validate registry and absence of old tool files**

Run:

```powershell
node -e "const r=JSON.parse(require('fs').readFileSync('registry.json','utf8'));const t=r.tools.find(x=>x.id==='face-note');if(!t||t.hidden!==true)throw new Error('face-note not hidden');console.log('face-note hidden ok')"
```

Expected: `face-note hidden ok`.

Run:

```powershell
if (Test-Path tools/face-note) { throw 'tools/face-note still exists' } else { 'tools/face-note removed' }
```

Expected: `tools/face-note removed`.

- [ ] **Step 6: Verify hiding and redirect in the browser**

Open `http://localhost:4173/` and `http://localhost:4173/#/docs`.

Expected:
- 首页“已安装”和“推荐工具”都不出现“面试知识库”卡片。
- `#/docs` 中面试知识库分组标题仍显示“面试知识库”，不是 `face-note`。
- 打开 `http://localhost:4173/#/tool/face-note` 会跳到文档中心。

- [ ] **Step 7: Commit**

```powershell
git add registry.json index.html
git commit -m "feat: retire face-note tool in favor of docs center"
```

---

## Task 4: Align documentation and run final verification

**Files:**
- Modify: `README.md:7-19`
- Modify: `README.md:27-34`
- Modify: `README.md:42-54`

**Interfaces:**
- Consumes: `registry.json` after Tasks 1 and 3; `index.html` after Tasks 2 and 3.
- Produces: README accurately describing the tool list, docs layout and optional `category` field.

- [ ] **Step 1: Update architecture tree**

Replace:

```text
├── docs/                   # 工具文档（Markdown）
└── tools/
    ├── markdown-onenote/   # 约 58 KB
    ├── face-note/          # 约 1.4 MB，首屏约 250 KB（Vue 3 + Vite 构建产物）
    ├── upload-lab/         # 约 65 KB（大文件上传实验室）
    └── study-desk/         # 约 102 KB（学习工作台，单文件）
```

with:

```text
├── docs/                   # 工具文档（Markdown）
│   └── tools/face-note/knowledge/  # 面试知识正文，按分类目录存放
└── tools/
    ├── markdown-onenote/   # 约 58 KB
    ├── upload-lab/         # 约 65 KB（大文件上传实验室）
    └── study-desk/         # 约 102 KB（学习工作台，单文件）
```

- [ ] **Step 2: Update current tools table**

Replace the table row:

```text
| 面试知识库 | 约 1.4 MB（首屏约 250 KB） | 前端面试知识点查阅：15+ 领域、全文搜索、收藏夹；正文按需加载，读过一次后空闲时预取全部 |
```

with:

```text
| 面试知识库 | — | 已整合到文档中心，按分类浏览 Markdown 正文；不再作为独立工具提供 |
```

- [ ] **Step 3: Update docs registration fields**

Replace:

```text
| `path` | 是 | 相对站点根路径，约定放在 `./docs/tools/<工具id>/` 下 |
```

with:

```text
| `path` | 是 | 相对站点根路径，约定放在 `./docs/tools/<工具id>/` 下 |
| `category` | 否 | 模块内分类；有值时文档中心显示「模块 → 分类 → 文档」，无值时归入「未分类」 |
```

Replace:

```text
新增文档：把 `.md` 放进 `docs/tools/<工具id>/`，在 `documents` 里登记即可。文档变多后同组内自动排成列表，无需改代码。
```

with:

```text
新增文档：把 `.md` 放进 `docs/tools/<工具id>/`，在 `documents` 里登记即可。需要分层时填写可选 `category`，文档中心会按分类分组；未填写的文档归入该模块的「未分类」。
```

- [ ] **Step 4: Run final repository checks**

Run:

```powershell
git status --short
```

Expected: only `README.md` is modified before the final commit.

Run:

```powershell
node -e "const fs=require('fs');const r=JSON.parse(fs.readFileSync('registry.json','utf8'));const fn=r.documents.filter(d=>d.tool==='face-note');if(!fn.length)throw new Error('no face-note docs');if(fn.some(d=>!d.category))throw new Error('missing category');console.log('face-note docs',fn.length,'all categorized')"
```

Expected: `face-note docs N all categorized`.

Run:

```powershell
node -e "const r=require('./registry.json');const ids=r.documents.map(d=>d.id);if(new Set(ids).size!==ids.length)throw new Error('duplicate document ids');console.log('document ids unique:',ids.length)"
```

Expected: `document ids unique: N`.

- [ ] **Step 5: Final browser acceptance**

Open `http://localhost:4173/#/docs` and verify all of the following:

- 面试知识库模块标题为“面试知识库”。
- 分类标题可见且顺序与 `documents` 登记顺序一致。
- 打开任意知识文档：无 front-matter、正文可读、预览器样式与现有文档一致。
- 切换不同文档时预览 iframe 被复用，列表页未预加载正文。
- 首页无独立面试知识库工具卡片。
- `#/tool/face-note` 重定向到 `#/docs`。

- [ ] **Step 6: Commit**

```powershell
git add README.md
git commit -m "docs: align readme with docs-centered interview knowledge"
```

---

## Self-Review

**1. Spec coverage**

| Spec section | Covered by |
| --- | --- |
| 5.1 数据模型与迁移 | Task 1, Task 3 Step 1 |
| 5.2 文档中心渲染 | Task 2 |
| 5.3 工具下架与旧入口 | Task 3 |
| 5.4 验证与已知限制 | Task 2 Step 3, Task 3 Step 5-6, Task 4 Step 4-5 |
| 后续专项：移除正文目录 | Explicitly out of scope; recorded in spec, no task |
| 预览器不改、懒加载保持 | Global Constraints and Task 4 Step 5 |

**2. Placeholder scan**

No `TBD`, `TODO`, “implement later”, “fill in details”, “add appropriate error handling”, “write tests for the above”, or “similar to Task N” remains.

**3. Type consistency**

- `documents[].category` is read in Task 2 and written in Task 1.
- `tools[].hidden` is written in Task 3 Step 1 and read in Task 3 Step 2-3.
- `visibleTools` is defined and used only inside `render()`.
- `findTool()` and `docGroupName()` signatures and behavior are unchanged.
- `openDoc()` and `makeDocRow()` are unchanged; preview URL contract remains `?view=preview&src=...`.
