const n=`---
title: "Vue 的 Diff 算法与虚拟 DOM：最长递增子序列的工程取舍"
category: "Vue"
tags: ["vue3", "diff", "virtual-dom", "lis", "key"]
difficulty: "高"
---

# Vue 的 Diff 算法与虚拟 DOM：最长递增子序列的工程取舍

> **本文目标**：拆解 Vue 从双端对比到快速 diff 的演进，讲清「同层比较 + key」的假设、三段式流程、最长递增子序列（LIS）为何等于最少移动，并给出可运行的最小实现。口径对齐 Vue 3.4+。
> **面试定位**：Vue 源码方向的高频深水区题，用于区分「会用框架」和「读过源码」。答得出来靠背，答得下去靠理解。

---

## 目录

1. [虚拟 DOM 的定位：可预测的中间层](#一虚拟-dom-的定位可预测的中间层)
2. [同层比较与 key：用 O(n) 换可接受精度](#二同层比较与-key用-on-换可接受精度)
3. [Vue2 双端对比：四种命中与 keyMap 兜底](#三vue2-双端对比四种命中与-keymap-兜底)
4. [Vue3 快速 diff：三段式的乱序处理](#四vue3-快速-diff三段式的乱序处理)
5. [最长递增子序列：O(n log n) 与最少移动](#五最长递增子序列on-log-n-与最少移动)
6. [与 React diff 的对比](#六与-react-diff-的对比)
7. [面试可讲点](#面试可讲点)

---

## 一、虚拟 DOM 的定位：可预测的中间层

### 1.1 它解决的不是「快」，而是「谁来算」

先说一个容易被面试官抓住的错误表述：**虚拟 DOM 一定比原生 DOM 操作快**。这句话是错的。手写 \`document.querySelector\` 加 \`textContent = x\` 永远比「构造 VNode → diff → patch → 再写 DOM」快，因为后者多做了一层中间描述和一次比较。

虚拟 DOM 真正买到的东西是三样：

1. **声明式的心智成本**：开发者只描述 \`state → UI\` 的映射关系，不需要知道「上一次渲染到这一次渲染，哪几个节点变了」。
2. **跨平台能力**：VNode 是一个与宿主环境解耦的普通对象树，改 renderer 就能输出到 DOM、Canvas、Native、自定义渲染器（\`createRenderer\`）。Vue 3 的 \`@vue/runtime-core\` 与 \`@vue/runtime-dom\` 分离正是为此。
3. **批量与可预测**：同一轮更新里多次改状态，最终只走一次组件更新队列（scheduler），渲染结果与最终状态强一致。

所以更准确的说法是：**虚拟 DOM 牺牲了单次更新的绝对下限，换来了整体工程上的可控上限**。它的价值在「中大型应用 + 频繁局部更新 + 团队协作」，而不是「一个静态页面的首屏」。

### 1.2 「不可能每次最优，但可预测」

理论上，两棵树的编辑距离（tree edit distance）可以用 Zhang-Shasha 之类算法求出最优解，复杂度约 O(n³)。React 团队当年那篇经典文章给过结论：在 n 稍大时不可接受。于是所有主流框架都做了一个交易——**放弃理论最优，换线性复杂度**。

这个交易的具体条款就是三条启发式假设（下一节展开）：同层比较、类型不同直接替换、用 key 提示复用。它们让 diff 从「求最优编辑脚本」退化成「对两个子数组做一次线性扫描 + 一次映射查表」。

代价是：某些极端场景下会多做一些 DOM 操作（比如把「移动一个节点」识别成「删除 + 新建」），但在真实业务里，组件树宽而浅、更新局部化，这个损失远小于算法复杂度从 O(n³) 降到 O(n) 的收益。

### 1.3 Vue3 为什么让 vdom 变得更划算

Vue 3 没有抛弃虚拟 DOM，但它用**编译时信息**把运行时的比较成本砍掉了一大截。核心手段有三个：

- **PatchFlags**：编译器在生成 VNode 时打上位标记，例如 \`1\` 表示 TEXT、\`2\` 表示 CLASS、\`8\` 表示 PROPS。运行时 \`patchElement\` 拿到标记就知道「只需要比 text，不用比 props」，跳过整块 diff。
- **动态节点收集（dynamicChildren / Block）**：\`v-if\`、\`v-for\` 的稳定结构被包裹成 Block，Block 只收集带 PatchFlag 的动态子节点。于是父组件更新时，遍历的不是整棵树，而是「动态节点扁平数组」，树深度被拍平。
- **静态提升（hoistStatic）**：不含动态绑定的 VNode 被提到 render 函数外只创建一次，避免每次渲染重新分配对象。

这三件事共同说明一个判断：**虚拟 DOM 的劣势是「多余的比较」，而编译期恰恰能提前告诉我们哪里不需要比较**。Svelte 那种「编译期直接生成 DOM 操作指令」的路线走得更极端，Vue 选择的是「保留 vdom 的通用性，同时用编译信息削减它的开销」，这是一个更保守但兼容性更好的折中。

### 1.4 一句话收束

> 虚拟 DOM 是「声明式 API」与「命令式 DOM」之间的适配层。它不承诺最优，只承诺**结果正确、复杂度可控、平台可替换**。在 Vue 3 里，编译器负责削减它多余的比较，运行时负责在剩下的不确定部分（尤其是列表乱序）用 LIS 求近似最优。

---

## 二、同层比较与 key：用 O(n) 换可接受精度

### 2.1 三条假设

Vue 的 diff（无论 2 还是 3）都建立在下面三条假设上：

| 假设 | 含义 | 违反时的表现 |
|------|------|-------------|
| **同层比较** | 只比较同一层级的节点，不跨层移动 | 跨层移动会被拆成「删除 + 新建」，子树状态丢失 |
| **类型不同直接替换** | \`div\` → \`span\`、\`CompA\` → \`CompB\`，不尝试复用 | 组件实例被销毁重建，生命周期重新走一遍 |
| **key 相同则可复用** | 同层同 key、同 type 视为同一节点 | key 用 index 时，列表头部插入会导致大面积错位更新 |

### 2.2 为什么不做跨层 diff

因为跨层 diff 需要先解决「哪棵子树对应哪棵子树」的匹配问题，这是树编辑距离问题，最优解是 O(n³)（n 为节点数）。改成近似算法（如带剪枝的树匹配）又会引入大量启发式和回溯，代码复杂度与 bug 面积同步爆炸。

工程上的现实是：**真实业务里跨层移动极少**。列表项在同一个 \`ul\` 里换位置、条件分支在同一层切换，这些都能被同层比较覆盖。真正跨层的场景（比如把一个 \`li\` 挪到另一个容器），通常伴随着语义变化，重建反而更符合预期。

于是复杂度模型变成：

\`\`\`text
设新旧两棵树的子节点数分别为 n、m

不做 key 映射（纯启发式移动）       O(n)
建 key → index 映射 + 双指针         O(n + m)
建映射后对中间段求 LIS              O(k log k)，k ≤ min(n, m)

总复杂度：O(n + m + k log k)  ≈  O(n log n) 上界，实际接近线性
\`\`\`

注意 LIS 只在「中间乱序区」跑，而中间乱序区在实践中通常远小于整个列表，所以平均表现接近线性。

### 2.3 key 到底在做什么

不带 key（或 key 为 index）时，框架只能按位置猜：新列表第 0 个对上旧列表第 0 个，第 1 个对第 1 个……位置一旦错开，所有内容都要重新 patch 一遍。带 key 之后，框架有了**身份信息**，可以把「位置对齐」换成「身份对齐」。

这就是本篇文章的一句核心判断：

> **key 的本质，是把「猜测」变成「确认」。**

- 没有 key：框架猜「第 i 个还是第 i 个」，猜错就白干活。
- 有 key：框架确认「key=7 那个节点还是 key=7 那个节点」，只需决定它要不要移动。

面试里常见追问「为什么不能用 index 作 key」，标准答案是从这个判断反推：index 是位置信息不是身份信息，当列表发生插入/删除/排序时，位置与身份不再一一对应，等于把 key 退化成没有 key，同时还额外付出了写 key 的心理成本。

### 2.4 key 的翻车场景示例

\`\`\`javascript
// 组件：带内部状态（input 值 + 组件实例状态）
const Item = {
  template: \`<li><input /><span>{{ label }}</span></li>\`,
  props: ['label']
}

// 反例：用 index 作 key
// 初始列表 [A, B, C]，在头部插入 X
// 旧:  0->A  1->B  2->C
// 新:  0->X  1->A  2->B  3->C
// 结果：索引 0/1/2 的节点被复用，但 label 全部错位，
//       input 里已输入的内容也跟随旧节点留在了错误的位置。
\`\`\`

同一份数据若用 \`item.id\` 作 key，插入 X 时只有 X 是新增，A/B/C 三个节点被 LIS 判定为「已有序、原地不动」，DOM 上只插入一个 \`li\`。

---

## 三、Vue2 双端对比：四种命中与 keyMap 兜底

### 3.1 场景设定

\`updateChildren\` 处理的是**同一层级、同一父容器**下的两个子 VNode 数组。Vue2 用五个指针做交叉比较：

\`\`\`text
oldStartIdx ──────► 旧列表 ──────◄ oldEndIdx
     │                                  │
     ▼                                  ▼
  vnode[oldStartIdx]            vnode[oldEndIdx]

newStartIdx ──────► 新列表 ──────◄ newEndIdx
     │                                  │
     ▼                                  ▼
  vnode[newStartIdx]            vnode[newEndIdx]
\`\`\`

每一轮循环先做四种「猜测」，任一命中就直接 \`patchVnode\` + 移动指针，**不做任何额外索引开销**。

### 3.2 四种命中情况

\`\`\`text
① 头头命中：oldStart 与 newStart 同 key
   old: [A  B  C  D]
   new: [A  C  D  E]
        ▲
   直接 patch A，oldStart++，newStart++

② 尾尾命中：oldEnd 与 newEnd 同 key
   old: [A  B  C  D]
   new: [E  A  B  C]
              ▲
   直接 patch C，oldEnd--，newEnd--

③ 头尾命中：oldStart 与 newEnd 同 key（旧头对应新尾）
   old: [A  B  C  D]
   new: [B  C  D  A]
                 ▲
   patch A 并把 A 的真实 DOM 移到 oldEnd 之后（向右挪）
   oldStart++，newEnd--

④ 尾头命中：oldEnd 与 newStart 同 key（旧尾对应新头）
   old: [A  B  C  D]
   new: [D  A  B  C]
        ▲     ▲
   patch D 并把 D 的真实 DOM 移到 oldStart 之前（向左挪）
   oldEnd--，newStart++
\`\`\`

四种都没命中，才进入兜底逻辑：以 \`oldStartIdx\` 到 \`oldEndIdx\` 之间所有节点的 key 建 \`keyMap\`，用 \`newStartVnode.key\` 去查。

\`\`\`javascript
// Vue2 双端对比核心逻辑（伪代码，保留分支结构）
function updateChildren(parentElm, oldCh, newCh) {
  let oldStartIdx = 0
  let oldEndIdx = oldCh.length - 1
  let newStartIdx = 0
  let newEndIdx = newCh.length - 1
  let oldStartVnode = oldCh[oldStartIdx]
  let oldEndVnode = oldCh[oldEndIdx]
  let newStartVnode = newCh[newStartIdx]
  let newEndVnode = newCh[newEndIdx]

  while (oldStartIdx <= oldEndIdx && newStartIdx <= newEndIdx) {
    if (oldStartVnode == null) {
      oldStartVnode = oldCh[++oldStartIdx] // 已被移动过的空位，跳过
    } else if (oldEndVnode == null) {
      oldEndVnode = oldCh[--oldEndIdx]
    } else if (sameVnode(oldStartVnode, newStartVnode)) {
      patchVnode(oldStartVnode, newStartVnode)          // ① 头头
      oldStartVnode = oldCh[++oldStartIdx]
      newStartVnode = newCh[++newStartIdx]
    } else if (sameVnode(oldEndVnode, newEndVnode)) {
      patchVnode(oldEndVnode, newEndVnode)              // ② 尾尾
      oldEndVnode = oldCh[--oldEndIdx]
      newEndVnode = newCh[--newEndIdx]
    } else if (sameVnode(oldStartVnode, newEndVnode)) {
      patchVnode(oldStartVnode, newEndVnode)            // ③ 头尾
      nodeOps.insertBefore(parentElm, oldStartVnode.elm, nodeOps.nextSibling(oldEndVnode.elm))
      oldStartVnode = oldCh[++oldStartIdx]
      newEndVnode = newCh[--newEndIdx]
    } else if (sameVnode(oldEndVnode, newStartVnode)) {
      patchVnode(oldEndVnode, newStartVnode)            // ④ 尾头
      nodeOps.insertBefore(parentElm, oldEndVnode.elm, oldStartVnode.elm)
      oldEndVnode = oldCh[--oldEndIdx]
      newStartVnode = newCh[++newStartIdx]
    } else {
      // 兜底：keyMap 查找
      if (!keyToOldIdx) {
        keyToOldIdx = {}
        for (let i = oldStartIdx; i <= oldEndIdx; i++) {
          const key = oldCh[i] && oldCh[i].key
          if (key != null) keyToOldIdx[key] = i
        }
      }
      const idxInOld = keyToOldIdx[newStartVnode.key]
      if (idxInOld == null) {
        // 旧列表里没有 → 新建
        createElm(newStartVnode, parentElm, oldStartVnode.elm)
      } else {
        const vnodeToMove = oldCh[idxInOld]
        if (sameVnode(vnodeToMove, newStartVnode)) {
          patchVnode(vnodeToMove, newStartVnode)
          oldCh[idxInOld] = undefined               // 标记已消费，避免重复移动
          nodeOps.insertBefore(parentElm, vnodeToMove.elm, oldStartVnode.elm)
        } else {
          createElm(newStartVnode, parentElm, oldStartVnode.elm) // key 同但 type 不同
        }
      }
      newStartVnode = newCh[++newStartIdx]
    }
  }

  // 收尾：旧的多了删，新的多了加
  if (oldStartIdx > oldEndIdx) {
    const refElm = newCh[newEndIdx + 1] ? newCh[newEndIdx + 1].elm : null
    for (let i = newStartIdx; i <= newEndIdx; i++) addVnodes(parentElm, refElm, newCh, i, newEndIdx)
  } else if (newStartIdx > newEndIdx) {
    for (let i = oldStartIdx; i <= oldEndIdx; i++) removeVnodes(oldCh, i, oldEndIdx)
  }
}
\`\`\`

### 3.3 双端对比的局限

双端对比的本质是「**从两端做局部最优的贪心匹配**」。它对「头尾互换」「中间插入」这类模式效率很高，但对「整体乱序且两端都对不上」的模式无能为力——一旦进入兜底分支，就是「按 key 一个个搬」，每搬一个都是真实 DOM 的 \`insertBefore\`，而且没有全局视角去判断「哪一批其实不用搬」。

典型坏情况：列表整体逆序（\`[A,B,C,D]\` → \`[D,C,B,A]\`）。头头、尾尾、头尾、尾头全部失败，只能走 keyMap 四次插入。而如果有一个全局视角，可以指出「至少有一半节点可以不动」。

这正是 Vue3 快速 diff 要解决的问题：**用 LIS 把「局部贪心」升级为「全局近似最优」**。

---

## 四、Vue3 快速 diff：三段式的乱序处理

### 4.1 三个步骤的骨架

Vue3 的 \`patchKeyedChildren\`（位于 \`packages/runtime-core/src/renderer.ts\`）对「带 key 的子节点列表」，走的是三段式：

\`\`\`text
┌───────────────────────────────────────────────────────────────┐
│  step 1  同步前置相同节点（从头往后扫，sameVnode 就 patch 并前移）│
│          旧: [ A  B  C  D  E ]                                │
│          新: [ A  B  C  X  E ]                                │
│                └─► 前缀 A B C 直接 patch，指针 i 停在第一个不同处 │
├───────────────────────────────────────────────────────────────┤
│  step 2  同步后置相同节点（从尾往前扫，sameVnode 就 patch 并后移）│
│          旧: [ A  B  C  D  E ]                                │
│          新: [ A  B  C  X  E ]                                │
│                          ▲  └─► 后缀 E 直接 patch              │
├───────────────────────────────────────────────────────────────┤
│  step 3  中间未知序列（乱序区）                                │
│          旧中间: [ D ]        新中间: [ X ]                    │
│          分支 a: 旧区空 → 全新增（mount）                      │
│          分支 b: 新区空 → 全卸载（unmount）                    │
│          分支 c: 都有 → keyToNewIndexMap + LIS + 移动/新增/删除 │
└───────────────────────────────────────────────────────────────┘
\`\`\`

注意 step 1、step 2 都是**纯线性扫描、零额外内存**，覆盖了真实业务里绝大多数列表更新（追加一条、删除一条、尾部翻页）。只有「两端都对不上」时才付出建映射和 LIS 的代价。

### 4.2 step 1 / step 2 的代码形态

\`\`\`javascript
// 简化后的 patchKeyedChildren（省略了优化路径的 PatchFlags 细节）
const patchKeyedChildren = (c1, c2, container) => {
  let i = 0
  const l2 = c2.length
  let e1 = c1.length - 1
  let e2 = l2 - 1

  // ① 同步前置
  while (i <= e1 && i <= e2) {
    const n1 = c1[i]
    const n2 = c2[i]
    if (isSameVNodeType(n1, n2)) {
      patch(n1, n2, container)
    } else {
      break
    }
    i++
  }

  // ② 同步后置
  while (i <= e1 && i <= e2) {
    const n1 = c1[e1]
    const n2 = c2[e2]
    if (isSameVNodeType(n1, n2)) {
      patch(n1, n2, container)
    } else {
      break
    }
    e1--
    e2--
  }

  // ③ 中间乱序区
  if (i > e1) {
    // 旧序列已耗尽 → 新序列多出的部分全部新增
    while (i <= e2) {
      patch(null, c2[i], container, getNextHostNode(c2[i + 1]))
      i++
    }
  } else if (i > e2) {
    // 新序列已耗尽 → 旧序列剩余全部卸载
    while (i <= e1) {
      unmount(c1[i])
      i++
    }
  } else {
    patchUnkeyedSegment(c1, c2, i, e1, e2, container) // 4.3 展开
  }
}
\`\`\`

\`isSameVNodeType\` 的判断极简：\`type\` 相同且 \`key\` 相同。这也是为什么 \`key\` 必须稳定——它直接决定「这个节点是否被认为可以复用」。

### 4.3 乱序区：keyToNewIndexMap + LIS

设旧中间段为 \`[i..e1]\`，新中间段为 \`[i..e2]\`。

1. 遍历新中间段，建 \`keyToNewIndexMap: Map<key, index>\`，值为「在新段内的相对下标」。
2. 遍历旧中间段，用旧节点的 key 去查表：
   - 查不到 → 该旧节点 \`unmount\`（被删除）。
   - 查到 → \`patch\` 复用，并记录「新下标 → 旧下标」的映射 \`newIndexToOldIndex\`（Vue 源码里是一个初始化为 \`0\` 的数组，\`0\` 表示「新序列的该位置没有对应旧节点，需要新建」）。
3. 对 \`newIndexToOldIndex\` 求**最长递增子序列**，得到一组下标集合 \`seq\`——这些位置上的节点在旧序列里的相对顺序已经是对的，**不需要移动**。
4. 从后往前遍历新中间段，倒序是为了能稳定拿到 \`anchor\`（下一个兄弟节点）：
   - 新节点（映射值为 \`0\`）→ \`patch(null, ...)\` 即新建。
   - 已在 \`seq\` 中 → 原地不动。
   - 不在 \`seq\` 中 → \`insertBefore\` 移动到 \`anchor\` 之前。

\`\`\`text
旧中间段:  [ D ]  [ A ]  [ B ]  [ C ]
新中间段:  [ A ]  [ B ]  [ C ]  [ D ]

keyToNewIndexMap = { A:0, B:1, C:2, D:3 }
newIndexToOldIndex（值 = 旧下标 + 1，0 表示新增）:
   new[0]=A → 旧下标 1 → 2
   new[1]=B → 旧下标 2 → 3
   new[2]=C → 旧下标 3 → 4
   new[3]=D → 旧下标 0 → 1

数组 = [2, 3, 4, 1]
LIS  = [2, 3, 4]（下标 0,1,2）→ A B C 原地不动
只有 new[3]=D 需要移动 → insertBefore(D.elm, anchor)

DOM 操作数 = 1，而 Vue2 双端对比在同等场景下需要 4 次 insertBefore
\`\`\`

### 4.4 为什么倒序遍历

因为 \`insertBefore\` 需要一个参照节点 \`anchor\`。正序遍历时，「下一个」节点可能还没被移动过，位置不可信；倒序时，\`i + 1\` 位置的节点**已经处理完毕、位置确定**，可以直接作为锚点：

\`\`\`javascript
// 倒序处理，anchor 取自「已经就位」的后一个节点
for (let i = e2; i >= iStart; i--) {
  const nextIndex = i + 1
  const nextChild = nextIndex <= e2 ? c2[nextIndex] : null
  const anchor = nextChild ? hostNextSibling(nextChild.el) ?? container : null

  if (newIndexToOldIndex[i] === 0) {
    patch(null, c2[i], container, anchor)        // 新建
  } else if (!increasingSubsequenceSet.has(i)) {
    hostInsert(c2[i].el, container, anchor)      // 移动
  }
  // 在 LIS 中：不动
}
\`\`\`

用 \`Set\` 包一层 \`seq\` 是因为内层循环要做 O(1) 的 \`has\` 判断，把 \`O(k)\` 的 \`indexOf\` 换成 \`O(1)\`。这个细节面试时说出来，能证明你真的看过源码而不是只看过博客。

### 4.5 移动策略的两条路

Vue3 里的移动有两种等价实现，取决于 \`anchor\` 的取法：

| 方案 | 做法 | 说明 |
|------|------|------|
| **正向 + 移动未命中节点** | 遍历新序列，LIS 之外的节点 \`insertBefore\` 到 anchor 前 | 语义直观，需要倒序保证 anchor 有效 |
| **反向 + 只移动命中 LIS 的节点** | Vue 2.5+ / 3.x 早期曾用，移动集合更小 | 需要额外判断方向 |

实际 Vue 3.4 源码采用「倒序 + 移动非 LIS 节点」，配合 \`getNextHostNode\` 取兄弟节点。两者 DOM 操作次数一致，区别在于实现复杂度和边角情况的可读性。

---

## 五、最长递增子序列：O(n log n) 与最少移动

### 5.1 问题重述

给定数组 \`arr\`（\`newIndexToOldIndex\`），求一个最长的下标子序列，使得对应的值严格递增。回到 diff 语境：

- 数组下标 = **新列表中的位置**；
- 数组值 = **对应节点在旧列表中的位置**；
- 「值递增」= **这些节点在旧列表中的相对顺序与在新列表中一致**。

因此，**LIS 就是「已经保持相对顺序、无需移动」的最大节点集合**。其余节点必须移动（或新建）。要最小化 DOM 移动次数，就等于最大化「不动」的集合——于是问题精确地转化为 LIS。

> 这就是「为什么求递增子序列就是求最少移动」的一句话证明。

### 5.2 一个反例澄清常见误解

数组 \`[3, 1, 2]\`：

- LIS 是 \`[1, 2]\`（长度 2），不是 \`[3]\`。
- 意味着新序列第 2、3 个节点（旧位置 1、2）保持不动，只把第 1 个节点（旧位置 3）挪到它们前面。
- 如果贪心地选 \`[3]\` 作为不动集合，就要移动两个节点，不是最优。

LIS 求的是**最大长度**，而不是「第一个元素开头的最长」。这一点在面试中被追问「[3,1,2] 的 LIS 是多少」时经常有人答错。

### 5.3 可运行的 O(n log n) 实现

经典解法是 patience sorting（耐心排序）思想的二分优化版本。核心是用 \`tails[i]\` 记录「长度为 \`i+1\` 的递增子序列的最小结尾值」，再用二分找到替换位置。\`p\` 数组存前驱下标，用于回溯出具体序列。

\`\`\`javascript
/**
 * 求最长严格递增子序列的下标数组
 * @param {number[]} arr
 * @returns {number[]} 递增子序列在原数组中的下标，升序返回
 */
function getSequence(arr) {
  const len = arr.length
  const result = [0]          // 记录当前最优序列的「下标」
  const p = new Array(len).fill(-1) // p[i] = i 的前驱下标，用于回溯
  let start
  let end
  let middle

  for (let i = 0; i < len; i++) {
    const arrI = arr[i]
    // Vue 源码里 0 代表「新增节点」，不参与 LIS 计算
    if (arrI !== 0) {
      const lastIndex = result[result.length - 1]
      if (arr[lastIndex] < arrI) {
        // 比当前最长序列的结尾大 → 直接接上
        p[i] = lastIndex
        result.push(i)
        continue
      }
      // 二分查找第一个 >= arrI 的位置，替换掉它（贪心：让结尾更小）
      start = 0
      end = result.length - 1
      while (start < end) {
        middle = (start + end) >> 1
        if (arr[result[middle]] < arrI) {
          start = middle + 1
        } else {
          end = middle
        }
      }
      if (arrI < arr[result[start]]) {
        if (start > 0) p[i] = result[start - 1]
        result[start] = i
      }
    }
  }

  // 回溯：从 result 的最后一个下标出发，沿 p 反向串成完整序列
  let l = result.length
  let last = result[l - 1]
  while (l-- > 0) {
    result[l] = last
    last = p[last]
  }
  return result
}

// 自测
console.log(getSequence([2, 3, 4, 1])) // [0, 1, 2] → 值 [2,3,4]
console.log(getSequence([3, 1, 2]))    // [1, 2]    → 值 [1,2]
console.log(getSequence([5, 4, 3, 2, 1])) // [4]     → 值 [1]，长度 1（任一单元素都合法，取最后被替换的下标）
\`\`\`

### 5.4 复杂度拆解

| 步骤 | 复杂度 | 说明 |
|------|--------|------|
| 外层遍历 | O(k) | k 为乱序区长度 |
| 内层二分 | O(log k) | 对 \`result\` 做二分，\`result\` 长度 ≤ k |
| 回溯构造 | O(k) | 沿 \`p\` 走一遍 |
| **总计** | **O(k log k)** | 空间 O(k)（\`result\` + \`p\`） |

注意一个容易说错的点：\`result\` 在循环过程中**并不是最终答案**，它只是「各长度下的最优结尾下标」。真正的序列要靠 \`p\` 回溯，这也是 Vue 源码里那段容易看漏的 \`while (l-- > 0)\` 的意义。很多人复述「LIS 用二分 + tails 数组」但讲不出回溯，面试时会露馅。

### 5.5 为什么不用 O(n²) 的 DP

Vue 的目标是「列表 diff 的开销不能反过来成为瓶颈」。O(n²) 在 1000 条列表上就是 100 万次比较，而 O(n log n) 只要约 1 万次。虽然 diff 本身还有 DOM 操作这个更贵的大头，但在纯计算层面没有理由选更差的算法。更何况 \`arrI !== 0\` 的过滤还能把「全新增」的稠密场景直接短路。

---

## 六、与 React diff 的对比

### 6.1 核心差异表

| 维度 | React（Fiber reconcile） | Vue 3（patchKeyedChildren） |
|------|--------------------------|------------------------------|
| **遍历方向** | 单向右扫，\`oldFiber\` / \`newChildren\` 双指针同步前进 | 三段式：前置同步 → 后置同步 → 中间乱序区 |
| **支持的头尾移动** | 不支持「尾→头」「头→尾」的快速命中 | 通过前置/后置两段扫描天然覆盖两端收缩 |
| **乱序处理** | 无全局视角，同 key 直接复用并打 \`Placement\` 标记，随后统一提交 | 建 \`keyToNewIndexMap\`，用 LIS 标定「无需移动」集合 |
| **DOM 移动次数** | 可能产生较多移动（尤其整体逆序） | 理论最少，等于「非 LIS 节点数」 |
| **key 的作用** | 用于 \`Map<key, Fiber>\` 查复用，key 变化视为新建 | 用于 \`isSameVNodeType\` 判定 + 映射查表 |
| **更新粒度** | 组件级（\`shouldComponentUpdate\` / \`memo\` / \`useMemo\` 手动控制） | 组件级 + 节点级（PatchFlags 精确到 text/props/class） |
| **调度** | 可中断的优先级调度（Lane 模型 + 时间切片） | 微任务批量队列，单次同步 patch（Vue 3.4 未引入时间切片） |

### 6.2 一个常见的错误对比

网上流传「React diff 是 O(n)，Vue diff 是 O(n³)」——恰恰说反了。两者都在**同层**做线性或接近线性的比较，都放弃了跨层最优。真正的差异在**乱序段的处理策略**：

- React：遍历新列表，对每个 child 查 \`Map<key, oldFiber>\`，查不到就新建，查得到就 \`updateSlot\`。整个过程是「以新列表为驱动，逐个复用」，**没有**判断「哪些节点可以不动」的全局步骤，因此会在 commit 阶段产生较多 \`Placement\` 副作用。
- Vue3：显式求 LIS，把「不动」集合最大化，只对剩余节点做 \`insertBefore\`。

这也是为什么在「整体倒序」「中间大幅重排」这类基准里，Vue3 的 DOM 操作次数更少。反过来说，React 的优势在**可中断渲染**：diff 过程可以被更高优先级的更新打断（并发特性），长列表 reconcile 不会阻塞交互。这两个优化方向是正交的——一个优化「单次提交的 DOM 操作数」，一个优化「主线程的响应性」。

### 6.3 面试时的诚实表述

如果面试官要求「一句话说清区别」，可以这样答：

> React diff 是「以新列表驱动、同 key 复用、不做全局移动优化」的单向 reconcile；Vue3 diff 是「两端同步收缩 + 中间乱序区求 LIS 最小移动」的三段式。前者把成本花在调度与可中断性上，后者把成本花在单次提交的 DOM 操作数上。

不要为了「更高级」而硬说谁更快——脱离了具体场景（列表长度、乱序程度、更新频率、是否并发）的比较都是耍流氓。

---

## 面试可讲点

1. **快速 diff 为什么是三段式？**
   - 问题：双端对比在两端都对不上的乱序场景下退化成「逐个搬」，缺少全局最优视角。
   - 方案：先从头同步前缀、再从尾同步后缀（零内存、纯线性，覆盖绝大多数真实更新），只有剩余乱序区才建 \`key → newIndex\` 映射并求 LIS。
   - 取舍：多了一个分支结构，换来常见路径零开销、极端路径近似最优；\`insertBefore\` 次数从「乱序节点数」降到「非 LIS 节点数」。

2. **LIS 为什么等价于最少移动？**
   - 问题：怎么证明 LIS 就是最优移动方案。
   - 方案：\`newIndexToOldIndex\` 的下标是新位置、值是旧位置；值递增意味着这些节点旧相对顺序与新一致，可以原地不动。最大化不动集合 = 最小化移动集合，这正是 LIS 的定义。
   - 取舍：LIS 只保证「移动次数最少」，不保证「单次移动代价最小」；在 DOM 里 \`insertBefore\` 的代价与位置相关，但由于节点复用已由 key 保证，继续优化边际收益极低。

3. **key 的本质是什么？**
   - 问题：为什么不能用 index 当 key。
   - 方案：key 提供的是**身份**而非**位置**，diff 从「按位置猜测」变成「按身份确认」；index 在插入/排序时与身份脱钩，等于把 key 降级为无 key。
   - 取舍：key 必须全局唯一且稳定，用随机数或 \`Math.random()\` 会退化为每次都新建，cost 比 index 更差。

4. **Vue3 的 diff 真的比 React 快吗？**
   - 问题：如何避免落入「谁更快」的营销话术。
   - 方案：Vue3 优化的是单次 DOM 提交量（LIS + PatchFlags + 静态提升），React 优化的是主线程响应性（Lane + 时间切片 + 并发渲染）。两者优化目标正交。
   - 取舍：Vue3 的单次 patch 是同步不可中断的，超大列表更新可能卡顿一帧；React 的并发渲染则要付出双缓冲树（current / workInProgress）的内存与实现复杂度成本。

5. **Vue3 没有跨层 diff 会丢状态吗？**
   - 问题：把节点跨父容器移动时，状态为什么消失。
   - 方案：同层假设下，跨层被拆成「unmount 旧 + mount 新」，组件实例与 DOM 状态（如 input 光标、滚动位置）不保留。
   - 取舍：这是 O(n) 复杂度的必要代价；需要保留状态时应改用 \`Teleport\`、\`KeepAlive\` 或在数据层承载状态，而不是指望 diff。

6. **LIS 的面试陷阱：为什么 \`result\` 不是答案？**
   - 问题：很多人只会背「二分 + tails 数组」。
   - 方案：\`result\` 只保存每个长度下的最优结尾下标，元素会被后续更小的值替换，长度正确但内容可能错位；必须靠 \`p\` 数组回溯才能得到真实序列。
   - 取舍：回溯多 O(k) 时间与 O(k) 空间，但换来可用的具体下标集合；Vue 用 \`Set\` 包装以支持 O(1) 判断「是否在 LIS 中」。

---

> **更新日志**
> - 2026-12-09: 首版，覆盖 vdom 定位、同层假设、Vue2 双端对比、Vue3 快速 diff、LIS 实现与 React 对比
`;export{n as default};
