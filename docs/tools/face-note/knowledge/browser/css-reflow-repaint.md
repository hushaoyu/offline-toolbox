# CSS 重排（Reflow）与重绘（Repaint）深度解析

> **本文目标**：深入理解浏览器渲染流水线中重排和重绘的原理、触发条件、性能影响，以及在实际开发中的优化策略和最佳实践。  
> **面试定位**：前端性能优化面试核心考点，考察对浏览器渲染机制的理解深度和工程实践能力。

---

## 一、从问题出发：为什么重排和重绘会影响性能？

### 1.1 性能问题场景

```javascript
// 场景：频繁操作 DOM 的动画
// 每秒更新 60 次元素位置

function animate(element) {
  let left = 0;
  const interval = setInterval(() => {
    element.style.left = `${left}px`;  // 触发重排 + 重绘
    left += 1;
    if (left > 100) clearInterval(interval);
  }, 16); // 约 60fps
}

// 问题：
// - 每次更新 left 属性都会触发重排
// - 重排需要重新计算布局，消耗大量 CPU
// - 导致动画卡顿，帧率下降
// - 用户体验差
```

### 1.2 性能影响分析

```javascript
// 重排和重绘的性能消耗：

// 操作类型 | 性能消耗 | 影响范围
// --------|---------|--------
// 重排     | 高      | 整个渲染树
// 重绘     | 中      | 单个或多个元素
// 合成     | 低      | 单个图层

// 重排的代价：
// 1. 重新计算所有元素的几何信息（宽度、高度、位置）
// 2. 更新渲染树
// 3. 触发重绘
// 4. 触发合成

// 重绘的代价：
// 1. 将元素的视觉属性绘制到屏幕
// 2. 不影响布局

// 合成的代价：
// 1. 合并多个图层
// 2. 由 GPU 处理，速度快
```

---

## 二、渲染流水线全貌：从 HTML 到屏幕

### 2.1 完整渲染流程

```javascript
// 浏览器渲染流水线：

// 步骤 1：解析 HTML → DOM 树
// HTML 解析器将 HTML 文本解析为 DOM 节点
// 遇到 <script> 标签会暂停解析

// 步骤 2：解析 CSS → CSSOM 树
// CSS 解析器将 CSS 规则解析为 CSSOM（CSS 对象模型）
// CSSOM 包含所有样式规则和计算后的样式

// 步骤 3：合并 DOM + CSSOM → Render Tree（渲染树）
// 渲染树只包含可见元素
// 排除 display: none 的元素
// 每个节点包含计算后的样式

// 步骤 4：布局（Layout / Reflow）
// 计算每个元素的几何信息：
// - 宽度、高度
// - 位置（x, y 坐标）
// - 边距、内边距、边框
// - 行高、字体大小

// 步骤 5：绘制（Paint）
// 将元素的视觉属性绘制到屏幕上：
// - 颜色、背景色、背景图片
// - 文字、图标
// - 阴影、边框
// - 渐变、透明度

// 步骤 6：合成（Composite）
// 将绘制的图层合成最终图像：
// - 处理透明度和混合模式
// - 处理变换（transform）
// - 合并多个图层
// - 输出到屏幕

// 关键规律：
// - 重排必定触发重绘和合成
// - 重绘不一定触发重排，但必定触发合成
// - 合成只影响单个图层，不触发重排和重绘
```

### 2.2 渲染流水线可视化

<svg viewBox="0 0 840 320" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="浏览器渲染流水线流程图" style="width:100%;max-width:840px;height:auto;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">
  <defs>
    <marker id="arrGray" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#666"/></marker>
    <marker id="arrRed" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#d9534f"/></marker>
    <marker id="arrOrange" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#f0ad4e"/></marker>
    <marker id="arrGreen" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#4caf50"/></marker>
  </defs>
  <rect x="160" y="18" width="180" height="64" rx="8" fill="#fdecec" stroke="#d9534f" stroke-dasharray="4 3"/>
  <text x="250" y="38" text-anchor="middle" font-size="13" font-weight="bold" fill="#c9302c">改布局属性</text>
  <text x="250" y="56" text-anchor="middle" font-size="11" fill="#a94442">width / height / display</text>
  <text x="250" y="74" text-anchor="middle" font-size="11" fill="#a94442">走完全程：重排→重绘→合成</text>
  <line x1="250" y1="82" x2="250" y2="146" stroke="#d9534f" stroke-width="1.5" stroke-dasharray="4 3" marker-end="url(#arrRed)"/>
  <rect x="368" y="18" width="180" height="64" rx="8" fill="#fff4e5" stroke="#f0ad4e" stroke-dasharray="4 3"/>
  <text x="458" y="38" text-anchor="middle" font-size="13" font-weight="bold" fill="#c77c11">改视觉属性</text>
  <text x="458" y="56" text-anchor="middle" font-size="11" fill="#8a6d3b">color / box-shadow</text>
  <text x="458" y="74" text-anchor="middle" font-size="11" fill="#8a6d3b">跳过 Layout：重绘→合成</text>
  <line x1="450" y1="82" x2="450" y2="146" stroke="#f0ad4e" stroke-width="1.5" stroke-dasharray="4 3" marker-end="url(#arrOrange)"/>
  <rect x="576" y="18" width="180" height="64" rx="8" fill="#e9f7ec" stroke="#4caf50" stroke-dasharray="4 3"/>
  <text x="666" y="38" text-anchor="middle" font-size="13" font-weight="bold" fill="#2e7d32">改合成属性</text>
  <text x="666" y="56" text-anchor="middle" font-size="11" fill="#33691e">transform / opacity</text>
  <text x="666" y="74" text-anchor="middle" font-size="11" fill="#33691e">跳过重排重绘：仅合成</text>
  <line x1="650" y1="82" x2="650" y2="146" stroke="#4caf50" stroke-width="1.5" stroke-dasharray="4 3" marker-end="url(#arrGreen)"/>
  <rect x="20" y="150" width="120" height="60" rx="8" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="80" y="175" text-anchor="middle" font-size="14" font-weight="bold" fill="#34495e">渲染树</text>
  <text x="80" y="196" text-anchor="middle" font-size="11" fill="#5a7fb5">Render Tree</text>
  <line x1="140" y1="180" x2="166" y2="180" stroke="#666" stroke-width="2" marker-end="url(#arrGray)"/>
  <rect x="170" y="150" width="160" height="60" rx="8" fill="#fdecec" stroke="#d9534f" stroke-width="2"/>
  <text x="250" y="175" text-anchor="middle" font-size="14" font-weight="bold" fill="#c9302c">① Layout 布局</text>
  <text x="250" y="196" text-anchor="middle" font-size="11" fill="#a94442">重排 Reflow</text>
  <line x1="330" y1="180" x2="356" y2="180" stroke="#666" stroke-width="2" marker-end="url(#arrGray)"/>
  <rect x="360" y="150" width="160" height="60" rx="8" fill="#fff4e5" stroke="#f0ad4e" stroke-width="2"/>
  <text x="440" y="175" text-anchor="middle" font-size="14" font-weight="bold" fill="#c77c11">② Paint 绘制</text>
  <text x="440" y="196" text-anchor="middle" font-size="11" fill="#8a6d3b">重绘 Repaint</text>
  <line x1="520" y1="180" x2="546" y2="180" stroke="#666" stroke-width="2" marker-end="url(#arrGray)"/>
  <rect x="550" y="150" width="170" height="60" rx="8" fill="#e9f7ec" stroke="#4caf50" stroke-width="2"/>
  <text x="635" y="175" text-anchor="middle" font-size="14" font-weight="bold" fill="#2e7d32">③ Composite 合成</text>
  <text x="635" y="196" text-anchor="middle" font-size="11" fill="#33691e">合成 Composite</text>
  <line x1="720" y1="180" x2="746" y2="180" stroke="#666" stroke-width="2" marker-end="url(#arrGray)"/>
  <rect x="750" y="152" width="70" height="56" rx="10" fill="#f5f5f5" stroke="#888"/>
  <text x="785" y="184" text-anchor="middle" font-size="13" fill="#555">屏幕</text>
  <text x="250" y="238" text-anchor="middle" font-size="12" font-weight="bold" fill="#d9534f">代价：最高</text>
  <text x="440" y="238" text-anchor="middle" font-size="12" font-weight="bold" fill="#e38d1c">代价：中等</text>
  <text x="635" y="238" text-anchor="middle" font-size="12" font-weight="bold" fill="#2e7d32">代价：最低</text>
  <text x="250" y="258" text-anchor="middle" font-size="11" fill="#777">重新计算几何信息，可能波及整棵渲染树</text>
  <text x="440" y="258" text-anchor="middle" font-size="11" fill="#777">重新生成绘制指令，不影响布局</text>
  <text x="635" y="258" text-anchor="middle" font-size="11" fill="#777">GPU 合并图层，输出最终图像</text>
  <text x="420" y="298" text-anchor="middle" font-size="12" fill="#555">关键规律：重排必定触发重绘和合成 · 重绘必定触发合成 · 合成独立完成，不触发重排和重绘</text>
</svg>

**看图要点**：三条虚线表示不同类型的修改在流水线中的「入口」——改布局属性从 ① 进入，走完全程；改视觉属性直接落到 ②，跳过重排；改合成属性只落到 ③，重排重绘全部跳过。这也是动画优化「用 `transform` 代替 `left/top`」的根本原因。

```javascript
// 时间线：
// HTML 解析: 0-100ms
// CSS 解析: 50-150ms（与 HTML 并行）
// 渲染树构建: 100-200ms
// 布局: 150-250ms
// 绘制: 200-300ms
// 合成: 250-350ms
```

---

## 三、重排（Reflow/Layout）：计算几何信息

### 3.1 重排的原理

```javascript
// 重排原理：

// 重排是浏览器重新计算元素几何信息的过程。
// 当元素的布局相关属性发生变化时，浏览器需要：

// 1. 标记受影响的元素
//    - 直接修改的元素
//    - 子元素（继承布局变化）
//    - 兄弟元素（位置可能变化）
//    - 父元素（布局可能变化）

// 2. 重新计算几何信息
//    - 宽度、高度
//    - 位置（top, left, right, bottom）
//    - 边距（margin）、内边距（padding）
//    - 边框（border）
//    - 行高（line-height）、字体大小（font-size）

// 3. 更新渲染树
//    - 更新节点的布局信息
//    - 标记需要重绘的节点

// 4. 触发重绘和合成
//    - 将更新后的样式绘制到屏幕
```

### 3.2 重排的触发条件

```javascript
// 触发重排的操作：

// 1. 尺寸变更
element.style.width = '100px';      // ✅ 触发重排
element.style.height = '200px';     // ✅ 触发重排
element.style.padding = '10px';     // ✅ 触发重排
element.style.margin = '20px';      // ✅ 触发重排
element.style.borderWidth = '2px';  // ✅ 触发重排

// 2. 位置变更
element.style.top = '10px';         // ✅ 触发重排
element.style.left = '20px';        // ✅ 触发重排
element.style.position = 'absolute'; // ✅ 触发重排
element.style.float = 'left';       // ✅ 触发重排

// 3. 内容变更
element.textContent = '新内容';     // ✅ 触发重排（可能改变尺寸）
element.style.fontSize = '16px';    // ✅ 触发重排（改变文字尺寸）
element.appendChild(child);         // ✅ 触发重排（添加子元素）
element.removeChild(child);         // ✅ 触发重排（移除子元素）

// 4. 显示/隐藏
element.style.display = 'none';     // ✅ 触发重排（元素脱离文档流）
element.style.display = 'block';    // ✅ 触发重排（元素重新进入文档流）

// 5. 窗口变化
window.resize();                    // ✅ 触发重排（视口尺寸变化）

// 6. 强制同步布局（读取布局属性）
const width = element.offsetWidth;  // ✅ 触发重排（强制浏览器计算布局）
const height = element.offsetHeight; // ✅ 触发重排
const top = element.offsetTop;      // ✅ 触发重排
const left = element.offsetLeft;    // ✅ 触发重排
const scrollTop = element.scrollTop; // ✅ 触发重排
const clientWidth = element.clientWidth; // ✅ 触发重排
const computedStyle = getComputedStyle(element); // ✅ 触发重排
```

### 3.3 重排的范围

```javascript
// 重排范围：

// 1. 局部重排（最小范围）
//    只影响元素本身和其子元素
//    示例：修改不影响其他元素位置的属性
element.style.width = '100px';

// 2. 全局重排（最大范围）
//    影响整个渲染树
//    示例：修改 body 或根元素的布局
document.body.style.width = '80%';

// 3. 重排传播
//    修改一个元素可能触发连锁反应
//    示例：在列表开头添加元素，所有后续元素位置都变化

// 重排范围示例：
// <div class="container">
//   <div class="item">Item 1</div>
//   <div class="item">Item 2</div>
//   <div class="item">Item 3</div>
// </div>

// 修改第一个 item 的高度：
// - 第一个 item：重排
// - 第二个 item：重排（位置变化）
// - 第三个 item：重排（位置变化）
// - container：重排（高度变化）
```

---

## 四、重绘（Repaint）：绘制视觉属性

### 4.1 重绘的原理

```javascript
// 重绘原理：

// 重绘是浏览器将元素的视觉属性绘制到屏幕的过程。
// 当元素的样式属性发生变化但不影响布局时，浏览器只需要：

// 1. 标记需要重绘的元素
//    - 直接修改的元素
//    - 受影响的子元素（如继承颜色）

// 2. 绘制视觉属性
//    - 颜色（color）
//    - 背景色（background-color）
//    - 背景图片（background-image）
//    - 阴影（box-shadow、text-shadow）
//    - 轮廓（outline）
//    - 透明度（opacity）
//    - 圆角（border-radius）

// 3. 触发合成
//    - 合并图层到屏幕

// 重绘不重新计算布局，性能消耗比重排低。
```

### 4.2 只触发重绘的属性

```javascript
// 只触发重绘的操作：

// 1. 颜色相关
element.style.color = 'red';          // ✅ 只重绘
element.style.backgroundColor = 'blue'; // ✅ 只重绘
element.style.borderColor = 'green';   // ✅ 只重绘

// 2. 背景相关
element.style.backgroundImage = 'url(image.png)'; // ✅ 只重绘
element.style.backgroundPosition = 'center';      // ✅ 只重绘
element.style.backgroundRepeat = 'no-repeat';     // ✅ 只重绘

// 3. 文字相关
element.style.textShadow = '1px 1px 1px black';  // ✅ 只重绘
element.style.fontStyle = 'italic';               // ✅ 只重绘（不影响布局）

// 4. 装饰相关
element.style.outline = '1px solid red';          // ✅ 只重绘
element.style.borderRadius = '5px';               // ✅ 只重绘
element.style.boxShadow = '1px 1px 5px black';   // ✅ 只重绘

// 5. 透明度
element.style.opacity = '0.5';                    // ✅ 只重绘（现代浏览器优化为合成）
```

### 4.3 重绘与重排的关系

```javascript
// 重绘与重排的关系：

// 重排必定触发重绘：
// 修改布局属性 → 重排 → 重绘 → 合成

// 重绘不一定触发重排：
// 修改非布局属性 → 重绘 → 合成

// 合成不触发重排和重绘：
// 修改 transform/opacity → 合成

// 示例：
// 修改 width（布局属性）：
// 重排 → 重绘 → 合成

// 修改 color（非布局属性）：
// 重绘 → 合成

// 修改 transform（合成属性）：
// 合成
```

<svg viewBox="0 0 840 470" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="重排重绘判断流程图" style="width:100%;max-width:840px;height:auto;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">
  <defs>
    <marker id="dtGray" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#666"/></marker>
  </defs>
  <rect x="275" y="20" width="170" height="36" rx="18" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="360" y="43" text-anchor="middle" font-size="13" font-weight="bold" fill="#34495e">修改一条 CSS 属性</text>
  <path d="M360 56 V72 H190 V96" fill="none" stroke="#666" stroke-width="1.5" marker-end="url(#dtGray)"/>
  <path d="M360 56 V72 H530 V96" fill="none" stroke="#666" stroke-width="1.5" marker-end="url(#dtGray)"/>
  <rect x="115" y="100" width="150" height="48" rx="10" fill="#f0f3f8" stroke="#7a8ba6"/>
  <text x="190" y="129" text-anchor="middle" font-size="13" fill="#3a4a63">影响布局？</text>
  <rect x="455" y="100" width="150" height="48" rx="10" fill="#f0f3f8" stroke="#7a8ba6"/>
  <text x="530" y="129" text-anchor="middle" font-size="13" fill="#3a4a63">是合成属性？</text>
  <text x="202" y="180" font-size="12" fill="#555">是</text>
  <line x1="190" y1="148" x2="190" y2="192" stroke="#666" stroke-width="1.5" marker-end="url(#dtGray)"/>
  <rect x="115" y="196" width="150" height="44" rx="8" fill="#fdecec" stroke="#d9534f" stroke-width="2"/>
  <text x="190" y="223" text-anchor="middle" font-size="13" font-weight="bold" fill="#c9302c">Layout 重排</text>
  <line x1="190" y1="240" x2="190" y2="258" stroke="#666" stroke-width="1.5" marker-end="url(#dtGray)"/>
  <rect x="115" y="262" width="150" height="44" rx="8" fill="#fff4e5" stroke="#f0ad4e" stroke-width="2"/>
  <text x="190" y="289" text-anchor="middle" font-size="13" font-weight="bold" fill="#c77c11">Paint 重绘</text>
  <line x1="190" y1="306" x2="190" y2="324" stroke="#666" stroke-width="1.5" marker-end="url(#dtGray)"/>
  <rect x="115" y="328" width="150" height="44" rx="8" fill="#e9f7ec" stroke="#4caf50" stroke-width="2"/>
  <text x="190" y="355" text-anchor="middle" font-size="13" font-weight="bold" fill="#2e7d32">Composite 合成</text>
  <line x1="190" y1="372" x2="190" y2="390" stroke="#666" stroke-width="1.5" marker-end="url(#dtGray)"/>
  <rect x="155" y="394" width="70" height="32" rx="16" fill="#f5f5f5" stroke="#888"/>
  <text x="190" y="414" text-anchor="middle" font-size="12" fill="#555">屏幕</text>
  <text x="542" y="180" font-size="12" fill="#555">否</text>
  <line x1="530" y1="148" x2="530" y2="192" stroke="#666" stroke-width="1.5" marker-end="url(#dtGray)"/>
  <rect x="455" y="196" width="150" height="44" rx="8" fill="#fff4e5" stroke="#f0ad4e" stroke-width="2"/>
  <text x="530" y="223" text-anchor="middle" font-size="13" font-weight="bold" fill="#c77c11">Paint 重绘</text>
  <line x1="530" y1="240" x2="530" y2="258" stroke="#666" stroke-width="1.5" marker-end="url(#dtGray)"/>
  <rect x="455" y="262" width="150" height="44" rx="8" fill="#e9f7ec" stroke="#4caf50" stroke-width="2"/>
  <text x="530" y="289" text-anchor="middle" font-size="13" font-weight="bold" fill="#2e7d32">Composite 合成</text>
  <line x1="530" y1="306" x2="530" y2="324" stroke="#666" stroke-width="1.5" marker-end="url(#dtGray)"/>
  <rect x="495" y="328" width="70" height="32" rx="16" fill="#f5f5f5" stroke="#888"/>
  <text x="530" y="348" text-anchor="middle" font-size="12" fill="#555">屏幕</text>
  <text x="648" y="116" font-size="12" fill="#555">是</text>
  <path d="M605 124 H703 V192" fill="none" stroke="#666" stroke-width="1.5" marker-end="url(#dtGray)"/>
  <rect x="633" y="196" width="140" height="44" rx="8" fill="#e9f7ec" stroke="#4caf50" stroke-width="2"/>
  <text x="703" y="223" text-anchor="middle" font-size="13" font-weight="bold" fill="#2e7d32">Composite 合成</text>
  <line x1="703" y1="240" x2="703" y2="258" stroke="#666" stroke-width="1.5" marker-end="url(#dtGray)"/>
  <rect x="668" y="262" width="70" height="32" rx="16" fill="#f5f5f5" stroke="#888"/>
  <text x="703" y="282" text-anchor="middle" font-size="12" fill="#555">屏幕</text>
  <text x="420" y="455" text-anchor="middle" font-size="12" fill="#555">判断顺序：先看是否影响布局，再看是否属于合成属性——决定走哪条路径、跳过哪些阶段</text>
</svg>

**看图要点**：这是面试中最常被追问的「判断链」——`width` 这类布局属性走最左最长路径（代价最高）；`color` 这类视觉属性在第一个判断就被分到中间路径；`transform` 这类合成属性直接走最短路径，重排重绘全部跳过。

---

## 五、合成（Composite）：合并图层

### 5.1 合成的原理

```javascript
// 合成原理：

// 合成是浏览器将多个图层合并为最终图像的过程。
// 现代浏览器使用 GPU 加速合成，提升性能。

// 图层的概念：
// - 浏览器将页面划分为多个图层
// - 每个图层独立绘制和合成
// - 图层变化只影响该图层，不影响其他图层

// 合成的优势：
// 1. GPU 加速：合成由 GPU 处理，速度快
// 2. 独立更新：单个图层变化不影响其他图层
// 3. 硬件加速：利用 GPU 的并行处理能力

// 触发合成的属性：
// - transform（变换）
// - opacity（透明度）
// - will-change（提示浏览器优化）
// - filter（滤镜）
```

### 5.2 GPU 加速合成

```javascript
// GPU 加速合成：

// CSS transform 和 opacity 由合成线程处理，不阻塞主线程。

// 示例：使用 transform 实现动画
.element {
  transition: transform 0.3s ease;
}

.element:hover {
  transform: translateX(100px); // ✅ GPU 合成，不触发重排
}

// 对比：使用 left 实现动画
.element {
  transition: left 0.3s ease;
}

.element:hover {
  left: 100px; // ❌ 触发重排，性能差
}

// transform 的优势：
// 1. 不修改布局，不触发重排
// 2. 由 GPU 处理，速度快
// 3. 支持硬件加速（3D 变换）

// 常用 transform 方法：
// - translate()：平移
// - scale()：缩放
// - rotate()：旋转
// - skew()：倾斜
// - matrix()：矩阵变换
```

### 5.3 will-change 优化

```javascript
// will-change 优化：

// will-change 告诉浏览器该元素将要发生变化，提前优化。

// 示例：
.element {
  will-change: transform; // 告诉浏览器 transform 将要变化
}

// will-change 的作用：
// 1. 提前将元素提升为独立图层
// 2. 预分配 GPU 资源
// 3. 避免突然的性能下降

// 使用注意：
// - 不要过度使用，会占用大量 GPU 内存
// - 只对确实会变化的元素使用
// - 可以在动画开始前设置，动画结束后移除

// 示例：动态设置 will-change
function animate(element) {
  element.style.willChange = 'transform'; // 动画前设置
  
  requestAnimationFrame(() => {
    element.style.transform = 'translateX(100px)'; // 执行动画
  });
  
  // 动画结束后移除
  setTimeout(() => {
    element.style.willChange = 'auto';
  }, 300);
}
```

---

## 六、触发场景：哪些操作会触发重排/重绘？

### 6.1 触发场景汇总

```javascript
// 触发重排的操作：
const reflowTriggers = [
  // 尺寸变更
  'width', 'height', 'padding', 'margin', 'border-width',
  // 位置变更
  'top', 'left', 'right', 'bottom', 'position', 'float',
  // 内容变更
  'textContent', 'font-size', 'line-height', 'font-family',
  // DOM 操作
  'appendChild', 'removeChild', 'insertBefore',
  // 显示/隐藏
  'display',
  // 窗口变化
  'resize',
  // 强制布局
  'offsetWidth', 'offsetHeight', 'offsetTop', 'offsetLeft',
  'scrollWidth', 'scrollHeight', 'scrollTop', 'scrollLeft',
  'clientWidth', 'clientHeight', 'clientTop', 'clientLeft',
  'getComputedStyle'
];

// 只触发重绘的操作：
const repaintTriggers = [
  // 颜色
  'color', 'background-color', 'border-color',
  // 背景
  'background-image', 'background-position', 'background-repeat',
  // 文字装饰
  'text-shadow', 'font-style', 'font-weight',
  // 装饰
  'outline', 'border-radius', 'box-shadow',
  // 透明度
  'opacity'
];

// 只触发合成的操作：
const compositeTriggers = [
  'transform', 'opacity', 'will-change', 'filter'
];
```

### 6.2 常见误区

```javascript
// 常见误区：

// 误区 1：认为 visibility: hidden 触发重排
// 实际：visibility: hidden 只触发重绘，不触发重排
// 元素仍占据布局空间
element.style.visibility = 'hidden'; // ✅ 只重绘

// 误区 2：认为 display: none 和 visibility: hidden 效果相同
// 实际：display: none 触发重排，visibility: hidden 只触发重绘
element.style.display = 'none';     // ✅ 触发重排
element.style.visibility = 'hidden'; // ✅ 只触发重绘

// 误区 3：认为 opacity 总是触发合成
// 实际：现代浏览器优化 opacity 为合成，但旧浏览器可能触发重绘
element.style.opacity = '0.5';      // ✅ 现代浏览器：合成，旧浏览器：重绘

// 误区 4：认为 CSS transitions 总是硬件加速
// 实际：只有 transform 和 opacity 的 transition 由 GPU 处理
// 其他属性的 transition 仍触发重排
.element {
  transition: width 0.3s; // ❌ 触发重排
  transition: transform 0.3s; // ✅ GPU 合成
}
```

---

## 七、浏览器优化机制：渲染队列

### 7.1 渲染队列原理

```javascript
// 渲染队列原理：

// 浏览器将多次 DOM 修改合并为一次重排/重绘，优化性能。

// 示例：浏览器合并多次修改
element.style.left = '10px';      // 放入渲染队列
element.style.top = '20px';       // 放入渲染队列
element.style.width = '100px';    // 放入渲染队列

// 浏览器在适当时机一次性处理所有修改
// 只触发一次重排

// 渲染队列刷新时机：
// 1. 下一个动画帧（requestAnimationFrame）
// 2. JavaScript 执行完毕（同步代码执行完）
// 3. 读取布局属性（强制同步布局）
// 4. 浏览器空闲时
```

### 7.2 强制同步布局（Layout Thrashing）

```javascript
// 强制同步布局：

// 读取布局属性会立即刷新渲染队列，导致多次重排。

// ❌ 错误：读写交错
element.style.left = '10px';
const w = element.offsetWidth;    // 🚨 强制同步布局，立即重排
element.style.top = '20px';
const h = element.offsetHeight;   // 🚨 再次强制同步布局，再次重排

// ✅ 正确：读写分离
const w = element.offsetWidth;    // 读取所有布局属性
const h = element.offsetHeight;
element.style.left = '10px';      // 批量修改
element.style.top = '20px';       // 只触发一次重排

// Layout Thrashing 的危害：
// - 多次重排，性能下降
// - CPU 使用率飙升
// - 动画卡顿

// 检测工具：
// Chrome DevTools → Performance 面板
// 录制后查看 Layout 事件的数量和耗时
```

<svg viewBox="0 0 800 230" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="强制同步布局时序对比图" style="width:100%;max-width:800px;height:auto;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">
  <defs>
    <marker id="thGray" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#666"/></marker>
  </defs>
  <text x="20" y="34" font-size="13" font-weight="bold" fill="#c9302c">读写交错（反例）</text>
  <rect x="20" y="48" width="80" height="36" rx="8" fill="#eef2f7" stroke="#8a9bb0"/>
  <text x="60" y="70" text-anchor="middle" font-size="12" fill="#3a4a63">写 left</text>
  <line x1="102" y1="66" x2="128" y2="66" stroke="#666" stroke-width="1.5" marker-end="url(#thGray)"/>
  <rect x="130" y="48" width="110" height="36" rx="8" fill="#eef2f7" stroke="#8a9bb0"/>
  <text x="185" y="70" text-anchor="middle" font-size="12" fill="#3a4a63">读 offsetWidth</text>
  <line x1="242" y1="66" x2="268" y2="66" stroke="#666" stroke-width="1.5" marker-end="url(#thGray)"/>
  <rect x="270" y="48" width="110" height="36" rx="8" fill="#fdecec" stroke="#d9534f" stroke-width="2"/>
  <text x="325" y="70" text-anchor="middle" font-size="12" font-weight="bold" fill="#c9302c">强制 Layout</text>
  <line x1="382" y1="66" x2="408" y2="66" stroke="#666" stroke-width="1.5" marker-end="url(#thGray)"/>
  <rect x="410" y="48" width="80" height="36" rx="8" fill="#eef2f7" stroke="#8a9bb0"/>
  <text x="450" y="70" text-anchor="middle" font-size="12" fill="#3a4a63">写 top</text>
  <line x1="492" y1="66" x2="518" y2="66" stroke="#666" stroke-width="1.5" marker-end="url(#thGray)"/>
  <rect x="520" y="48" width="110" height="36" rx="8" fill="#eef2f7" stroke="#8a9bb0"/>
  <text x="575" y="70" text-anchor="middle" font-size="12" fill="#3a4a63">读 offsetHeight</text>
  <line x1="632" y1="66" x2="658" y2="66" stroke="#666" stroke-width="1.5" marker-end="url(#thGray)"/>
  <rect x="660" y="48" width="110" height="36" rx="8" fill="#fdecec" stroke="#d9534f" stroke-width="2"/>
  <text x="715" y="70" text-anchor="middle" font-size="12" font-weight="bold" fill="#c9302c">强制 Layout</text>
  <text x="395" y="108" text-anchor="middle" font-size="12" fill="#777">读操作打断渲染队列，一帧内强制重排 N 次</text>
  <text x="20" y="140" font-size="13" font-weight="bold" fill="#2e7d32">读写分离（正确）</text>
  <rect x="20" y="154" width="110" height="36" rx="8" fill="#eef2f7" stroke="#8a9bb0"/>
  <text x="75" y="177" text-anchor="middle" font-size="12" fill="#3a4a63">读 offsetWidth</text>
  <line x1="132" y1="172" x2="158" y2="172" stroke="#666" stroke-width="1.5" marker-end="url(#thGray)"/>
  <rect x="160" y="154" width="110" height="36" rx="8" fill="#eef2f7" stroke="#8a9bb0"/>
  <text x="215" y="177" text-anchor="middle" font-size="12" fill="#3a4a63">读 offsetHeight</text>
  <line x1="272" y1="172" x2="298" y2="172" stroke="#666" stroke-width="1.5" marker-end="url(#thGray)"/>
  <rect x="300" y="154" width="80" height="36" rx="8" fill="#eef2f7" stroke="#8a9bb0"/>
  <text x="340" y="177" text-anchor="middle" font-size="12" fill="#3a4a63">写 left</text>
  <line x1="382" y1="172" x2="408" y2="172" stroke="#666" stroke-width="1.5" marker-end="url(#thGray)"/>
  <rect x="410" y="154" width="80" height="36" rx="8" fill="#eef2f7" stroke="#8a9bb0"/>
  <text x="450" y="177" text-anchor="middle" font-size="12" fill="#3a4a63">写 top</text>
  <line x1="492" y1="172" x2="518" y2="172" stroke="#666" stroke-width="1.5" marker-end="url(#thGray)"/>
  <rect x="520" y="154" width="110" height="36" rx="8" fill="#e9f7ec" stroke="#4caf50" stroke-width="2"/>
  <text x="575" y="177" text-anchor="middle" font-size="12" font-weight="bold" fill="#2e7d32">仅 1 次 Layout</text>
  <line x1="632" y1="172" x2="658" y2="172" stroke="#666" stroke-width="1.5" marker-end="url(#thGray)"/>
  <rect x="660" y="156" width="70" height="32" rx="16" fill="#f5f5f5" stroke="#888"/>
  <text x="695" y="176" text-anchor="middle" font-size="12" fill="#555">屏幕</text>
  <text x="375" y="214" text-anchor="middle" font-size="12" fill="#777">读操作集中在前面，写入进渲染队列，帧末统一只排一次</text>
</svg>

**看图要点**：同样是三次读写，差别只在**顺序**——读写交错时每次「读」都会清空渲染队列、当场强制重排；读写分离时写入全部进队列，帧末统一排一次。这就是 Chrome DevTools Performance 面板里看到的一帧多个 Layout 事件的来源。

### 7.3 requestAnimationFrame 优化

```javascript
// requestAnimationFrame 优化：

// 使用 rAF 确保修改在正确的时机生效。

// ❌ 错误：在 setTimeout 中修改 DOM
setTimeout(() => {
  element.style.left = '100px';
}, 0);

// ✅ 正确：使用 requestAnimationFrame
requestAnimationFrame(() => {
  element.style.left = '100px';
});

// rAF 的优势：
// 1. 在浏览器的重绘周期前执行
// 2. 与浏览器渲染同步
// 3. 避免不必要的重绘
// 4. 适合动画场景

// 示例：平滑动画
function smoothAnimation(element, targetLeft) {
  const currentLeft = parseInt(element.style.left) || 0;
  
  if (currentLeft < targetLeft) {
    element.style.left = `${currentLeft + 1}px`;
    requestAnimationFrame(() => {
      smoothAnimation(element, targetLeft);
    });
  }
}

// 使用 CSS transition 更好：
element.style.transition = 'left 0.3s';
element.style.left = '100px';
```

---

## 八、性能优化策略：减少重排和重绘

### 8.1 优化策略全景图

```javascript
// 性能优化策略：

// 1. 减少重排次数
//    - 批量修改 DOM
//    - 读写分离
//    - 使用离线 DOM
//    - 使用 CSS 类切换

// 2. 减少重排范围
//    - 使用绝对定位（脱离文档流）
//    - 使用 CSS containment
//    - 使用 will-change

// 3. 使用合成层
//    - 使用 transform 代替 left/top
//    - 使用 opacity 代替 visibility
//    - 使用 GPU 加速

// 4. 优化动画
//    - 使用 CSS transitions/animations
//    - 使用 requestAnimationFrame
//    - 避免在动画中读取布局属性

// 5. 检测和监控
//    - Chrome DevTools Performance
//    - Lighthouse
//    - Web Vitals
```

### 8.2 具体优化措施

#### 8.2.1 批量修改 DOM

```javascript
// 批量修改 DOM：

// ❌ 错误：逐个修改
for (let i = 0; i < 100; i++) {
  const li = document.createElement('li');
  li.textContent = `Item ${i}`;
  list.appendChild(li); // 每次都触发重排
}

// ✅ 正确：使用 DocumentFragment
const fragment = document.createDocumentFragment();
for (let i = 0; i < 100; i++) {
  const li = document.createElement('li');
  li.textContent = `Item ${i}`;
  fragment.appendChild(li); // 不触发重排
}
list.appendChild(fragment); // 只触发一次重排

// ✅ 正确：先隐藏再修改
element.style.display = 'none';
// 批量修改
element.style.width = '200px';
element.style.height = '300px';
element.style.padding = '10px';
element.style.display = 'block'; // 只触发一次重排
```

#### 8.2.2 读写分离

```javascript
// 读写分离：

// ❌ 错误：读写交错
function updateElements(elements) {
  elements.forEach(element => {
    element.style.width = `${element.offsetWidth + 10}px`; // 读→写，每次都重排
  });
}

// ✅ 正确：先读取，再写入
function updateElements(elements) {
  // 第一步：读取所有布局属性
  const widths = elements.map(element => element.offsetWidth);
  
  // 第二步：批量写入
  elements.forEach((element, index) => {
    element.style.width = `${widths[index] + 10}px`; // 只触发一次重排
  });
}
```

#### 8.2.3 CSS 类切换

```javascript
// CSS 类切换：

// ❌ 错误：逐个设置样式
element.style.width = '100px';
element.style.height = '100px';
element.style.backgroundColor = 'red';
element.style.border = '1px solid black';

// ✅ 正确：使用 CSS 类
.element-active {
  width: 100px;
  height: 100px;
  background-color: red;
  border: 1px solid black;
}

element.classList.add('element-active'); // 只触发一次重排
```

#### 8.2.4 使用绝对定位

```javascript
// 使用绝对定位：

// ❌ 错误：修改影响其他元素的属性
.element {
  position: relative;
  left: 0;
  transition: left 0.3s;
}

.element:hover {
  left: 100px; // 触发重排，影响其他元素
}

// ✅ 正确：使用绝对定位脱离文档流
.element {
  position: absolute;
  left: 0;
  transition: left 0.3s;
}

.element:hover {
  left: 100px; // 只影响自身，重排范围小
}

// 更好：使用 transform
.element {
  transition: transform 0.3s;
}

.element:hover {
  transform: translateX(100px); // 不触发重排
}
```

#### 8.2.5 CSS Containment

```javascript
// CSS Containment：

// containment 属性限制重排范围
.element {
  contain: layout paint size;
}

// contain 的值：
// - layout：限制布局影响
// - paint：限制绘制影响
// - size：限制尺寸计算
// - style：限制样式影响
// - strict：包含所有（layout paint size）
// - content：包含 layout paint

// 示例：
.container {
  contain: layout paint; // 子元素变化不影响父元素布局
}
```

---

## 九、实战案例：优化动画性能

### 9.1 案例：列表滚动动画

```javascript
// 案例：优化列表滚动动画

// ❌ 错误：使用 top 属性
function animateList(items) {
  items.forEach((item, index) => {
    setTimeout(() => {
      item.style.top = `${index * 50}px`; // 每次都触发重排
    }, index * 100);
  });
}

// ✅ 正确：使用 transform
function animateList(items) {
  items.forEach((item, index) => {
    setTimeout(() => {
      item.style.transform = `translateY(${index * 50}px)`; // 只触发合成
    }, index * 100);
  });
}

// ✅ 最佳：使用 CSS 动画
@keyframes slideDown {
  from {
    transform: translateY(-100%);
    opacity: 0;
  }
  to {
    transform: translateY(0);
    opacity: 1;
  }
}

.item {
  animation: slideDown 0.3s ease forwards;
}

.item:nth-child(1) { animation-delay: 0s; }
.item:nth-child(2) { animation-delay: 0.1s; }
.item:nth-child(3) { animation-delay: 0.2s; }
```

### 9.2 案例：拖拽功能

```javascript
// 案例：优化拖拽功能

// ❌ 错误：使用 left/top 更新位置
element.addEventListener('mousemove', (e) => {
  element.style.left = `${e.clientX}px`;
  element.style.top = `${e.clientY}px`; // 每次都触发重排
});

// ✅ 正确：使用 transform 更新位置
element.addEventListener('mousemove', (e) => {
  element.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`; // 只触发合成
});

// ✅ 优化：使用 requestAnimationFrame
let animationId;

element.addEventListener('mousemove', (e) => {
  if (animationId) {
    cancelAnimationFrame(animationId);
  }
  
  animationId = requestAnimationFrame(() => {
    element.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
  });
});
```

### 9.3 案例：虚拟列表

```javascript
// 案例：虚拟列表优化

// 问题：长列表渲染导致性能问题

// ✅ 解决方案：只渲染可视区域的元素
class VirtualList {
  constructor(container, items, itemHeight) {
    this.container = container;
    this.items = items;
    this.itemHeight = itemHeight;
    this.startIndex = 0;
    this.endIndex = 0;
    
    this.render();
    this.container.addEventListener('scroll', () => this.handleScroll());
  }
  
  handleScroll() {
    const scrollTop = this.container.scrollTop;
    this.startIndex = Math.floor(scrollTop / this.itemHeight);
    this.endIndex = Math.min(
      this.startIndex + Math.ceil(this.container.clientHeight / this.itemHeight) + 1,
      this.items.length
    );
    
    this.render();
  }
  
  render() {
    // 只渲染可视区域的元素
    const visibleItems = this.items.slice(this.startIndex, this.endIndex);
    
    // 设置容器高度（占位）
    this.container.style.height = `${this.items.length * this.itemHeight}px`;
    
    // 创建可视元素
    const fragment = document.createDocumentFragment();
    visibleItems.forEach((item, index) => {
      const element = document.createElement('div');
      element.className = 'list-item';
      element.style.position = 'absolute';
      element.style.top = `${(this.startIndex + index) * this.itemHeight}px`;
      element.textContent = item;
      fragment.appendChild(element);
    });
    
    // 清空并重新渲染
    this.container.innerHTML = '';
    this.container.appendChild(fragment);
  }
}

// 使用虚拟列表：
const container = document.getElementById('list-container');
const items = Array.from({ length: 10000 }, (_, i) => `Item ${i}`);
new VirtualList(container, items, 50);
```

---

## 十、面试视角：常见追问与回答层次

### 10.1 关键词速查

| 关键词 | 说明 | 面试指向 |
|--------|------|---------|
| **重排（Reflow）** | 重新计算元素几何信息 | 核心概念 |
| **重绘（Repaint）** | 绘制元素视觉属性 | 核心概念 |
| **合成（Composite）** | 合并图层生成最终图像 | 核心概念 |
| **渲染队列** | 浏览器合并多次 DOM 修改 | 深入理解 |
| **强制同步布局** | 读取布局属性触发立即重排 | 深入理解 |
| **GPU 加速** | 使用 GPU 处理合成 | 工程实践 |
| **transform** | 变换属性，触发合成 | 工程实践 |
| **will-change** | 提示浏览器优化 | 进阶概念 |
| **CSS Containment** | 限制重排范围 | 进阶概念 |

### 10.2 分层次回答范例

#### Q：什么是重排和重绘？它们有什么区别？

**合格回答（P5）**：
> 重排是重新计算元素布局，重绘是绘制元素样式。重排触发重绘，重绘不一定触发重排。

**良好回答（P6）**：
> 重排（Reflow/Layout）是浏览器重新计算元素几何信息的过程，包括宽度、高度、位置等。重绘（Repaint）是浏览器将元素的视觉属性绘制到屏幕的过程，包括颜色、背景、阴影等。两者的区别在于：重排影响布局，消耗性能更高；重绘不影响布局，性能消耗较低。重排必定触发重绘，重绘不一定触发重排。

**优秀回答（P6+/P7）**：
> 重排和重绘是浏览器渲染流水线中的两个关键阶段：

> **重排**是浏览器重新计算元素几何信息的过程。当元素的布局相关属性（如 width、height、top、left、margin、padding）发生变化时，浏览器需要重新计算这些元素及其受影响元素的几何信息，更新渲染树，然后触发重绘和合成。重排的性能消耗很高，因为它可能影响整个渲染树。

> **重绘**是浏览器将元素的视觉属性绘制到屏幕的过程。当元素的非布局属性（如 color、background-color、box-shadow、border-radius）发生变化时，浏览器只需要重新绘制这些元素的视觉属性，不需要重新计算布局。重绘的性能消耗比重排低，但仍会消耗 CPU 资源。

> 两者的关系是：**重排必定触发重绘**，因为布局变化后需要重新绘制；**重绘不一定触发重排**，只有非布局属性变化时只触发重绘。此外，还有一个**合成**阶段，当使用 transform、opacity 等属性时，浏览器只进行合成，不触发重排和重绘，性能消耗最低。

> 在实际开发中，应尽量避免频繁的重排，优先使用合成属性（transform、opacity）实现动画，使用 CSS 类切换批量修改样式，读写分离避免强制同步布局。

#### Q：如何优化重排和重绘？

**优秀回答**：
> 优化重排和重绘需要从多个方面入手：

> **减少重排次数**：1）批量修改 DOM，使用 DocumentFragment 或先隐藏再修改；2）读写分离，先读取所有布局属性再批量写入；3）使用 CSS 类切换，一次应用多个样式变化；4）避免在循环中修改 DOM。

> **减少重排范围**：1）使用绝对定位或固定定位，让元素脱离文档流；2）使用 CSS Containment 限制重排范围；3）使用 will-change 提示浏览器提前优化。

> **使用合成层**：1）使用 transform 代替 left/top 实现动画；2）使用 opacity 代替 visibility 实现淡入淡出；3）利用 GPU 加速，将元素提升为独立图层。

> **优化动画**：1）使用 CSS transitions/animations 代替 JavaScript 动画；2）使用 requestAnimationFrame 确保动画在正确时机执行；3）避免在动画中读取布局属性。

> **检测和监控**：使用 Chrome DevTools Performance 面板录制和分析重排/重绘事件，使用 Lighthouse 和 Web Vitals 持续监控性能指标。

#### Q：transform 和 left/top 实现动画有什么区别？

**优秀回答**：
> transform 和 left/top 实现动画的核心区别在于性能：

> **left/top** 是布局属性，修改它们会触发重排，浏览器需要重新计算元素的位置和其他受影响元素的布局，性能消耗很高。在动画过程中，每帧都会触发重排，容易导致卡顿。

> **transform** 是合成属性，修改它不会触发重排和重绘，只触发合成。浏览器将元素提升为独立图层，由 GPU 处理变换，性能消耗很低。动画过程流畅，帧率稳定。

> 具体区别：1）**触发阶段**：left/top 触发重排+重绘+合成，transform 只触发合成；2）**性能消耗**：left/top 高，transform 低；3）**硬件加速**：left/top 不支持，transform 支持 GPU 加速；4）**适用场景**：left/top 适合静态布局，transform 适合动画。

> 在实际项目中，应优先使用 transform 实现动画，只有在需要改变元素在文档流中的位置时才使用 left/top。

---

## 十一、总结与知识图谱

### 11.1 渲染流水线架构图

```
浏览器渲染流水线
    │
    ├── 解析阶段
    │     ├── HTML 解析 → DOM Tree
    │     └── CSS 解析 → CSSOM Tree
    │
    ├── 构建阶段
    │     └── DOM + CSSOM → Render Tree
    │
    ├── 布局阶段（重排）
    │     ├── 计算几何信息（宽度、高度、位置）
    │     ├── 更新渲染树
    │     └── 触发重绘和合成
    │
    ├── 绘制阶段（重绘）
    │     ├── 绘制视觉属性（颜色、背景、阴影）
    │     └── 触发合成
    │
    └── 合成阶段（Composite）
          ├── 合并图层
          ├── GPU 加速
          └── 输出到屏幕

触发关系：
重排 → 重绘 → 合成（必定）
重绘 → 合成（必定）
合成（独立，不触发重排和重绘）
```

### 11.2 优化策略总结

```
性能优化策略总结：

1. 减少重排次数
   ├── 批量修改 DOM（DocumentFragment）
   ├── 读写分离（先读再写）
   ├── CSS 类切换（一次应用多个样式）
   └── 离线 DOM（display: none 修改后恢复）

2. 减少重排范围
   ├── 绝对定位（脱离文档流）
   ├── CSS Containment（限制影响范围）
   └── will-change（提前优化）

3. 使用合成层
   ├── transform（平移、缩放、旋转）
   ├── opacity（透明度）
   └── GPU 加速（独立图层）

4. 优化动画
   ├── CSS transitions/animations
   ├── requestAnimationFrame
   └── 避免动画中读取布局属性

5. 检测和监控
   ├── Chrome DevTools Performance
   ├── Lighthouse
   └── Web Vitals（LCP、FID、CLS）
```

---

> **更新日志**
> - 2026-07-01: 从基础版升级为深度解析版本，增加渲染流水线、重排原理、合成机制、强制同步布局、实战案例和面试问答
> - 2026-12-14: 渲染流水线升级为内嵌 SVG 流程图，新增重排/重绘判断流程图（4.3）与读写分离时序对比图（7.2）

