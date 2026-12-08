const n=`---
title: "React 源码核心：Fiber 架构、响应式原理、Diff 算法"
category: "React"
tags: ["react", "fiber", "diff", "reactive", "virtual-dom", "concurrent-mode"]
difficulty: "高"
---

# React 源码核心：Fiber 架构、响应式原理、Diff 算法

> **本文目标**：从 React 源码层面，彻底讲清 Fiber 架构的设计动机、Diff 算法的运行时行为、以及状态更新驱动渲染的完整链路。  
> **面试定位**：P6/P7+ 级前端岗位的核心考察点，区分"用过 React"和"理解 React"的关键分水岭。

---

## 目录

1. [从问题出发：为什么需要重写 React？](#一从问题出发为什么需要重写-react)
2. [Fiber 架构详解](#二fiber-架构详解)
3. [Diff 算法源码级分析](#三diff-算法源码级分析)
4. [响应式原理：从 setState 到 DOM 更新的完整链路](#四响应式原理从-setstate-到-dom-更新的完整链路)
5. [Hooks 源码原理](#五hooks-源码原理)
6. [面试视角：常见追问与回答层次](#六面试视角常见追问与回答层次)
7. [最佳实践：Do's and Don'ts](#七最佳实践-dos-and-donts)
8. [总结与知识图谱](#八总结与知识图谱)

---

## 一、从问题出发：为什么需要重写 React？

### 1.1 Stack Reconciler 的瓶颈（React 15）

在 React 16 之前，Reconciliation（协调）过程是 **同步递归** 的：

\`\`\`javascript
// React 15 的递归协调（伪代码）
function reconcile(parentDom, oldChildren, newChildren) {
  // 一旦开始，无法中断！
  for (let i = 0; i < newChildren.length; i++) {
    // 递归比较，调用栈不断加深
    if (typeof newChildren[i] === 'object') {
      reconcile(parentDom, oldChildren[i], newChildren[i]);
    }
  }
}
\`\`\`

**问题表现**：

| 场景 | 用户体验 |
|------|---------|
| 组件树庞大（数百个组件） | JS 主线程占用 > 50ms，页面掉帧 |
| 用户输入与渲染冲突 | 输入卡顿，光标跳跃 |
| 动画与更新竞争 | 动画卡顿，丢帧 |
| 优先级无法区分 | 紧急操作被长任务阻塞 |

> **关键词**：调用栈深度不可控、无优先级调度、无法中断

### 1.2 React 16 的设计目标

\`\`\`
React 15                    React 16+
─────────────               ─────────────
递归（Recursion）      →    链表遍历（Linked List Traversal）
不可中断              →    可中断 + 恢复
单一递归栈            →    优先级调度（Lanes）
全部同步              →    同步 + 并发模式
\`\`\`

---

## 二、Fiber 架构详解

### 2.1 Fiber 节点：从 Virtual DOM 到 Fiber 的映射

**面试关键词**：Virtual DOM 是 Plain Object，Fiber 是带调度元信息的扩展节点

Virtual DOM（React Element）与 Fiber 节点的关系：

\`\`\`javascript
// ⚪ Virtual DOM（React Element）—— 描述一次渲染
{
  type: 'div',
  props: { className: 'container', children: [...] },
  key: null,
  ref: null,
}

// ⚫ Fiber 节点 —— 描述组件实例及其工作单元
{
  // ---- 节点信息 ----
  tag: HostComponent,        // WorkTag：0=FunctionComponent, 5=HostComponent, 6=HostText...
  type: 'div',               // 与 React Element 的 type 一致
  key: null,
  elementType: 'div',

  // ---- DOM 引用 ----
  stateNode: divElement,     // 指向真实 DOM 节点

  // ---- 链表结构（替代递归的关键）----
  return: FiberNode | null,  // 父节点（"return"指执行完返回哪）
  child: FiberNode | null,   // 第一个子节点
  sibling: FiberNode | null, // 下一个兄弟节点
  index: 0,                  // 在兄弟节点中的位置

  // ---- 双缓冲 ----
  alternate: FiberNode | null, // 指向 current ⬌ workInProgress 对应的节点

  // ---- 数据缓存 ----
  pendingProps: {},          // 新传入的 props
  memoizedProps: {},         // 上一次渲染的 props（用于浅比较）
  memoizedState: {},         // 上一次渲染的 state（Hooks 链表挂在这里）

  // ---- 副作���标记 ----
  flags: Update | Placement | Deletion, // 本次更新需要执行的操作
  subtreeFlags: Flags,       // 子树中的 flags 汇总（React 18 优化）
  deletions: [] | null,     // 需要删除的子节点

  // ---- 调度元信息 ----
  lanes: Lanes,              // 本次更新的优先级
  childLanes: Lanes,         // 子树的优先级（用于跳过无需更新的子树）

  // ---- 更新队列 ----
  updateQueue: UpdateQueue | null, // 存放 setState 产生的 Update 对象
}
\`\`\`

**理解关键**：Fiber 节点 = React Element + 调度元数据 + 链表指针 + 双缓冲引用

### 2.2 链表结构如何替代递归？

**递归的缺点**：调用栈由 JS 引擎管理，外部无法控制。

\`\`\`javascript
// 递归：调用栈深度 = 组件树深度
function render(component) {
  update(component);          // 当前组件
  component.children.forEach(child => render(child)); // 递归子组件
  complete(component);        // 全部子组件完成后再回来
}
// 调用栈: render(A) → render(B) → render(C) → ... 无法中断
\`\`\`

**Fiber 链表**：用显式的父-子-兄弟指针，让遍历变成迭代：

\`\`\`javascript
// Fiber 树的链表结构
        Fiber A (root)
        /          \\
  Fib B           Fib C
  /    \\              \\
Fib D  Fib E          Fib F

// 遍历顺序（深度优先 + 后续处理）：
A → beginWork(A)
  → B → beginWork(B)
    → D → beginWork(D) → completeWork(D)
    → E → beginWork(E) → completeWork(E)
  → completeWork(B)
  → C → beginWork(C)
    → F → beginWork(F) → completeWork(F)
  → completeWork(C)
→ completeWork(A)

// 遍历实现：通过 child / sibling / return 指针
function workLoop() {
  while (nextUnitOfWork !== null) {
    nextUnitOfWork = performUnitOfWork(nextUnitOfWork);
    // 每次循环检查是否需要让出线程
    if (shouldYield()) break;
  }
}
\`\`\`

> **💡 面试加分点**：Fiber 遍历是"先深度遍历子节点到底，再回溯兄弟节点"的 DFS（深度优先搜索），通过链表显式维护遍历状态，所以可以在任意节点中断，再用 \`nextUnitOfWork\` 恢复。

### 2.3 工作循环（Work Loop）—— 调度的心脏

\`\`\`javascript
// React 内部的核心工作循环（简化版源码）
let workInProgress = null;      // 当前正在处理的 Fiber 节点
let rootFiber = null;          // 根 Fiber

// 入口
function scheduleUpdateOnFiber(fiber) {
  const root = markUpdateLaneFromFiberToRoot(fiber);
  ensureRootIsScheduled(root);
}

function ensureRootIsScheduled(root) {
  // 根据本次更新的优先级（lane），选择同步还是并发调度
  if (lane === SyncLane) {
    performSyncWorkOnRoot(root);      // 同步：一次性完成
  } else {
    scheduleCallback(ConcurrentPriority, () => {
      performConcurrentWorkOnRoot(root); // 并发：可中断
    });
  }
}

// ---------- Render 阶段（Reconciliation） ----------
function performConcurrentWorkOnRoot(root) {
  // 初始化 workInProgress 树（从 current 复制）
  workInProgress = createWorkInProgress(root.current, null);

  // 进入工作循环
  workLoopConcurrent();

  // 如果未完成就被中断，重新调度自己
  if (workInProgress !== null) {
    scheduleCallback(ConcurrentPriority, performConcurrentWorkOnRoot.bind(null, root));
  }

  // 全部完成 → 进入 Commit 阶段
  finishConcurrentRender(root);
}

function workLoopConcurrent() {
  while (workInProgress !== null && !shouldYield()) {
    performUnitOfWork(workInProgress);
  }
}

function workLoopSync() {
  // 同步版本：不检查 shouldYield()
  while (workInProgress !== null) {
    performUnitOfWork(workInProgress);
  }
}

// ---------- 处理单个工作单元 ----------
function performUnitOfWork(unitOfWork) {
  const current = unitOfWork.alternate;

  // 1. beginWork：处理当前节点，返回第一个子节点
  //    - 对比 props，决定是否需要更新
  //    - 协调子节点（Diff），生成新的子 Fiber
  const next = beginWork(current, unitOfWork, renderLanes);

  // 把 memoizedProps 更新为 pendingProps
  unitOfWork.memoizedProps = unitOfWork.pendingProps;

  if (next === null) {
    // 2. 没有子节点 → completeUnitOfWork（向上回溯）
    completeUnitOfWork(unitOfWork);
  } else {
    // 有子节点 → 继续处理子节点（DFS 向下）
    workInProgress = next;
  }
}

function completeUnitOfWork(unitOfWork) {
  // 不断回溯，直到找到一个有 sibling 的节点
  while (true) {
    const returnFiber = unitOfWork.return;
    const siblingFiber = unitOfWork.sibling;

    // 执行 completeWork：收集副作用、构建 DOM 等
    completeWork(unitOfWork);

    // 把当前 Fiber 的 flags 交给父节点（effect list 串联）
    if (returnFiber !== null) {
      appendAllReturns(returnFiber, unitOfWork);
    }

    if (siblingFiber !== null) {
      // 有兄弟节点 → 处理兄弟（DFS 转向）
      workInProgress = siblingFiber;
      return;
    } else if (returnFiber !== null) {
      // 没有兄弟 → 回溯到父节点
      unitOfWork = returnFiber;
      continue;
    } else {
      // 回到根节点 → 完成
      workInProgress = null;
      return;
    }
  }
}
\`\`\`

> **采访加分点**：\`beginWork\` 是"向下"阶段（递），\`completeWork\` 是"向上"阶段（归）。beginWork 处理节点自身，返回子节点；completeWork 构建 DOM 属性、收集副作用链。

### 2.4 双缓冲机制（Double Buffering）

\`\`\`
        current tree（屏幕上显示的内容）
              │
         FiberRoot
              │
        RootFiber(current)
         /           \\
    HeaderFiber      MainFiber
    (current)        (current)

              │ alternate 指针
              ▼

        workInProgress tree（内存中构建）
              │
         FiberRoot
              │
        RootFiber(workInProgress)
         /           \\
    HeaderFiber     MainFiber
    (workInProgress) (workInProgress)

              │ 构建完成后，切换 root.current
              ▼

        workInProgress 树成为新的 current 树
        旧的 current 树变为下次的 workInProgress
\`\`\`

**关键源码**：

\`\`\`javascript
function createWorkInProgress(current, pendingProps) {
  let workInProgress = current.alternate;

  if (workInProgress === null) {
    // 首次渲染：创建新的 Fiber 节点
    workInProgress = createFiber(current.tag, pendingProps, current.key);
    workInProgress.elementType = current.elementType;
    workInProgress.type = current.type;
    workInProgress.stateNode = current.stateNode;
    workInProgress.alternate = current;
    current.alternate = workInProgress;
  } else {
    // 复用已有的 alternate 节点（对象复用，减少 GC）
    workInProgress.pendingProps = pendingProps;
    workInProgress.flags = NoFlags;
    workInProgress.subtreeFlags = NoFlags;
    workInProgress.deletions = null;
  }

  // 复制关键字段
  workInProgress.child = current.child;
  workInProgress.sibling = current.sibling;
  workInProgress.memoizedProps = current.memoizedProps;
  workInProgress.memoizedState = current.memoizedState;
  workInProgress.updateQueue = current.updateQueue;

  return workInProgress;
}
\`\`\`

**为什么叫双缓冲**？—— 类似图形学中"显示一个，画另一个"，避免用户看到半构建的状态。

### 2.5 优先级调度：Lane 模型

React 18 用 **31 位二进制位** 表示的 Lane（车道）模型取代了之前的 expirationTime：

\`\`\`javascript
// Lane 模型（每个 bit 代表一个车道，位数越低优先级越高）
export const NoLane = /*                */ 0b0000000000000000000000000000000;
export const SyncLane = /*              */ 0b0000000000000000000000000000001;
export const InputContinuousLane = /*   */ 0b0000000000000000000000000000010;
export const DefaultLane = /*           */ 0b0000000000000000000000000000100;
export const TransitionLane1 = /*       */ 0b0000000000000000000000000010000;
// ... 更多 lane，最高位是 IdleLane
export const IdleLane = /*              */ 0b0100000000000000000000000000000;
\`\`\`

**Lane 设计的关键优势**：

| 特性 | expirationTime（旧） | Lane（新） |
|------|-------------------|-----------|
| 表示方式 | 单个时间戳数字 | 31 位的 bitmask |
| 批量更新 | 手动合并 | \`batchedUpdates\` → 按位或合并 |
| 优先级比较 | 数字大小比较 | 位运算（\`＜＜\`）更快 |
| 中断恢复 | 重新计算时间 | 保留原 lane，按位恢复 |
| 饥饿处理 | 手动处理 | 内置 \`markStarvedLanesAsExpired\` |

\`\`\`javascript
// Lane 的核心操作（位运算）
function includesSomeLane(a, b) {
  return (a & b) !== NoLane;
}

function isSubsetOfSubtree(a, b) {
  return (a & b) === a;
}

function mergeLanes(a, b) {
  return a | b;  // 按位或合并优先级
}

function pickArbitraryLane(lanes) {
  // 取最低位（优先级最高）
  return lanes & -lanes;
}
\`\`\`

**面试问答**：什么是 Lane 的"饥饿"问题？

> 低优先级任务一直得不到执行 → 内置 \`markStarvedLanesAsExpired\` 机制将等待过久的 lane 提升为同步执行，防止饿死。

---

## 三、Diff 算法源码级分析

### 3.1 三个策略假设（回到基础）

\`\`\`
通用 Diff 算法复杂度：O(n³)
  └── 两棵树之间最小的编辑距离

React 的三个策略假设 —— 将复杂度降为 O(n)：
  1️⃣ 不同类型的元素 = 不同的树（类型决定树结构）
  2️⃣ key 标识子节点身份
  3️⃣ 只比较同级节点

面试关键词：三个假设是"工程取舍"，不是理论最优
\`\`\`

### 3.2 beginWork 中的入口判断

\`\`\`javascript
// packages/react-reconciler/src/ReactFiberBeginWork.js
function beginWork(current, workInProgress, renderLanes) {
  // ---- 关键优化：检查是否需要更新 ----
  // 如果 current 存在（非首次渲染），且新旧 props 相同
  // 且没有优先级待处理 → 跳过整个子树
  if (current !== null) {
    const oldProps = current.memoizedProps;
    const newProps = workInProgress.pendingProps;

    // 如果 props 和 context 都没变，且没有 lane 待处理 → bailout
    if (oldProps === newProps && !hasLegacyContextChanged()) {
      const hasScheduledUpdateOrContext = checkScheduledUpdateOrContext(
        current, renderLanes,
      );
      if (!hasScheduledUpdateOrContext) {
        // bailout：直接复用子树，不进入 reconcile
        return bailoutOnAlreadyFinishedWork(current, workInProgress, renderLanes);
      }
    }
  }

  // ---- 根据组件类型执行对应的更新逻辑 ----
  switch (workInProgress.tag) {
    case FunctionComponent: {
      const Component = workInProgress.type;
      const resolvedProps = workInProgress.pendingProps;
      return updateFunctionComponent(current, workInProgress, Component, resolvedProps, renderLanes);
    }
    case ClassComponent:
      return updateClassComponent(current, workInProgress, ...);
    case HostComponent:
      return updateHostComponent(current, workInProgress, ...);
    case Fragment:
      return updateFragment(current, workInProgress, ...);
    // ... 其他类型
  }
}
\`\`\`

**面试加分点**：\`bailoutOnAlreadyFinishedWork\` 是 React 的核心优化机制——如果当前节点无需更新，React **不会递归它的子节点**，直接复用整个子树。

\`\`\`javascript
function bailoutOnAlreadyFinishedWork(current, workInProgress, renderLanes) {
  // 检查子树的 childLanes 是否有待处理的更新
  if (!includesSomeLane(renderLanes, workInProgress.childLanes)) {
    // 子树也没有更新 → 完全跳过，不产生任何工作
    return null;
  }
  // 子树有更新 → 克隆子节点，但不处理当前节点
  cloneChildFibers(current, workInProgress);
  return workInProgress.child;
}
\`\`\`

### 3.3 reconcileChildFibers：核心 Diff 实现

这是 Diff 算法的 **心脏**。当 beginWork 确定节点需要更新后，调用此函数协调其子节点。

\`\`\`javascript
// packages/react-reconciler/src/ReactChildFiber.js
function reconcileChildFibers(returnFiber, currentFirstChild, newChild, lanes) {
  // ---- 根据新子节点的类型分派不同的处理策略 ----

  // 场景 1：新子节点是 Fragment
  if (typeof newChild === 'object' && newChild.type === REACT_FRAGMENT_TYPE) {
    // ...
  }

  // 场景 2：新子节点是单一 React Element（对象）
  if (typeof newChild === 'object' && newChild.$$typeof === REACT_ELEMENT_TYPE) {
    return placeSingleChild(
      reconcileSingleElement(returnFiber, currentFirstChild, newChild, lanes)
    );
  }

  // 场景 3：新子节点是数组（列表渲染）
  if (isArray(newChild)) {
    return reconcileChildrenArray(
      returnFiber, currentFirstChild, newChild, lanes
    );
  }

  // 场景 4：新子节点是文本/数字
  if (typeof newChild === 'string' || typeof newChild === 'number') {
    return reconcileSingleTextNode(returnFiber, currentFirstChild, newChild, lanes);
  }

  // 场景 5：新子节点为 null/undefined → 删除
  return deleteRemainingChildren(returnFiber, currentFirstChild);
}
\`\`\`

**每种情况的处理**：

| 新子节点类型 | 处理函数 | 说明 |
|------------|---------|------|
| 单个 Element | \`reconcileSingleElement\` | 通过 key + type 匹配旧节点 |
| 数组 | \`reconcileChildrenArray\` | 列表 Diff（核心考点） |
| 文本/数字 | \`reconcileSingleTextNode\` | 直接替换文本内容 |
| null/undefined | \`deleteRemainingChildren\` | 标记所有旧子节点为删除 |

### 3.4 reconcileChildrenArray：列表 Diff 源码详解

\`\`\`javascript
// ⭐ 最核心的 Diff 算法 —— 列表子节点对比
function reconcileChildrenArray(returnFiber, currentFirstChild, newChildren, lanes) {
  // ---- 准备工作 ----
  let resultingFirstChild = null;  // 结果链表的头节点
  let previousNewFiber = null;     // 上一个处理完的新 Fiber
  let oldFiber = currentFirstChild; // 当前正在处理的旧 Fiber
  let lastPlacedIndex = 0;         // 上次放置的位置（用于判断是否需要移动）
  let newIdx = 0;                  // 新子节点数组的索引
  let nextOldFiber = null;

  // ---- 阶段 1：从头部开始遍历旧+新节点，处理 key 匹配的情况 ----
  // 优化场景：列表项在头部没有变化时（Append 场景）
  for (; oldFiber !== null && newIdx < newChildren.length; newIdx++) {
    // 如果旧节点 index 不等于当前 newIdx，提前退出
    if (oldFiber.index > newIdx) {
      nextOldFiber = oldFiber;
      oldFiber = null;
    } else {
      nextOldFiber = oldFiber.sibling;
    }

    // 尝试复用节点（比较 key 和 type）
    const newFiber = updateSlot(returnFiber, oldFiber, newChildren[newIdx], lanes);

    if (newFiber === null) {
      // key 不匹配 → 退出头部遍历
      if (oldFiber === null) {
        oldFiber = nextOldFiber;
      }
      break;
    }

    if (oldFiber && newFiber.alternate === null) {
      // 旧节点被复用，但更新后没挂在 alternate 上 → 删除旧节点
      deleteChild(returnFiber, oldFiber);
    }
    lastPlacedIndex = placeChild(newFiber, lastPlacedIndex, newIdx);
    previousNewFiber = newFiber;
    oldFiber = nextOldFiber;
  }

  // ---- 阶段 2：旧节点全部用完，新节点还有剩余（纯新增场景）----
  if (oldFiber === null) {
    for (; newIdx < newChildren.length; newIdx++) {
      const newFiber = createChild(returnFiber, newChildren[newIdx], lanes);
      if (newFiber === null) continue;
      lastPlacedIndex = placeChild(newFiber, lastPlacedIndex, newIdx);
      // 串联到结果链表中
      if (previousNewFiber === null) {
        resultingFirstChild = newFiber;
      } else {
        previousNewFiber.sibling = newFiber;
      }
      previousNewFiber = newFiber;
    }
    return resultingFirstChild;
  }

  // ---- 阶段 3：新旧都有剩余 → 使用 key 映射表进行移动匹配 ----
  // 将剩余的旧节点建成 key → Fiber 的 Map
  const existingChildren = mapRemainingChildren(returnFiber, oldFiber);

  for (; newIdx < newChildren.length; newIdx++) {
    const newFiber = updateFromMap(
      existingChildren, returnFiber, newIdx, newChildren[newIdx], lanes
    );
    if (newFiber !== null) {
      if (newFiber.alternate !== null) {
        // 这是一个移动操作（复用了旧节点）
        existingChildren.delete(
          newFiber.key === null ? newIdx : newFiber.key
        );
      }
      lastPlacedIndex = placeChild(newFiber, lastPlacedIndex, newIdx);
      if (previousNewFiber === null) {
        resultingFirstChild = newFiber;
      } else {
        previousNewFiber.sibling = newFiber;
      }
      previousNewFiber = newFiber;
    }
  }

  // ---- 阶段 4：删除旧节点中未被复用的 ----
  existingChildren.forEach(child => deleteChild(returnFiber, child));

  return resultingFirstChild;
}
\`\`\`

**面试追问：placeChild 的 lastPlacedIndex 是如何判断需要移动的？**

\`\`\`javascript
// placeChild 的核心逻辑
function placeChild(newFiber, lastPlacedIndex, newIndex) {
  newFiber.index = newIndex;  // 设置在新列表中的位置

  const current = newFiber.alternate;
  if (current !== null) {
    const oldIndex = current.index;  // 旧列表中的位置

    if (oldIndex < lastPlacedIndex) {
      // 旧位置 < 上次放置位置 → 需要移动
      // 例如：旧 [A(0), B(1), C(2)] → 新 [B(1), C(2), A(0)]
      // 处理到 C 时：oldIndex=2, lastPlacedIndex=1 → 不移动
      // 处理到 A 时：oldIndex=0, lastPlacedIndex=2 → A 需要移动到后面
      newFiber.flags |= Placement;
      return lastPlacedIndex;
    } else {
      // 旧位置 >= lastPlacedIndex → 不移动
      // 更新 lastPlacedIndex
      return oldIndex;
    }
  } else {
    // 新节点，无对应的 current → 插入
    newFiber.flags |= Placement;
    return lastPlacedIndex;
  }
}
\`\`\`

**运行示例**：

\`\`\`
旧列表位置: A(0)  B(1)  C(2)  D(3)
新列表排序: B(1)  C(2)  A(0)  D(3)

处理 B：oldIndex=1, lastPlacedIndex=0 → 1 >= 0，不移动，lastPlacedIndex=1
处理 C：oldIndex=2, lastPlacedIndex=1 → 2 >= 1，不移动，lastPlacedIndex=2
处理 A：oldIndex=0, lastPlacedIndex=2 → 0 < 2，需要移动！
处理 D：oldIndex=3, lastPlacedIndex=2 → 3 >= 2，不移动，lastPlacedIndex=3

结果：只有 A 被移动（标记为 Placement）
最终 DOM 操作：将 A 移动到 D 之后
\`\`\`

**为什么只移动一个节点就能完成？**
- 因为 DOM 中 B、C、D 的相对位置已经对，只需要把 A 移到末尾
- React 发现需要移动时，**不动**之前的节点，只把当前节点标记为"插入到新位置"
- 最终 Commit 阶段会按新列表顺序依次处理，**实际上是把 A 重新插入到 D 后面**

### 3.5 完整 Diff 执行流程示例

\`\`\`jsx
// 示例：列表重新排序
function App() {
  const [items, setItems] = useState([
    { id: 1, text: 'A' },
    { id: 2, text: 'B' },
    { id: 3, text: 'C' },
    { id: 4, text: 'D' },
  ]);

  const shuffle = () => {
    setItems([
      { id: 2, text: 'B' },
      { id: 4, text: 'D' },
      { id: 1, text: 'A' },
      { id: 5, text: 'E' },  // 新元素
    ]);
  };

  return (
    <ul>
      {items.map(item => (
        <li key={item.id}>{item.text}</li>
      ))}
    </ul>
  );
}
\`\`\`

**Diff 过程**：

\`\`\`
Step 1: 头部遍历
  new[0]={id:2} vs old[0]={id:1} → key 不匹配! 跳出头部遍历

Step 2: 建立老节点 key 映射
  { '1': Fiber(A), '2': Fiber(B), '3': Fiber(C), '4': Fiber(D) }

Step 3: 遍历新节点，按 key 匹配
  new[0] '2' → 匹配 old B(位置1) → oldIndex=1 > lastPlacedIndex=0 → 不移动, lastPlacedIndex=1
  new[1] '4' → 匹配 old D(位置3) → oldIndex=3 > lastPlacedIndex=1 → 不移动, lastPlacedIndex=3
  new[2] '1' → 匹配 old A(位置0) → oldIndex=0 < lastPlacedIndex=3 → 需要移动!
  new[3] '5' → 无匹配 → 新建节点

Step 4: 删除未用到的旧节点
  删除 C(id:3)

最终操作：
  - 移动 A(id:1) 到新位置
  - 创建 E(id:5)
  - 删除 C(id:3)
  - B、D 复用（仅移动 A，B 和 D 原地不动，但 A 被标记为 Placement）
\`\`\`

---

## 四、响应式原理：从 setState 到 DOM 更新的完整链路

### 4.1 setState 触发链路（逐层源码解析）

\`\`\`javascript
// 完整调用栈（从用户调用到 DOM 更新）

// 第 1 层：用户调用
setState(newState);
// 或
setState(prev => prev + 1);

// 第 2 层：enqueueSetState（类组件）
// packages/react-reconciler/src/ReactFiberClassComponent.js
const classComponentUpdater = {
  enqueueSetState(inst, payload, callback) {
    const fiber = getInstance(inst);  // 获取对应的 Fiber 节点
    const update = createUpdate(eventTime, lane);  // 创建 Update 对象
    update.payload = payload;  // payload 可能是对象或函数

    // 将 Update 追加到 fiber.updateQueue 的环形链表中
    enqueueUpdate(fiber, update, lane);

    // 开始调度
    const root = scheduleUpdateOnFiber(fiber, lane, eventTime);
    if (root !== null) {
      entangleTransitions(root, fiber, lane);
    }
  }
};

// 第 3 层：scheduleUpdateOnFiber
// packages/react-reconciler/src/ReactFiberWorkLoop.js
function scheduleUpdateOnFiber(fiber, lane, eventTime) {
  // 从当前 Fiber 一路向上遍历到 FiberRoot
  // 沿途将 lane 合并到每个祖先节点的 childLanes 中
  const root = markUpdateLaneFromFiberToRoot(fiber, lane);

  if (root === null) return null;

  // 标记根节点有更新等待处理
  markRootUpdated(root, lane, eventTime);

  // 检查这是否是同步更新
  if (lane === SyncLane) {
    // 同步更新：立即执行
    performSyncWorkOnRoot(root);
  } else {
    // 异步/并发更新：通过 Scheduler 调度
    ensureRootIsScheduled(root, eventTime);
  }
}

// 第 4 层：向上遍历标记 lane
function markUpdateLaneFromFiberToRoot(sourceFiber, lane) {
  sourceFiber.lanes = mergeLanes(sourceFiber.lanes, lane);  // 标记当前节点
  let alternate = sourceFiber.alternate;
  if (alternate !== null) {
    alternate.lanes = mergeLanes(alternate.lanes, lane);
  }

  // 向上遍历父节点，标记 childLanes
  let node = sourceFiber.return;
  while (node !== null) {
    node.childLanes = mergeLanes(node.childLanes, lane);
    alternate = node.alternate;
    if (alternate !== null) {
      alternate.childLanes = mergeLanes(alternate.childLanes, lane);
    }
    node = node.return;
  }

  // 到达 FiberRoot
  return sourceFiber.stateNode;
}

// 第 5-7 层：performSyncWorkOnRoot → workLoopSync → performUnitOfWork
// （详见本文 2.3 节的工作循环）

// 第 8 层：beginWork → reconcileChildren → 产生新的 Fiber 树
// （Diff 算法执行位置）

// 第 9 层：Commit 阶段
// packages/react-reconciler/src/ReactFiberCommitWork.js
function commitRoot(root) {
  const finishedWork = root.finishedWork;

  // 1. before mutation 阶段
  //    - 调用 getSnapshotBeforeUpdate
  //    - 调度 useEffect

  // 2. mutation 阶段（操作 DOM！）
  //    - 遍历 effectList
  //    - 执行 Placement（插入/移动）
  //    - 执行 Update（属性更新）
  //    - 执行 Deletion（删除，会执行 componentWillUnmount）

  // 3. layout 阶段（DOM 已更新）
  //    - 调用 componentDidMount/Update
  //    - 赋值 useLayoutEffect 的回调
}
\`\`\`

### 4.2 Update 与 UpdateQueue 的数据结构

\`\`\`javascript
// packages/react-reconciler/src/ReactFiberClassUpdateQueue.js

// 单个更新对象
{
  eventTime: number,          // 创建时间
  lane: Lane,                  // 优先级
  tag: UpdateState,            // 类型：UpdateState | ReplaceState | ForceUpdate | CaptureUpdate
  payload: any,                // setState 传入的值
  callback: Function | null,   // setState 的回调
  next: Update | null,         // 下一个 Update（单向链表）
}

// 更新队列（在 Fiber 节点上）
{
  baseState: State,            // 本次更新开始前的基准状态
  firstBaseUpdate: Update,     // 环形链表的头
  lastBaseUpdate: Update,      // 环形链表的尾
  shared: {
    pending: Update | null,    // 尚未处理的 Update（也是环形链表）
  },
  callbacks: Array | null,     // setState 回调数组
}
\`\`\`

**Update 的合并处理**：

\`\`\`javascript
// 多次 setState → 合并为一个更新
function processUpdateQueue(workInProgress, props, renderLanes) {
  const queue = workInProgress.updateQueue;
  let newState = queue.baseState;

  // 遍历 Update 链表，合并状态
  let update = queue.shared.pending;
  if (update !== null) {
    do {
      const payload = update.payload;

      if (typeof payload === 'function') {
        // setState(prev => prev + 1) → 函��式更新
        newState = payload(newState);
      } else {
        // setState({ count: 1 }) → 对象合并
        newState = { ...newState, ...payload };
      }

      update = update.next;
    } while (update !== null && update !== queue.shared.pending);
  }

  workInProgress.memoizedState = newState;
}
\`\`\`

> **面试问答**：为什么连续两次 \`setState({count: 1})\` 在同步代码中只触发一次渲染？

\`\`\`javascript
// React 18 自动批处理
function handleClick() {
  setCount(c => c + 1);  // 函数式 → 入队
  setCount(c => c + 1);  // 函数式 → 入队
  setFlag(true);          // 入队
  // 所有这些 Update 被放入同一个 UpdateQueue
  // 在 processUpdateQueue 中全部合并计算
  // 最终只触发一次 Reconciliation
}

// React 18 之前（部分场景不批处理）
// 在 Promise/setTimeout 中，每次 setState 独立触发一次渲染
\`\`\`

### 4.3 调度器（Scheduler）的工作原理

\`\`\`javascript
// packages/scheduler/src/Scheduler.js（简化）

// 任务优先级映射
const taskPriorityToLane = {
  ImmediatePriority: 1,     // 同步，立即执行（如点击事件）
  UserBlockingPriority: 2,  // 用户阻塞（如输入、悬停）
  NormalPriority: 3,        // 普通优先级
  LowPriority: 4,           // 低优先级
  IdlePriority: 5,          // 空闲时执行
};

// 调度任务
function scheduleCallback(priorityLevel, callback) {
  // 1. 计算任务过期时间（按优先级）
  const currentTime = getCurrentTime();
  let startTime;
  let timeout;

  switch (priorityLevel) {
    case ImmediatePriority:
      timeout = -1;           // 同步
      break;
    case UserBlockingPriority:
      timeout = 250;          // 250ms 内需要响应
      break;
    case NormalPriority:
      timeout = 5000;
      break;
    case LowPriority:
      timeout = 10000;
      break;
    case IdlePriority:
      timeout = maxSigned31BitInt;
      break;
  }

  const task = {
    callback,
    priorityLevel,
    startTime,
    expirationTime: startTime + timeout,
    sortIndex: expirationTime,
  };

  // 2. 将任务插入最小堆（按过期时间排序）
  push(taskQueue, task);

  // 3. 请求宿主环境调度
  // 浏览器 → requestHostCallback → MessageChannel
  // Node.js → setImmediate
  // 其他 → setTimeout
  requestHostCallback(flushWork);
}

// 工作循环（宿主环境调度）
function flushWork(hasTimeRemaining, initialTime) {
  try {
    return workLoop(hasTimeRemaining, initialTime);
  } finally {
    // ...
  }
}

function workLoop(hasTimeRemaining, initialTime) {
  let currentTask = peek(taskQueue);
  while (currentTask !== null) {
    // 检查是否需要让出主线程
    if (currentTask.expirationTime > currentTime && !hasTimeRemaining) {
      // 还没有过期，而且时间片用完 → 中断
      break;
    }

    const callback = currentTask.callback;
    const continuationCallback = callback();

    if (typeof continuationCallback === 'function') {
      // 任务未完成，返回 continuation
      currentTask.callback = continuationCallback;
    } else {
      // 任务完成，弹出
      pop(taskQueue);
    }

    currentTask = peek(taskQueue);
  }

  // 如果还有任务未完成，继续等待下一次调度
  if (currentTask !== null) {
    return true;  // 有未完成的工作
  }
  return false;
}
\`\`\`

---

## 五、Hooks 源码原理

### 5.1 为什么 Hooks 不能写在条件语句中？

\`\`\`javascript
// ❌ 错误：hooks 写在条件语句中
function MyComponent() {
  const [count, setCount] = useState(0);  // hook 1
  if (count > 0) {
    const [flag, setFlag] = useState(false);  // hook 2（有时存在，有时不存在）
  }
  const [name, setName] = useState('');  // hook 3

  // 第一次渲染：hooks = [hook1, hook2, hook3]
  // 第二次渲染（count>0）：hooks = [hook1, hook2, hook3] ✅
  // 第二次渲染（count≤0）：hooks = [hook1, hook3] ❌ 序号错乱！
}
\`\`\`

**源码层面的原因**：

\`\`\`javascript
// packages/react-reconciler/src/ReactFiberHooks.js

// Hooks 在 Fiber 节点上是以单向链表存储的
{
  memoizedState: {   // Fiber.memoizedState 指向第一个 Hook
    memoizedState: 0,        // 当前值（对于 useState 就是 state）
    baseState: 0,            // 基准值
    baseQueue: null,         // 待处理的更新
    queue: { ... },          // 更新队列
    next: {                   // 指向下一个 Hook
      memoizedState: false,
      baseState: false,
      next: {
        memoizedState: '',
        next: null,
      },
    },
  },
}

// 每次渲染时，按顺序读取 Hook 链表
function renderWithHooks(current, workInProgress, Component, props, lanes) {
  // 重置 next pointer
  currentlyRenderingFiber = workInProgress;
  workInProgress.memoizedState = null;  // 清空，重新构建
  workInProgress.updateQueue = null;

  // 将 Hooks 的 dispatcher 设置为 mount 阶段 或 update 阶段
  ReactCurrentDispatcher.current =
    current === null || current.memoizedState === null
      ? HooksDispatcherOnMount    // 初次挂载
      : HooksDispatcherOnUpdate;  // 更新阶段

  // 执行函数组件，内部 useState/useEffect 等 hooks 会调用对应 dispatcher
  let children = Component(props, secondArg);

  // 渲染完成后，清理
  // 此时 hooks 链表已经构建完毕
  currentlyRenderingFiber = null;
  currentHook = null;
  workInProgressHook = null;

  return children;
}
\`\`\`

**为什么必须序号一致？**

\`\`\`javascript
// mount 阶段：按调用顺序创建链表
function mountState(initialState) {
  const hook = mountWorkInProgressHook();  // 创建新 Hook 节点，追加到链表尾部
  hook.memoizedState = hook.baseState = initialState;
  // ...
}

// update 阶段：按调用顺序从链表读取
function updateState(initialState) {
  const hook = updateWorkInProgressHook();  // 从链表读取下一个 Hook
  // 读取 hook.memoizedState 等
}

// ❌ 条件语句导致：update 阶段读到的 Hook 序号和 mount 阶段不一致
// React 无法得知你跳过的那个 Hook 的当前值
\`\`\`

### 5.2 useState 源码解析

\`\`\`javascript
function mountState(initialState) {
  // 1. 创建 Hook 节点
  const hook = mountWorkInProgressHook();

  // 2. 初始化状态
  if (typeof initialState === 'function') {
    initialState = initialState();
  }
  hook.memoizedState = hook.baseState = initialState;

  // 3. 创建更新队列
  const queue = {
    pending: null,           // 待处理的 Update 环形链表
    dispatch: null,          // dispatch 方法
    lastRenderedReducer: basicStateReducer,
    lastRenderedState: initialState,
  };
  hook.queue = queue;

  // 4. 创建 dispatch 方法
  const dispatch = queue.dispatch = dispatchSetState.bind(
    null, currentlyRenderingFiber, queue
  );

  return [hook.memoizedState, dispatch];
}

function updateState(initialState) {
  // 1. 获取当前 Hook
  const hook = updateWorkInProgressHook();

  // 2. 执行更新队列中的 Update
  const queue = hook.queue;
  const pending = queue.pending;
  if (pending !== null) {
    const first = pending.next;  // 跳过头节点的 self 引用
    let newState = hook.baseState;
    let update = first;
    do {
      const action = update.action;  // dispatch 传入的值或函数
      if (typeof action === 'function') {
        newState = action(newState);  // 函数式更新：prev => prev + 1
      } else {
        newState = action;            // 直接替换
      }
      update = update.next;
    } while (update !== null && update !== first);
    hook.memoizedState = newState;
    queue.pending = null;
  }

  return [hook.memoizedState, queue.dispatch];
}

// useState 内部的 reducer（和 useReducer 共享同一套机制）
function basicStateReducer(state, action) {
  return typeof action === 'function' ? action(state) : action;
}
\`\`\`

### 5.3 useEffect 的调度时机

\`\`\`javascript
function mountEffect(create, deps) {
  return mountEffectImpl(
    PassiveEffect | HookHasEffect,  // flags
    HookPassive,                     // hookFlags
    create,
    deps,
  );
}

function mountEffectImpl(fiberFlags, hookFlags, create, deps) {
  const hook = mountWorkInProgressHook();
  hook.memoizedState = {
    create,     // 回调函数
    deps,       // 依赖数组
    next: null,
  };

  // 在 Fiber 上标记有 passive effect
  fiber.flags |= fiberFlags;

  // 将 effect 追加到 fiber.updateQueue 上
  // 这样 Commit 阶段就能遍历到它
  pushEffect(hookFlags, create, deps);
}

// Commit 阶段处理 useEffect
function commitHookEffectList(flags, finishedWork) {
  const updateQueue = finishedWork.updateQueue;
  let lastEffect = updateQueue !== null ? updateQueue.lastEffect : null;

  if (lastEffect !== null) {
    const firstEffect = lastEffect.next;
    let effect = firstEffect;
    do {
      if ((effect.tag & flags) === flags) {
        const create = effect.create;
        effect.destroy = create();  // 执行 useEffect 的回调
        // destroy 保存起来，供下一次 effect 清除使用
      }
      effect = effect.next;
    } while (effect !== firstEffect);
  }
}

// 执行时机：Commit 阶段的 layout 之后，浏览器绘制之前
// 通过 scheduleMicrotask 或 Promise.resolve 异步执行
\`\`\`

> **面试加分点**：useEffect 与 useLayoutEffect 的区别在源码中就是 **同步 vs 异步** 执行：
> - \`useEffect\` → \`Passive\` effect → Commit 完成后异步执行（不阻塞浏览器绘制）
> - \`useLayoutEffect\` → 在 Commit 的 layout 阶段同步执行（会阻塞浏览器绘制）

---

## 六、面试视角：常见追问与回答层次

### 6.1 关键词速查

| 关键词 | 说明 | 面试指向 |
|--------|------|---------|
| **O(n³) → O(n)** | 三个策略假设 | 面试开场白必备 |
| **reconcileChildFibers** | 核心 Diff 函数 | 体现出读过源码 |
| **双缓冲** | current ↔ workInProgress | 架构设计题 |
| **beginWork → completeWork** | 递与归的两个阶段 | 面试加分点 |
| **bailout** | 跳过无需更新的子树 | 性能优化认知 |
| **Lane** | 31 位 bitmask 优先级 | 并发模式基础 |
| **lastPlacedIndex** | 列表 Diff 移动判断核心 | 源码级理解 |
| **effectTag → flags** | React 18 的命名变化 | 版本跟进意识 |
| **workInProgress** | 内存中正在构建的 Fiber 树 | 架构理解深度 |
| **scheduleCallback** | 调度器入口 | 调度机制理解 |

### 6.2 分层次回答范例

#### Q：React 的 Diff 算法是如何工作的？

**合格回答（P5）**：
> React 的 Diff 算法基于三个策略：不同类型的元素替换整棵子树、通过 key 标识子节点、只比较同层节点。当状态更新时，React 会递归比较新旧两棵 Virtual DOM 树，计算出最小的 DOM 操作。

**良好回答（P6）**：
> Diff 的核心是 \`reconcileChildFibers\` 函数。对于列表节点，它会先尝试从头部遍历匹配 key，匹配不上再用 key 映射表做移动匹配，通过 lastPlacedIndex 判断哪些节点需要移动。同时 beginWork 中有 bailout 优化，如果 props 没变且子树也没更新，会复用整个子树不进入 Diff。最终在 Commit 阶段一次性把操作应用到真实 DOM。

**优秀回答（P6+/P7）**：
> 完整的 Diff 发生在 **Render 阶段** 的 \`beginWork\` → \`reconcileChildren\` 过程中。对于 HostComponent，\`reconcileChildFibers\` 会根据新子节点类型分派到 \`reconcileSingleElement\` / \`reconcileChildrenArray\` 等不同处理函数。列表 Diff 的核心是一个 **四阶段** 算法———先头部遍历（优化 Append 场景），再检测旧节点是否耗尽（纯新增），然后建 key 映射表做移动匹配，最后删除未复用节点。移动判断依赖 \`placeChild\` 中的 \`lastPlacedIndex\`：旧 index < lastPlacedIndex 才移动，这保证了最少移动次数。Fiber 架构下这个计算过程是可中断的，通过 \`workLoopConcurrent\` + \`shouldYield()\` 实现时间切片。

#### Q：Fiber 架构解决了什么问题？

**良好回答**：
> Fiber 解决了 React 15 同步递归协调的性能问题。Fiber 用链表代替了递归调用栈，使协调过程可以中断和恢复。它的工作循环在每次 \`performUnitOfWork\` 后检查 \`shouldYield()\`，如果超时就暂停，等主线程空闲再继续。这样大组件树不会再阻塞用户交互。

**优秀回答**：
> 本质上是 **协程** 思想的实现。Fiber 将 Virtual DOM 扩展为一个带有调度元数据的节点对象，通过 \`child\`、\`sibling\`、\`return\` 三个指针构成一棵可遍历的链表树，替代了递归调用栈。加上 Lane 优先级模型和 Scheduler 的时间切片，实现了：
> 1. **可中断协调**：高优先级更新可以打断低优先级
> 2. **优先级调度**：标记为 Transition 的更新可以被用户输入打断
> 3. **状态复用**：中断后恢复时，workInProgress 树通过 alternate 复用之前的工作
> 4. **饥饿避免**：低优先级 lane 等待过久会被自动提升

#### Q：React 18 并发模式对 Diff 的影响？

**优秀回答**：
> 并发模式没有改变 Diff 算法本身（仍然是三假设 + Key 匹配），但改变了 Diff 的执行方式：
> - **可中断**：\`workLoopConcurrent\` 代替 \`workLoopSync\`，每处理一个 Fiber 单元都检查时间片
> - **可丢弃**：低优先级 Diff 的结果如果被高优先级更新覆盖，最终不会进入 Commit
> - **自动批处理**：多次 setState 在微任务中合并为一次 Reconciliation
> - **Suspense**：组件可以挂起，Diff 遇到挂起组件不会提交，等待数据就绪后恢复
> 新增的 \`useTransition\` 和 \`useDeferredValue\` 本质上是**手动标记优先级**的能力，让开发者告诉 React 哪些更新不紧急，可以被延迟。

### 6.3 常见追问 Q&A

#### Q1：为什么不建议用 index 作为 key？

**核心原因**：当列表头部或中间插入/删除时，后续元素的 index 全部改变，导致 key 匹配错乱。

\`\`\`jsx
// 示例：输入框内容错位
function TodoList() {
  const [todos, setTodos] = useState([
    { id: 1, text: '学习 React' },
    { id: 2, text: '学习 Fiber' },
  ]);

  const insertAtTop = () => {
    setTodos(prev => [
      { id: 3, text: '新任务' },  // 插入到头部
      ...prev,
    ]);
  };

  return (
    <ul>
      {todos.map((todo, index) => (
        // ❌ index 作为 key
        <li key={index}>
          <input defaultValue={todo.text} />
        </li>
      ))}
    </ul>
  );
}
\`\`\`

**问题表现**：
\`\`\`
before: key=0(id:1)  key=1(id:2)
after:  key=0(id:3)  key=1(id:1)  key=2(id:2)
        ↑ React 认为 key=0 的节点从 id:1 变成了 id:3
        ↑ 认为之前的 id:1 内容被"更新"了！
        ↑ 但 input 是未受控组件，用户输入的内容留在了错误的 DOM 节点上
\`\`\`

**推荐做法**：
\`\`\`jsx
// ✅ 使用唯一且稳定的 id
<li key={todo.id}>

// ✅ 如果没有 id，useId 生成唯一标识
<li key={useMemo(() => generateId(todo), []))}>

// ✅ 或使用复合 key
<li key={\`\${todo.id}-\${todo.type}\`}>
\`\`\`

#### Q2：Diff 过程中如何触发性能问题？如何优化？

**性能瓶颈场景**：

\`\`\`
Scenario 1: 父组件 render 导致整棵子树无意义遍历
  <Parent>
    <ExpensiveTree />   ← Parent 更新时，ExpensiveTree 被无意义遍历
  </Parent>

Scenario 2: 大列表所有项都重新渲染
  <List>
    {bigArray.map(item => <Item key={item.id} />)}
    ← 即使只有一个 item 变化，所有 Item 的 beginWork 都会被调用
    ← 好在 bailout 帮��检查 props，但函数组件仍然要执行
\`\`\`

**优化方案**：

\`\`\`jsx
// ✅ React.memo —— 阻止 props 未变时的重渲染
const ExpensiveTree = React.memo(function ExpensiveTree({ data }) {
  return <div>{/* 复杂渲染 */}</div>;
});

// ✅ useMemo —— 稳定引用，配合 React.memo
function Parent() {
  const config = useMemo(() => ({ theme: 'dark' }), []);
  // 避免每次 Parent 渲染都创建新对象 → ExpensiveTree 的 memo 浅比较通过
  return <ExpensiveTree config={config} />;
}

// ✅ useCallback —— 稳定回调引用
const handleClick = useCallback(() => {
  // ...
}, []);

// ✅ 状态下沉 —— 把变化的状态放到需要它的子树中
function App() {
  const [count, setCount] = useState(0);  // ❌ count 变化导致整个 App 重渲染
  return (
    <div>
      <Counter count={count} setCount={setCount} />
      <ExpensiveTree />  {/* 无意义重渲染 */}
    </div>
  );
}

// ✅ 改为：
function App() {
  return (
    <div>
      <CounterWithState />   {/* count 状态下沉 */}
      <ExpensiveTree />      {/* 不再受影响 */}
    </div>
  );
}
\`\`\`

#### Q3：什么是 flags（原名 effectTag）？

React 18 将 \`effectTag\` 改名为 \`flags\`，这是每个 Fiber 节点上的位标记，表示需要执行的操作：

\`\`\`javascript
// packages/react-reconciler/src/ReactSideEffectTags.js
export type Flags = number;

export const NoFlags = /*                     */ 0b0000000000000;
export const PerformedWork = /*               */ 0b0000000000001;
export const Placement = /*                   */ 0b0000000000010;  // 插入/移动
export const Update = /*                      */ 0b0000000000100;  // 属性更新
export const Deletion = /*                    */ 0b0000000001000;  // 删除
export const ChildDeletion = /*               */ 0b0000000010000;
export const ContentReset = /*                */ 0b0000000100000;
export const Callback = /*                    */ 0b0000001000000;
export const DidCapture = /*                  */ 0b0000010000000;
export const Ref = /*                         */ 0b0000100000000;
export const Snapshot = /*                    */ 0b0001000000000;
export const Passive = /*                     */ 0b0010000000000;  // useEffect 相关
export const Visibility = /*                  */ 0b0100000000000;

// 在 Render 阶段标记 flags
function placeChild(newFiber, lastPlacedIndex, newIndex) {
  if (shouldTrackSideEffects) {
    newFiber.flags |= Placement;   // 标记为 Placement（按位或）
  }
}

// 在 Commit 阶段，通过 flags 执行对应操作
function commitMutationEffects(root, renderPriorityLevel) {
  while (nextEffect !== null) {
    const flags = nextEffect.flags;
    if (flags & Placement) {       // 按位与检查是否有 Placement 标记
      commitPlacement(nextEffect);
    }
    if (flags & Update) {
      commitWork(nextEffect);
    }
    if (flags & Deletion) {
      commitDeletion(root, nextEffect);
    }
    nextEffect = nextEffect.nextEffect;
  }
}
\`\`\`

#### Q4：React.memo 的原理？

\`\`\`javascript
// React.memo 的本质
function memo(Type, compare) {
  return {
    $$typeof: REACT_MEMO_TYPE,
    type: Type,
    compare: compare === undefined ? shallowEqual : compare,
  };
}

// beginWork 中遇到 MemoComponent 时的处理
function updateMemoComponent(current, workInProgress, Component, ...) {
  if (current === null) {
    // 首次挂载：等同于普通组件
    const innerChild = mountChildFibers(...);
    workInProgress.child = innerChild;
    return innerChild;
  }

  // 更新阶段：比较 props
  const currentChild = current.child;
  const hasScheduledUpdateOrContext = checkScheduledUpdateOrContext(...);

  if (!hasScheduledUpdateOrContext) {
    // 执行 compare 函数（默认 shallowEqual）
    const compare = Component.compare;
    const areEqual = compare(currentProps, nextProps);

    if (areEqual) {
      // props 未变 → bailout，复用子树
      return bailoutOnAlreadyFinishedWork(current, workInProgress, renderLanes);
    }
  }

  // props 变了 → 正常更新
  const innerChild = reconcileChildFibers(...);
  workInProgress.child = innerChild;
  return innerChild;
}
\`\`\`

### 6.4 面试常见陷阱识别

| 常见错误说法 | 正确理解 |
|-------------|---------|
| "Diff 算法比较的是新旧 Virtual DOM 树" | 准确说是通过对比 **current Fiber 树** 和 **新的 React Element** 来生成 **workInProgress Fiber 树** |
| "key 的作用是提高性能" | key 的作用是 **标���节点身份**，让 React 复用而非重建 DOM 节点，正确使用才提性能 |
| "Virtual DOM 比真实 DOM 快" | Virtual DOM 保证的是 **声明式编程模型下的合理性能** |
| "Fiber 是更轻量的 Virtual DOM" | Fiber 比 Virtual DOM **更重**（多了调度元数据、链表指针），不是替代 Virtual DOM，而是扩展 |
| "并发模式让所有更新都能并行" | 并发模式是 **时间切片** 而非并行执行，同一时刻只有一次更新在进行，只是可以被中断和恢复 |

---

## 七、最佳实践：Do's and Don'ts

### 7.1 Diff 相关

\`\`\`
✅ DOs                                      ❌ DON'Ts
────────────────────────────────────────────────────────────────────
✅ 列表渲染始终提供稳定且唯一的 key            ❌ 使用 index 作为 key（除非列表静态不变）
✅ 用 React.memo 包裹频繁重渲染的纯展示组件      ❌ 滥用 React.memo（每个组件都包一层）
✅ 使用 useMemo/useCallback 稳定引用            ❌ 依赖深比较来决定是否跳过渲染
✅ 状态下沉：状态放到需要它的最深层组件          ❌ 把所有状态都放在顶层
✅ 拆分大组件为小组件（限制 Diff 范围）          ❌ 在 render 中创建新的对象/函数（破坏 memo）
\`\`\`

### 7.2 Fiber/性能相关

\`\`\`
✅ DOs                                      ❌ DON'TS
────────────────────────────────────────────────────────────────────
✅ 感知交互紧急程度选择 useTransition            ❌ 所有更新都用一样的优先级
✅ 大量列表用虚拟滚动（react-window）             ❌ 大列表频繁全量更新
✅ 动画优先使用 transform/opacity（GPU）         ❌ 动画更新触发整棵组件树 Diff
✅ 用 Profiler 定位性能瓶颈                     ❌ 过早优化，凭感觉优化
✅ Suspense + lazy 做代码分割                    ❌ 首屏加载全部组件代码
\`\`\`

### 7.3 Hooks 相关

\`\`\`
✅ DOs                                      ❌ DON'TS
────────────────────────────────────────────────────────────────────
✅ useEffect 依赖数组列出所有外部变量             ❌ 省略依赖数组或写空数组（除非确定）
✅ 用 useReducer 管理复杂状态逻辑                ❌ 在 useState 中存储派生状态
✅ 自定义 Hooks 封装可复用的状态逻辑              ❌ 在循环/条件/嵌套中调用 Hooks
✅ useLayoutEffect 只在需要同步读取 DOM 时用       ❌ 用 useLayoutEffect 替代 useEffect
✅ useId 生成无障碍标识                          ❌ 用 Math.random() 做 key
\`\`\`

### 7.4 源码学习路径

\`\`\`
学习 React 源码的推荐顺序（由浅入深）：

1. 基础：Virtual DOM 是什么？React Element 是什么？
2. 入口：ReactDOM.createRoot → render → 首次挂载流程
3. 更新：setState → beginWork → reconcileChildren → completeWork
4. Fiber：链表结构 → workLoop → 双缓冲
5. Diff：reconcileChildFibers → reconcileChildrenArray → key 匹配
6. 优先级：Lane 模型 → Scheduler → 时间切片
7. Commit：commitRoot → mutation → layout
8. Hooks：renderWithHooks → mountState/updateState → 链表维护
9. 并发：useTransition → Suspense → offscreen
\`\`\`

---

## 八、总结与知识图谱

### 8.1 核心概念关系图

\`\`\`
┌──────────────────────────────────────────────────────────────────────┐
│                          React 运行时的三个核心阶段                       │
│                                                                      │
│  ┌──────────────────────────┐     ┌──────────────────────────┐       │
│  │     Schedule（调度）       │     │    Render（协调/Diff）    │       │
│  │                          │     │                          │       │
│  │  scheduleCallback()      │ ──► │  beginWork()             │       │
│  │  Lane (31-bit bitmask)   │     │  reconcileChildFibers()  │       │
│  │  Scheduler (时间切片)     │     │  completeWork()          │       │
│  │  shouldYield()           │     │  workInProgress 树构建   │       │
│  │  优先级：可中断           │     │  产生：Fiber + flags      │       │
│  └──────────────────────────┘     └────────────┬─────────────┘       │
│                                                 │                    │
│                                                 ▼                    │
│  ┌──────────────────────────────────────────────────────────┐       │
│  │                Commit（提交到 DOM）                        │       │
│  │                                                          │       │
│  │  before mutation (getSnapshotBeforeUpdate)                │       │
│  │  mutation (Placement / Update / Deletion → DOM 操作)      │       │
│  │  layout (componentDidMount/Update)                        │       │
│  │  passive (useEffect 回调异步执行)                          │       │
│  └──────────────────────────────────────────────────────────┘       │
└──────────────────────────────────────────────────────────────────────┘
\`\`\`

### 8.2 分模块速查表

| 模块 | 核心文件（React 18） | 关键函数 | 功能 |
|------|--------------------|---------|------|
| Fiber 节点 | \`ReactFiber.js\` | \`createFiber\` | 创建 Fiber 节点 |
| 工作循环 | \`ReactFiberWorkLoop.js\` | \`performConcurrentWorkOnRoot\` | 主循环入口 |
| 协调 | \`ReactChildFiber.js\` | \`reconcileChildFibers\` | Diff 入口 |
| 列表 Diff | \`ReactChildFiber.js\` | \`reconcileChildrenArray\` | 列表 key 匹配 |
| 优先级 | \`ReactFiberLane.js\` | \`requestUpdateLane\` | Lane 分配 |
| 调度器 | \`Scheduler.js\` | \`scheduleCallback\` | 时间切片 |
| Commit | \`ReactFiberCommitWork.js\` | \`commitRoot\` | 提交到 DOM |
| Hooks | \`ReactFiberHooks.js\` | \`renderWithHooks\` | Hook 管理 |
| Update | \`ReactFiberClassUpdateQueue.js\` | \`processUpdateQueue\` | 状态合并 |
| 批处理 | \`ReactFiberWorkLoop.js\` | \`flushSyncCallbacks\` | 批量刷新 |

### 8.3 版本演进

| 版本 | 关键变化 | 影响 |
|------|---------|------|
| React 15 | Stack Reconciler | 同步递归，无法中断 |
| React 16 + 16.8 | Fiber Reconciler + Hooks | 可中断协调，函数组件状态管理 |
| React 17 | 渐进升级层 | 无破坏性变更，为并发模式铺路 |
| React 18 | Concurrent Mode + 自动批处理 + Transition | 时间切片，优先级调度 |
| React 19（展望） | 优化编译（React Forget / React Compiler） | 自动 memo，减少手动优化 |

---

> **📚 延伸阅读**
>
> - [React 官方源码仓库](https://github.com/facebook/react) — packages/react-reconciler/
> - [React Design Principles](https://react.dev/community/design-principles) — 官方设计原则
> - [React Fiber Architecture (ACDL)](https://github.com/acdlite/react-fiber-architecture) — Dan Abramov 的同事写的经典文章
> - [React 并发模式介绍](https://react.dev/blog/2022/03/29/react-v18) — React 18 发布说明
> - [Inside Fiber: React 的 reconciler 内部实现](https://indepth.dev/posts/1008/inside-fiber-in-depth-overview-of-the-new-reconciliation-algorithm-in-react) — InDepth 的深度源码分析`;export{n as default};
