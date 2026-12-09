# 学习工作台 · 技术实现文档

## 1. 背景与目标

这是一个个人学习工具，不做求职管理。它要解决的是「目标定了容易丢、每天学没学说不清、掌握了什么全凭感觉」三个问题。v1 只做一条闭环：**定目标 → 拆阶段与周任务 → 今日打卡 → 掌握度自评 → 周复盘**，把资料库、番茄钟、好友排行榜等放到后续版本。

参照 StudyCal 的阶段拆解、Duolingo 的轻量连击、Khan Academy 的掌握度思路和 GitHub 热力图的记录密度，但只采纳「能支撑个人复盘」的最小集合。

技术约束延续工具集约定：单文件 `tools/study-desk/index.html`，HTML/CSS/JS 全部内联，零依赖、零后端、零网络请求，安装后断网可用，数据只留在浏览器 localStorage。

## 2. 架构总览

页面内部按职责分层，但物理上只有一个文件：

| 层 | 位置 | 职责 |
| --- | --- | --- |
| 主题预置脚本 | `<head>` 内联 | CSS 解析前读本地主题偏好，避免亮/暗闪烁 |
| 样式层 | `<style>` | 主题 CSS token、五个视图的组件样式、375px 响应式 |
| 视图层 | `viewToday` / `viewPlan` / `viewMastery` / `viewReview` / `viewSettings` | 由 `render()` 按 hash 路由生成整块 HTML |
| 状态层 | `state` + `save()` / `saveNow()` | 单一状态对象，300ms 防抖写入 localStorage |
| 派生层 | `streakDays` / `weekStats` / `dailyTarget` 等 | 渲染时计算，不落库 |
| 图形层 | `ringSvg` / `radarSvg` / `heatmapHtml` / `rhythmHtml` | 手写 SVG 与 CSS Grid，无图表库 |
| 交互层 | click / change / input / submit 四类事件委托 | 统一处理动作，弹窗用 `<dialog>` |

数据流：

```
用户操作 → 事件委托(data-action) → 修改 state → save() 防抖写 localStorage
        → render() 重新生成当前视图 → 恢复滚动位置 / toast 反馈
```

持久化键为 `toolbox-study-desk-v1`，`schemaVersion: 3`（v2 起支持多目标，v3 起支持任务计时与跨天任务）。状态形状：

```js
{
  schemaVersion: 3,
  profile: { weeklyMinutesTarget, theme, createdAt, lastExportAt },
  goals: [{ id, topic, outcome, deadline, motivation, archived }],  // 最多 20 个
  activeGoalId,   // 当前在计划页操作的目标
  phases: [{ id, goalId, title, startDate, endDate, outcome }],     // 最多 60 个
  tasks: [{ id, goalId, phaseId, title, type, estimate, startDate, dueDate, status, doneAt, note,
            logs: [{ date, seconds, applied }], workedSeconds }],    // 最多 1000 个
  checkins: [{ date, minutes, taskIds, note }],
  skills: [{ id, name, current, target, evidence }],
  reviews: [{ weekStart, doneRate, checkinDays, minutes, blockers, nextFocus, updatedAt }],
  timer: { taskId, startedAt } | null   // 全局只允许一个计时中任务
}
```

多目标语义：目标可并行、可归档（`archived: true` 不参与今日任务、计划页默认视图和周复盘统计，`weekStats()` 按归档 id 集合过滤）。`activeGoalId` 只是"计划页当前查看哪个目标"，不是全局唯一进行中目标。导入 v1 数据（含单个 `goal` 字段）时自动迁移为 `goals: [goal]`，phases/tasks 的 `goalId` 缺失时回填为活跃目标，指向已删除目标的记录会被丢弃。

`reviewDraft` 与首次使用状态只存在于内存，不写入备份；未保存的复盘输入在切周或刷新后丢弃。

`normalizeState()` 对每个字段做类型兜底，所以外部导出的 JSON 即使缺字段也能安全渲染；`loadState()` 在解析失败时保留 `rawBackup`，设置页可导出原始文本人工抢救。

## 3. 关键实现

### 3.1 状态持久化：防抖写入 + 离开页面立即落盘

```js
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 300);
}
function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* 忽略隐私模式异常 */ }
}
window.addEventListener('pagehide', saveNow);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });
```

防抖避免连续输入时频繁序列化；`pagehide` 与页面隐藏时同步落盘，保证刷新/关标签页不丢最后一步操作。派生数据（连击、完成率、差距）一律不写进 state，避免多处修改后互相矛盾。

### 3.2 任务勾选与当日时长联动

勾选任务时把 `estimate` 计入当天 `checkin.minutes`，并记录 `taskIds` 用于判重和回退；取消勾选时从 `doneAt` 对应的日期扣回，记录为空则清理该 checkin。手动修正时长直接覆盖自动累计值。

```js
function toggleTaskDone(task) {
  if (task.status === 'done') {
    const date = task.doneAt || today();
    const c = getCheckin(date);
    if (c) {
      c.taskIds = (c.taskIds || []).filter(id => id !== task.id);
      c.minutes = Math.max(0, c.minutes - task.estimate);
      cleanupCheckin(date);
    }
    task.status = 'todo'; task.doneAt = null;
  } else {
    task.status = 'done'; task.doneAt = today();
    const c = ensureCheckin(today());
    if (!(c.taskIds || []).includes(task.id)) {
      c.taskIds = c.taskIds || []; c.taskIds.push(task.id); c.minutes += task.estimate;
    }
  }
  save(); render();
}

function removeTask(taskId) {
  const task = findTask(taskId);
  if (!task) return;
  if (task.status === 'done' && task.doneAt) {
    const c = getCheckin(task.doneAt);
    if (c) {
      c.taskIds = (c.taskIds || []).filter(id => id !== taskId);
      c.minutes = Math.max(0, c.minutes - task.estimate);
      cleanupCheckin(task.doneAt);
    }
  }
  state.checkins.forEach(c => { c.taskIds = (c.taskIds || []).filter(id => id !== taskId); });
  state.tasks = state.tasks.filter(t => t.id !== taskId);
}
```

`cleanupCheckin()` 在时长为 0、无笔记、无任务引用时删除记录；`streakDays()` 另要求 `minutes > 0`，避免 0 分钟记录虚增连击。删除任务或阶段统一走 `removeTask()` 回退时长并清理 `taskIds`。逾期任务顺延到今天，只改 `dueDate`，不碰 `doneAt`，历史日期仍是真实完成时间。

编辑沿用同一套弹窗：阶段编辑复用 `openPhaseDialog(phase)`，任务编辑用 `openTaskDialog(task)`。任务编辑可改标题、类型、预计时长、截止日和所属阶段；已完成任务改时长时，按差值同步修正 `doneAt` 当天 checkin 的 `minutes`，再走 `cleanupCheckin()`。把任务改到别的阶段时，`goalId` 跟随阶段的 `goalId`，保证不会出现跨目标引用。孤立任务（阶段被删）因此可以直接在计划页重新归属，不必删了重建。

### 3.3 任务计时与跨天拆分（v1.2）

今日与「计划」中的任务支持「开始 / 暂停 / 继续 / 结束」四态计时。设计约束是**同一时间只有一个任务在计时**：`state.timer = { taskId, startedAt }` 是全局唯一事实来源，开始新任务时先静默结算上一个，避免多个任务同时累计。

```js
function startTimer(task) {
  if (state.timer) pauseTimer(true);         // 先结算上一个，静默不打扰
  state.timer = { taskId: task.id, startedAt: Date.now() };
  save(); render();
}
```

暂停/结束时把 `startedAt → now` 交给 `addTaskSession()`，它按本地午夜把区间拆成若干段，分别累加到 `task.logs` 中对应日期，并同步当天 `checkin.minutes`：

```js
function splitByDay(startMs, endMs) {        // 跨天区间按本地午夜切段
  const chunks = [];
  let cur = startMs;
  while (cur < endMs) {
    const dayEnd = new Date(cur); dayEnd.setHours(24, 0, 0, 0);
    const stop = Math.min(dayEnd.getTime(), endMs);
    chunks.push({ date: fmtDate(new Date(cur)), seconds: Math.round((stop - cur) / 1000) });
    cur = stop;
  }
  return chunks;
}
```

打卡对账用 `applied` 记录「这条日志已经计入打卡的分钟数」，每次只补差值：

```js
const minutes = Math.floor(log.seconds / 60);
const delta = minutes - (log.applied || 0);
if (delta) { ensureCheckin(chunk.date).minutes += delta; log.applied = minutes; }
```

这样多次短暂暂停（如 50 秒 ×3）不会因每次各自取整而全被抹掉，也不会重复加分。结束任务时若已有计时记录，就不再按 `estimate` 追加打卡；没有计时记录时仍走原来的「勾选即加预计时长」。删除任务回退时长时，优先回退 `logs.applied` 之和，没有日志才回退 `estimate`。

两层兜底：启动恢复时若 `timer.startedAt` 距今超过 6 小时，视为忘记暂停，按 6 小时落盘并清空 timer；运行期间每秒刷新 `[data-live-elapsed]` 文本，只改文本不重渲染整页。

跨天任务：任务新增 `startDate`，与 `dueDate` 组成有效区间。今日页过滤条件是 `startDate <= today` 且未完成（已完成任务只在 `doneAt` 当天出现），所以一个持续 5 天的任务每天都会进今日，计时按天累计进 `logs`，不需要每天重建任务。计划视图改为「任务区间与本周重叠」筛选，跨周任务不会漏。创建入口有两处：计划页快速添加表单直接带「开始日期 / 截止日期」两个 date 输入；任务弹窗里也能改区间，并校验开始日期不晚于截止日。

### 3.4 派生指标：连击、周完成率、阶段倒计时

- `streakDays()`：从今天开始，今天没有有效时长则从昨天开始，向前逐日检查 `checkins` 中是否存在 `minutes > 0` 的记录；断签即停。不做扣分，只反映事实。
- `weekStats(ws)`：按 `dueDate` 把任务归到自然周（周一为起点），统计本周到期任务、完成数、跳过数与分钟数；完成率只在有任务时计算，0 任务返回 0。跨周任务不会被算到本周。
- `nextPhaseDeadline()`：取结束日期不早于今天且最近的阶段；用于今日页的「距阶段截止」提示。
- `dailyTarget()` = 每周目标 ÷ 7，供目标环、热力图色阶和节奏条共用。

### 3.5 手写 SVG：目标环、雷达、热力图

目标环用 `stroke-dasharray` 与 `stroke-dashoffset` 表达进度，不做动画依赖：

```js
function ringSvg(minutes, target) {
  const r = 60, c = 2 * Math.PI * r, pct = clamp(minutes / target, 0, 1);
  return '<div class="ring-wrap"><svg class="ring" viewBox="0 0 154 154" role="img" aria-label="今日目标完成 ' + Math.round(pct * 100) + '%">' +
    '<circle class="ring-track" cx="77" cy="77" r="' + r + '"/>' +
    '<circle class="ring-fill" cx="77" cy="77" r="' + r + '" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + (c * (1 - pct)).toFixed(1) + '" transform="rotate(-90 77 77)"/>' +
    '</svg><div class="ring-center"><strong>' + minutes + '</strong><span>/ ' + target + ' 分钟</span></div></div>';
}
```

雷达图把 1–5 分映射到半径，现状画实线填充、目标画虚线轮廓；同心多边形作刻度网格，标签在四个象限分别设置 `text-anchor` 防止出界。维度少于 3 时不渲染多边形，只显示列表。

热力图用 CSS Grid 画 4 周 × 7 天，`min` 为周一；每格按当天时长与 `dailyTarget()` 的比值落入 `heat-0` 到 `heat-4` 五档色阶，未来日期加 `is-future` 降透明度，今天加描边。星期行首与日期行尾由同一套 grid 生成，不需要绝对定位。周节奏条是 7 个竖直 bar，高度按 `minutes / max` 归一化，`max` 为 0 时给 1 避免除零。

### 3.6 周复盘 Markdown

`buildReviewMarkdown(ws)` 汇总本周（周一至周日）已完成任务，按类型分组输出；再附上每天记录、卡点、下周专注点。生成结果既是预览文本，也是「复制 Markdown」按钮的内容：

```js
function buildReviewMarkdown(ws) {
  const info = weekStats(ws), draft = ensureReviewDraft(ws), we = addDays(ws, 6);
  const lines = [
    '## ' + ws + ' ~ ' + we + ' 学习复盘',
    '',
    '- 任务完成：' + info.doneTasks.length + '/' + info.dueTasks.length + '（' + Math.round(info.rate * 100) + '%）',
    '- 打卡：' + info.checkinDays + ' 天，累计 ' + fmtHours(info.minutes) + '（目标 ' + fmtHours(state.profile.weeklyMinutesTarget) + '）',
    '- 输出任务：' + info.outputDone.length + ' 个',
    '- 新增记录：' + info.notes.length + ' 条',
    '- 最大卡点：' + (draft.blockers.trim() || '未填写'),
    '- 下周重点：' + (draft.nextFocus.filter(Boolean).join('；') || '未填写'),
    '',
    '### 本周记录'
  ];
  if (info.notes.length) info.notes.forEach(c => lines.push('- ' + c.date.slice(5) + '：' + c.note.trim()));
  else lines.push('- （暂无记录）');
  return lines.join('\n');
}
```

复制用 `navigator.clipboard.writeText()`，失败时回退 `textarea.select() + document.execCommand('copy')`；粘贴到 OneNote 后标题与列表结构保留。复盘草稿随输入实时更新预览，点「保存本周复盘」才写入 `reviews`。

### 3.7 路由、主题与事件委托

五个视图对应 `#/today`、`#/plan`、`#/mastery`、`#/review`、`#/settings`。`render()` 先保存当前视图的 `scrollTop`，替换 `#view.innerHTML` 后恢复；切换视图时滚到顶部。`hashchange` 只调用 `render()`，不重新拉数据。

主题优先级：工具内设置 `profile.theme` > 工具集 `toolbox.theme` > 系统偏好。`<head>` 中的预置脚本先设 `document.documentElement.dataset.theme`，运行时 `applyTheme()` 再同步，避免首屏闪一下错色。

所有按钮用 `data-action` / `data-tab` / `data-form` 标记，四类事件挂在 `#app` 上统一分发；只有输入类元素跳过 click 委托。弹窗用原生 `<dialog>` + `showModal()`，提交按钮 `value="ok"`、取消按钮带 `formnovalidate`，避免必填项拦住取消。

### 3.8 导入导出与版本边界

导出把整个 `state` 序列化为 Blob 下载，并记录 `lastExportAt`，设置页提示上次备份时间。导入先解析 JSON、再检查 `schemaVersion`：低于 1 拒绝，高于当前版本明确提示「文件版本高于当前工具，请升级后重试」，不尝试猜测新结构。确认后**整体覆盖**当前状态（不做合并），避免两份同 id 数据互相污染。

```js
const version = Math.round(num(data.schemaVersion, 1));
if (version > SCHEMA_VERSION) { toast('导入失败：文件版本高于当前工具，请升级后重试'); return; }
if (version < 1) { toast('导入失败：文件版本过低'); return; }
// 摘要弹窗确认 → state = normalizeState(data) → saveNow() → render()
```

## 4. 踩坑与取舍

1. **复盘翻周被重置**：`viewReview()` 每次渲染都调用 `ensureReviewDraft(mondayOf(today()))` 会把已切到的历史周改回本周。修复为 `ensureReviewDraft(reviewWeekStart || mondayOf(today()))`，让选中周成为唯一来源。
2. **日期不能用 `toISOString()`**：它按 UTC 转换，在东八区凌晨会把日期算到前一天。全工具统一用本地时间拼 `YYYY-MM-DD`，周一为一周起点。
3. **0 分钟记录的污染**：编辑当日时长到 0 时，checkin 可能因为备注或 `taskIds` 保留；`streakDays()` 因此只统计 `minutes > 0` 的日期，所有写入 checkin 的分支也都接 `cleanupCheckin()`。
4. **模板任务不落在今天**：三套模板的第一批任务分别排在第 2、5 天，首次进入「今日」会看到空状态和快速添加框，而不是硬塞一条任务。这是有意选择：今天该做什么由用户决定。
5. **每阶段必须有输出**：模板在每个阶段都放了 `output` 类型任务；若用户自己删掉，阶段卡会给出温和提示，不做阻断。
6. **导入选择覆盖而非合并**：个人工具没有多端同步场景，合并会带来 id 冲突和重复任务；覆盖配合导出备份更简单可预期。
7. **单文件体积**：当前约 112 KB。设计约定超过约 1500 行再拆 ES Module，并在 `registry.json` 的 `assets` 里补齐文件；现在拆反而增加缓存与发布复杂度。
8. **计时与「勾选即加预计时长」打架**：两种累计方式并存会重复计时。用 `task.logs` 是否非空区分：有真实计时就不再加 `estimate`，没有则保留旧行为；删除任务回退时同样优先回退 `logs.applied` 之和。
9. **忘记暂停导致跨夜虚增**：不做打断式提醒弹窗，改为启动时检查 `timer.startedAt`，超过 6 小时只按开始后的前 6 小时入账并清空 timer；宁可少记也不虚增，避免热力图与连击失真。
10. **多次短暂暂停取整丢失**：每次都 `floor(秒/60)` 写打卡会让 50 秒的片段全部归零。改为在 `logs` 里保存 `applied`（已计入的分钟），只补 `floor(total/60) - applied` 的差值，累计不丢也不重复。
11. **新增字段被 normalizeState 吃掉**：`normalizeState()` 按字段白名单重建对象，新增 `startDate`/`logs`/`workedSeconds` 时漏了这几行，表现是内存里正常、刷新后跨天任务退回单天且已计时清零。教训：加字段要同时改三处——`tTask`/建任务入口、`normalizeState` 的读入口、渲染时的派生计算。

## 5. 面试可讲点

1. **问题：无后端、无框架，怎么保证状态一致？** 方案：单一 `state` 对象 + 事件委托修改 + 派生数据渲染时计算，不落库；取舍是无法多端同步，换来零依赖与离线可用。
2. **问题：任务勾选和手动填时长冲突怎么办？** 方案：自动累加记入 `taskIds` 用于回退，手动修正直接覆盖 `minutes` 作为最终值；删除任务/阶段统一走 `removeTask()` 同步扣回时长；取舍是手动修正后取消勾选可能扣出负数，用 `Math.max(0, ...)` 兜底。
3. **问题：连击和完成率为什么不算完存起来？** 方案：它们是时间的函数，存下来会在跨天、跨周、改目标后失效；渲染时算，代价是每次 render 多几次线性扫描，数据量（几十到几百条）下可忽略。
4. **问题：手写 SVG 和用图表库怎么选？** 方案：只画目标环、雷达、热力图、节奏条四种，图形规则固定，手写 SVG 约 100 行且无网络请求；取舍是没有复杂交互（缩放、tooltip），但本场景不需要。
5. **问题：localStorage 数据丢了怎么办？** 方案：首版就做 JSON 导出/导入，解析失败保留 `rawBackup`，设置页提示上次导出时间；取舍是不做云同步，隐私换恢复成本。
6. **问题：主题如何避免首屏闪烁？** 方案：`<head>` 内联脚本在 CSS 解析前读偏好并设 `data-theme`；取舍是这段代码必须重复一小份读取逻辑，但比引入外部脚本更可靠。
7. **问题：为什么计时状态只存 `{ taskId, startedAt }`？** 方案：时间差由 `Date.now()` 实时算，刷新页面能把进行中的计时接上，不需要每秒落库；代价是关闭应用期间也会被算进区间，因此启动时加了 6 小时封顶——超过就只按前 6 小时入账并清空计时，避免忘停一晚记成 8 小时。

## 6. 验证记录

本地用 `python -m http.server` 起静态服务，通过 Playwright 做了端到端验证（41 项基础断言全部通过，无控制台报错）：

- 功能组 26 项：首次模板选择、任务勾选联动时长与目标环、今日记录持久化、计划视图筛选与快速添加、六维雷达与添加维度、复盘翻周与 Markdown 联动、主题切换与 JSON 导出、每周目标写入 localStorage、逾期顺延、JSON 导入覆盖、375px 无横向滚动、刷新后数据保留。
- 发布与边界组 15 项：注册表条目与首页卡片、安装后写入工具缓存、断网直接打开工具、导出→清空→导入数据完全一致、清空后可从首次使用页导入恢复、高/低版本 JSON 明确拒绝、断签连击计算、0 任务空状态、阶段缺少输出任务时提示。
- 回归复测：删除已完成任务后 `minutes` 从 30 回退到 0、`taskIds` 清空；阶段删除同样回退；0 分钟记录不再计入连击；动态 `data-id` 统一走 `esc()`。

发布登记已同步：`registry.json` 新增工具与文档条目，`sw.js` 版本升到 `v1.6.1`，`README.md` 工具表、文档表和体积说明已更新。

### v1.2 补充验证（2026-12-09）

本地 `python -m http.server` + 浏览器实测：

- 计划页建目标与阶段 → 今日页快速添加任务 → 任务行出现「开始」，点击后按钮切为「暂停」、状态显示「计时中」、行内数字逐秒递增（截图确认到达 `00:00:05`）。
- 点击「暂停」后计时停止，按钮切为「继续 / 结束」；点「结束」后任务转为已完成并保留「已计时」文案。
- 不足 60 秒的会话按分钟取整后为 0 分钟，不写入打卡——这是 `Math.floor(seconds / 60)` 的预期行为，累计满 1 分钟才落打卡。
- 刷新页面验证：计时中按 F5，任务仍为「计时中」，数字接着从 13 秒继续涨而不归零，说明 `timer` 恢复分支正常；点「暂停」后按钮变「继续」。
- 跨天任务验证（修 normalizeState 后）：计划页快速添加填开始日期 `2026-12-06`、截止 `2026-12-11`，任务行显示 `第 4/6 天`；今日页同样显示 `第 4/6 天`；按 F5 刷新后仍为 `第 4/6 天`，未退回单天。
- 启动兜底分支（`now - startedAt > 6 小时` 时按 6 小时入账并清空 timer）为纯函数逻辑，未在浏览器构造「关闭 6 小时以上」的场景，靠代码审阅保证。
- 内联脚本 `node --check` 通过；跨天拆分与 `applied` 增量对账为纯函数逻辑，未在浏览器构造跨午夜场景，靠代码审阅与设计文档约束保证。

文档中心同步验证：新增的 `Architecture`（4 篇）与 `面经`（1 篇）分组正常显示，点击「系统设计：机器人可视化控制台怎么答」能渲染正文标题、表格与架构图段落。

版本登记：`registry.json` 的 `study-desk` 升到 `1.2.1`、体积 `约 112 KB`，`sw.js` 的 `VERSION` 升到 `v2.2.1`（1.2.0 为新增功能走 minor，1.2.1 修 normalizeState 丢字段走 patch）。
