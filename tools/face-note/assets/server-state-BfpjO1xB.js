const n=`---
title: "服务端状态管理：React Query/SWR 与请求缓存设计"
category: "React"
tags: ["react", "react-query", "swr", "cache", "server-state"]
difficulty: "中等"
---

# 服务端状态管理：React Query/SWR 与请求缓存设计

> **本文目标**：把「发请求」从组件副作用提升为一份可缓存、可失效、可回滚的状态；讲清 TanStack Query v5 的缓存模型、失效策略与乐观更新的完整回滚路径。  
> **面试定位**：中高级前端高频题，考察你是否理解「状态归属」，而不是只会写 \`useEffect(() => { fetch() }, [])\`。

---

## 目录

1. [两类状态的划分：客户端状态与服务端状态](#一两类状态的划分客户端状态与服务端状态)
2. [TanStack Query 核心：QueryClient、useQuery 与两套状态机](#二tanstack-query-核心queryclientusequery-与两套状态机)
3. [缓存失效模型：invalidate、setQueryData 与 refetch](#三缓存失效模型invalidate-setquerydata-与-refetch)
4. [变更处理：useMutation 与乐观更新](#四变更处理usemutation-与乐观更新)
5. [分页与无限加载](#五分页与无限加载)
6. [SWR 对照与 RSC 时代的边界](#六swr-对照与-rsc-时代的边界)
7. [面试可讲点](#面试可讲点)

---

## 一、两类状态的划分：客户端状态与服务端状态

### 1.1 定义：谁拥有这份数据

大多数 React 应用的第一个架构决策不是「选 Redux 还是 Zustand」，而是分清哪些状态归前端、哪些只是后端数据的副本。

**客户端状态（client state）** 的来源就在浏览器里，前端是唯一写者：弹窗开关、表单输入、选中的 Tab、主题、侧边栏折叠、步骤进度。它的生命周期与组件树绑定，组件卸载后可以整份丢弃，不担心「和别处不一致」。

**服务端状态（server state）** 的来源在远端，前端拿到的只是一份异步快照：列表、详情、权限、订单状态、未读消息数。它有三个特征——**有另一个所有者**（服务端）、**随时会过期**（别处可能在改）、**需要同步**（回到前台、网络恢复时应当校验）。

| 维度 | 客户端状态 | 服务端状态 |
| --- | --- | --- |
| 真实来源 | 浏览器内存 | 数据库 / 微服务 |
| 写者数量 | 通常单写者 | 多客户端并发写 |
| 是否过期 | 不会 | 随时会 |
| 同步方式 | 同步 \`setState\` | 异步请求 + 失效 |
| 适合的工具 | \`useState\` / Redux / Zustand | TanStack Query / SWR |

把服务端状态全塞进 Redux，是很多项目复杂度的根源：你得自己写 loading / error、自己归一化实体、自己判断什么时候该重新拉取，最后写出一个只有你懂的缓存层。TanStack Query 与 SWR 的价值，就是把这层「异步快照的管理」产品化。

### 1.2 useEffect 手写请求的五个坑

先看一段「教科书式」的代码：

\`\`\`tsx
function TodoList() {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    let ignore = false;
    setLoading(true);
    fetch('/api/todos')
      .then((res) => res.json())
      .then((data) => {
        if (!ignore) setTodos(data);
      })
      .catch((err) => {
        if (!ignore) setError(err);
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, []);

  // ...
}
\`\`\`

这段代码已经处理了竞态，但它仍然只是「一个组件的一次请求」，一旦规模上去就会暴露五个系统性问题：

1. **竞态**：先发 A 再发 B，B 先回、A 后回，旧结果覆盖新结果。\`ignore\` 标记只是丢弃过期结果，并不能取消在途流量；搜索、筛选、分页、路由切换都会反复遇到。
2. **无缓存**：组件卸载再挂载、路由来回切换，数据就没了，重新进入必然请求一次，还伴随 loading 闪烁。
3. **重复请求**：同一份数据被三个组件需要就发三次；开发模式 StrictMode 再翻倍；依赖数组里放了不稳定引用还可能无限循环。
4. **无重试**：网络抖动一次就白屏，你得自己实现指数退避、区分 4xx 与 5xx、处理超时。
5. **无失效**：提交成功后，哪些列表变脏了？只能手动 \`refetch\`，或者干脆整页刷新来掩盖问题。

这五个坑共同指向一个结论：**请求不是副作用，而是一份有生命周期的状态**。\`useEffect\` 只负责「发生时执行」，不负责「结果存哪、何时作废、谁在订阅」，所以它天生不适合承担缓存职责。

### 1.3 心智模型的转换

把 \`queryKey\` 想象成缓存的「地址」，\`queryFn\` 是「怎么取」，缓存条目则是「该地址当前的值 + 元信息（更新时间、是否过期、订阅者数量）」。组件不再**拥有**数据，而是成为订阅者：先读缓存、再决定要不要请求、请求时复用同一份在途 Promise。这一步转换，是后面所有 API 的落脚点。

---

## 二、TanStack Query 核心：QueryClient、useQuery 与两套状态机

### 2.1 QueryClient 与 Provider

先安装 \`@tanstack/react-query\`（v5 要求 React 18+），再在应用根部提供客户端：

\`\`\`tsx
// main.tsx
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      retry: 2,
      refetchOnWindowFocus: true,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);
\`\`\`

\`QueryClient\` 是缓存容器，应该在模块级或 \`useState\` 初始化函数里创建一次，**不要放在组件函数体里每次渲染 new**，否则缓存会被反复清空。需要按用户/租户隔离时，可以每个会话建一个实例。

### 2.2 queryKey 与 queryFn

\`queryKey\` 是缓存的地址，必须包含**所有影响结果的输入**；缺少一个变量，就会出现「切了筛选条件却命中旧数据」的 bug。对象形式的 key 顺序不影响匹配，库内部做了稳定序列化，但不要把 \`Date.now()\`、随机数放进去。

\`queryFn\` 要做两件事：返回数据、失败时 **throw**。\`fetch\` 不会因为 404 自动 reject，必须自己检查 \`res.ok\`。

\`\`\`tsx
type Filter = 'all' | 'done';

async function fetchTodos(filter: Filter, signal: AbortSignal): Promise<Todo[]> {
  const res = await fetch(\`/api/todos?filter=\${filter}\`, { signal });
  if (!res.ok) throw new Error(\`请求失败：\${res.status}\`);
  return res.json();
}

function useTodos(filter: Filter) {
  return useQuery({
    queryKey: ['todos', { filter }],
    queryFn: ({ signal }) => fetchTodos(filter, signal),
    staleTime: 30_000,
  });
}
\`\`\`

建议把 key 设计成层级结构：\`['todos']\` → \`['todos', { filter }]\` → \`['todos', 'detail', id]\`。层级越清晰，后面按前缀失效就越省事。

### 2.3 两套状态机：status 与 fetchStatus

TanStack Query 刻意把「数据处于什么阶段」和「此刻有没有请求在飞」拆成两条独立状态线：

\`\`\`text
            ┌──────────────── status ────────────────┐
            │                                        │
 mount ──▶ pending ──成功──▶ success ──失效/手动──▶ 仍为 success，后台刷新
            │                   │
            └────失败──▶ error ◀─┘

 独立的一条：fetchStatus

   idle ──请求开始──▶ fetching ──请求结束──▶ idle
\`\`\`

组合起来有四种常见界面：

| status | fetchStatus | 含义 | 界面表现 |
| --- | --- | --- | --- |
| \`pending\` | \`fetching\` | 首次加载，无任何数据 | 骨架屏 |
| \`success\` | \`fetching\` | 有旧数据，正在后台刷新 | 保留内容 + 小 spinner |
| \`success\` | \`idle\` | 命中新鲜缓存 | 直接渲染 |
| \`error\` | \`idle\` | 失败且没有可用数据 | 错误页 + 重试按钮 |

v5 的 \`isPending\` 就是 \`status === 'pending'\` 的语法糖，而 \`isLoading\` 等价于 \`isPending && isFetching\`。很多人拿 \`isLoading\` 判断「要不要显示骨架屏」，结果每次后台刷新都整页闪一下；正确做法是首次加载看 \`isPending\`，后台刷新看 \`isFetching\`。

### 2.4 staleTime 与 gcTime：两种完全不同的时间

\`\`\`text
t=0  请求完成，数据进入缓存
│
├──────────── staleTime = 30s ────────────▶ 数据变为 stale
│  fresh 期：命中缓存不请求                  │
│                                          │ stale 期：先读缓存，
│                                          │ 但允许后台 refetch
│                                          │ （挂载/聚焦/重连触发）
│
│  最后一个订阅者卸载 ── 缓存进入 inactive
│        │
│        ├──────── gcTime = 5min ────────▶ 缓存被回收
│        │  期间重新挂载：秒回旧数据 + 后台刷新
│        │  gcTime 到期后挂载：回到 pending，重新请求
▼
\`\`\`

- \`staleTime\`：数据「多久算新鲜」。新鲜期内不自动发请求。
- \`gcTime\`：没有任何组件订阅后，缓存还能「躺多久」。它只在 inactive 时开始计时，不是数据写入后的总寿命。

两者默认值分别是 \`0\` 和 \`5 分钟\`。\`staleTime: 0\` 不代表没有缓存：组件重挂载依然能瞬间拿到旧值，只是它同时会被判定为 stale 并触发后台刷新。常见误区是以为「调大 \`staleTime\` 就等于不请求」——手动 \`refetch\`、\`invalidateQueries\` 仍然会发请求。

### 2.5 retry 与 refetchOnWindowFocus

默认重试 3 次，延迟按指数增长（\`1000 * 2^attempt\`，上限 30 秒）。生产里通常要排除 4xx：

\`\`\`tsx
useQuery({
  queryKey: ['todos'],
  queryFn: ({ signal }) => fetchTodos('all', signal),
  retry: (failureCount, error) => {
    if (error instanceof Error && /^请求失败：4\\d\\d$/.test(error.message)) return false;
    return failureCount < 2;
  },
  retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 30_000),
});
\`\`\`

\`refetchOnWindowFocus\` 的语义是「用户回到页面时校验一次新鲜度」，在切 Tab、切应用回来时静默刷新。它对列表、仪表盘很友好；对填了一半的表单、一次性数据则应关闭，避免输入被覆盖。同类开关还有 \`refetchOnReconnect\`（断网恢复）和 \`refetchOnMount\`（仅对 stale 数据生效）。

---

## 三、缓存失效模型：invalidate、setQueryData 与 refetch

### 3.1 invalidateQueries：标脏 + 刷新活跃查询

\`\`\`tsx
const queryClient = useQueryClient();

// 刷新所有以 ['todos'] 开头的缓存
await queryClient.invalidateQueries({ queryKey: ['todos'] });
\`\`\`

默认是**前缀匹配**：\`['todos']\` 会命中 \`['todos', { filter: 'all' }]\`、\`['todos', 'detail', 1]\`，所以层级化 key 能让一次失效覆盖所有相关视图。需要精确命中时加 \`exact: true\`；需要自定义判断时用 \`predicate: (query) => ...\`。

\`refetchType\` 控制是否立刻请求：\`'active'\`（默认，只刷新当前有订阅者的）、\`'all'\`（连 inactive 也刷新）、\`'none'\`（只标脏不发请求，等下次挂载再说）。变更接口很慢、或者后续会跳走页面时，\`'none'\` 往往更合适。

### 3.2 setQueryData：直接写缓存

\`\`\`tsx
queryClient.setQueryData<Todo[]>(['todos'], (old) =>
  old?.map((t) => (t.id === id ? { ...t, done } : t)),
);
\`\`\`

它同步生效、不发请求，适合「已经知道新值」的场景（乐观更新、mutation 返回了完整实体）。三个注意点：更新必须是**不可变**的（返回新引用，订阅者才会重渲染）；写入前先 \`cancelQueries\`，防止在途响应回来把新值覆盖；只写了列表，详情页仍然是旧值，需要一并处理。

### 3.3 refetch、invalidate 与 setQueryData 的区别

| 操作 | 是否标脏 | 是否立刻请求 | 典型用途 |
| --- | --- | --- | --- |
| \`refetchQueries\` | 否 | 是 | 已知数据过期，强制拉一次 |
| \`invalidateQueries\` | 是 | 活跃查询会请求 | 变更后让所有相关视图自我修复 |
| \`setQueryData\` | 否 | 否 | 已知新值、乐观更新的中间态 |

为什么「以服务端为准」要用失效而不是手动同步？因为本地推导很容易漏掉服务端派生字段——自增 id、\`updatedAt\`、权限标记、聚合计数、软删除状态，还有别的客户端刚写入的数据。失效把「正确答案」的来源交回服务端，代价是一次往返；这是用带宽换正确性的经典取舍。只有当延迟敏感、且结果能被完整推导时，才用本地写缓存兜底。

---

## 四、变更处理：useMutation 与乐观更新

### 4.1 生命周期

\`\`\`text
mutate(vars)
  └─▶ onMutate(vars, mutation)         可 await cancelQueries，返回 context
        └─▶ mutationFn(vars)           真正的请求，throw 即视为失败
              ├─ 成功 ─▶ onSuccess(data, vars, context)
              └─ 失败 ─▶ onError(error, vars, context)
        └─▶ onSettled(data, error, vars, context)    无论成败都会执行
\`\`\`

要点：\`mutate\` 是 fire-and-forget，不返回 Promise；需要 \`await\` 时用 \`mutateAsync\` 并自己 catch，否则未处理的 rejection 会冒到控制台。\`onSettled\` 是收口点，适合做「最终以服务端为准」的失效。全局错误可以用 \`MutationCache\` 的 \`onError\` 统一弹 toast。

### 4.2 乐观更新三步

1. **取消在途查询**：\`await queryClient.cancelQueries({ queryKey })\`。不取消，旧响应回来会覆盖你刚写入的预期值。
2. **写入预期值**：先 \`getQueryData\` 保存快照，再 \`setQueryData\` 写入「如果成功应该长什么样」。
3. **失败回滚**：把快照作为 \`onMutate\` 的返回值（context），在 \`onError\` 里写回；在 \`onSettled\` 里 \`invalidateQueries\`，让服务端数据定稿。

完整可运行示例（含一个内存版假接口）：

\`\`\`ts
// api.ts
export type Todo = { id: number; title: string; done: boolean };

let db: Todo[] = [
  { id: 1, title: '读完 TanStack Query 文档', done: false },
  { id: 2, title: '整理缓存失效笔记', done: true },
];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function fetchTodos(signal?: AbortSignal): Promise<Todo[]> {
  await sleep(400);
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  return [...db];
}

export async function updateTodo(id: number, done: boolean): Promise<Todo> {
  await sleep(600);
  const target = db.find((t) => t.id === id);
  if (!target) throw new Error('Todo not found');
  target.done = done;
  return { ...target };
}
\`\`\`

\`\`\`tsx
// TodoList.tsx
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchTodos, updateTodo, type Todo } from './api';

type ToggleVars = { id: number; done: boolean };
type ToggleContext = { snapshot?: Todo[] };

export function TodoList() {
  const queryClient = useQueryClient();

  const { data: todos, isPending } = useQuery({
    queryKey: ['todos'],
    queryFn: ({ signal }) => fetchTodos(signal),
    staleTime: 30_000,
  });

  const mutation = useMutation<Todo, Error, ToggleVars, ToggleContext>({
    mutationFn: ({ id, done }) => updateTodo(id, done),

    // 第一步：取消在途查询，保存快照，写入预期值
    onMutate: async ({ id, done }) => {
      await queryClient.cancelQueries({ queryKey: ['todos'] });
      const snapshot = queryClient.getQueryData<Todo[]>(['todos']);
      queryClient.setQueryData<Todo[]>(['todos'], (old) =>
        old?.map((todo) => (todo.id === id ? { ...todo, done } : todo)),
      );
      return { snapshot };
    },

    // 第二步：失败时用快照回滚
    onError: (_error, _vars, context) => {
      if (context?.snapshot) {
        queryClient.setQueryData<Todo[]>(['todos'], context.snapshot);
      }
    },

    // 第三步：无论成败，最终以服务端为准
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['todos'] });
    },
  });

  if (isPending) return <p>加载中…</p>;

  return (
    <ul>
      {todos?.map((todo) => (
        <li key={todo.id}>
          <label>
            <input
              type="checkbox"
              checked={todo.done}
              disabled={mutation.isPending && mutation.variables?.id === todo.id}
              onChange={(e) => mutation.mutate({ id: todo.id, done: e.target.checked })}
            />
            {todo.title}
          </label>
        </li>
      ))}
    </ul>
  );
}
\`\`\`

回滚路径值得面试时展开讲：\`onMutate\` 的返回值会成为后续回调的第三个参数，一旦请求失败，\`onError\` 用快照覆盖乐观值，界面在几十毫秒内「闪回」到真实状态，同时 \`onSettled\` 再拉一次确保没漏。若 mutation 接口直接返回更新后的完整实体，可以在 \`onSuccess\` 里 \`setQueryData\` 精确替换，省掉那次 GET。

### 4.3 一致性：失效优先，本地写缓存补充

只在 \`onSuccess\` 里改列表缓存，详情页、统计卡片仍然是旧值。用 \`invalidateQueries({ queryKey: ['todos'] })\` 的前缀能力一次刷新所有相关视图，才是「一致」的默认解；本地写缓存只是让界面不必等那一趟往返。

---

## 五、分页与无限加载

### 5.1 分页：placeholderData 保留上一页

v5 用 \`placeholderData: keepPreviousData\` 替代了 v4 的布尔参数：

\`\`\`tsx
import { keepPreviousData, useQuery } from '@tanstack/react-query';

function UserTable({ page }: { page: number }) {
  const { data, isPlaceholderData, isFetching } = useQuery({
    queryKey: ['users', page],
    queryFn: () => fetchUsers(page),
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });

  return (
    <div>
      <Table rows={data?.rows ?? []} />
      <button disabled={isPlaceholderData || !data?.hasMore}>下一页</button>
      {isFetching && <span>更新中…</span>}
    </div>
  );
}
\`\`\`

翻页时先展示上一页数据（\`isPlaceholderData === true\`），新数据到达后整体替换，避免骨架屏闪一下。若配合 \`queryClient.prefetchQuery\` 预热下一页，翻页会接近瞬时。

### 5.2 useInfiniteQuery 与 getNextPageParam

\`\`\`tsx
type FeedPage = { items: Todo[]; nextCursor: number | null };

function TodoFeed() {
  const { data, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
    queryKey: ['todos', 'feed'],
    queryFn: ({ pageParam, signal }) => fetchFeed(pageParam, signal),
    initialPageParam: 0,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });

  const items = data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div>
      {items.map((item) => (
        <p key={item.id}>{item.title}</p>
      ))}
      <button disabled={!hasNextPage || isFetchingNextPage} onClick={() => fetchNextPage()}>
        {isFetchingNextPage ? '加载中…' : '加载更多'}
      </button>
    </div>
  );
}
\`\`\`

v5 必须显式提供 \`initialPageParam\`；\`getNextPageParam\` 返回 \`undefined\` 或 \`null\` 表示没有下一页，\`hasNextPage\` 由此推导。\`data.pages\` 是分页结果数组，\`data.pageParams\` 记录对应游标。长列表可以用 \`maxPages\` 限制内存，但注意它会影响「回到顶部再往下翻」的体验。失效时用 \`invalidateQueries({ queryKey: ['todos'] })\` 会把所有分页缓存一起标脏。

---

## 六、SWR 对照与 RSC 时代的边界

### 6.1 SWR 2：把 stale-while-revalidate 写进名字

\`\`\`tsx
import useSWR from 'swr';

const fetcher = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
};

function TodoList() {
  const { data, error, isLoading } = useSWR<Todo[]>('/api/todos', fetcher, {
    revalidateOnFocus: true,
    dedupingInterval: 2000,
  });

  if (isLoading) return <p>加载中…</p>;
  if (error) return <p>加载失败</p>;
  return <ul>{data?.map((todo) => <li key={todo.id}>{todo.title}</li>)}</ul>;
}
\`\`\`

策略很直白：先用缓存里的旧值渲染（stale），同时在后台发请求校验（revalidate），新数据回来再做 diff 更新。key 是字符串或数组，同一 key 的请求在 \`dedupingInterval\` 内只发一次，多组件天然共享。

SWR 的乐观更新靠 \`mutate\` 的选项完成：

\`\`\`tsx
async function toggle(id: number, done: boolean) {
  const next = data?.map((todo) => (todo.id === id ? { ...todo, done } : todo)) ?? [];
  await mutate(updateTodo(id, done), {
    optimisticData: next,
    rollbackOnError: true,
    populateCache: true,
    revalidate: false,
  });
}
\`\`\`

第一个参数传 Promise 时，SWR 会先展示 \`optimisticData\`，失败按 \`rollbackOnError\` 自动回滚，成功后用返回值填充缓存。功能与 Query 的「三步走」等价，只是选项式而非回调式。

### 6.2 两者怎么选

| 维度 | TanStack Query v5 | SWR 2 |
| --- | --- | --- |
| 包体积（gzip） | 约 13 kB | 约 4 kB |
| 数据变更 | \`useMutation\` 完整生命周期 | \`mutate\` + 选项 |
| 无限加载 | \`useInfiniteQuery\` | \`useSWRInfinite\` |
| 分页占位 | \`keepPreviousData\` | \`keepPreviousData\` |
| Devtools / 持久化 | 官方支持 | 主要靠社区方案 |
| 框架倾向 | 与框架无关 | 更贴近 Next.js 习惯 |

取舍：小项目、以只读展示为主、追求极简，SWR 足够；表单流复杂、需要完整的 mutation 生命周期、离线持久化、SSR 预取，TanStack Query 更省心。两者选一个即可，**不要再在上面叠一层 Redux 缓存**，那会制造两份真相。

### 6.3 React 19 / RSC 改变了什么

Server Component 里可以直接 \`await\` 数据，结果随 RSC payload 下发，浏览器端不存在「客户端缓存过期」这条链路——首屏数据的缓存交给了框架（如 Next.js 的 \`fetch\` 缓存与 \`revalidateTag\`）。于是边界变成：

- 首屏、只读、SEO 相关：Server Component 直接取数，客户端不装 Query。
- 需要交互态刷新、轮询、乐观更新、无限滚动：仍然用 TanStack Query / SWR 管理客户端缓存。
- 不要在 RSC 缓存与客户端缓存里各存一份又互不通知，否则会出现「服务端已 revalidate、页面仍是旧值」的诡异现象。

一句话收束：**先判断数据归谁，再决定缓存放在哪一层。**

---

## 面试可讲点

### 1. 为什么要区分服务端状态？

- **问题**：把远程数据当本地 state，手写 loading / error / 去重 / 失效，复杂度爆炸且极易漏刷新。
- **方案**：用 \`queryKey\` 作为缓存地址，把请求结果纳入统一的缓存容器，组件只做订阅者，请求层统一处理重试与后台刷新。
- **取舍**：多一层抽象和依赖，换来去重、缓存、重试、失效等能力；一次性的简单请求不必上库。

### 2. React Query 解决了 useEffect 请求的哪些问题？

- **问题**：竞态、重复请求、无缓存、无重试、无失效，五个坑都要手写。
- **方案**：\`signal\` 真正取消请求；同 key 共享在途 Promise 去重；\`staleTime\`/\`gcTime\` 管理缓存生命周期；\`retry\` 指数退避；\`invalidateQueries\` 统一失效。
- **取舍**：默认 \`staleTime: 0\` 会带来较多后台请求，需要按业务调；抽象层也意味着要理解它才能排错。

### 3. 缓存失效怎么做？

- **问题**：变更后不知道哪些视图脏了，手动同步容易漏派生字段。
- **方案**：层级化 \`queryKey\` + \`invalidateQueries\` 前缀匹配；精确场景用 \`exact\`/\`predicate\`/\`refetchType\`；已知新值时用 \`setQueryData\` 兜底。
- **取舍**：失效以一次往返换正确性；本地写缓存省流量，但只适合结果可完整推导的场景。

### 4. 乐观更新怎么实现？

- **问题**：等待服务端返回导致交互迟滞，尤其开关、点赞、勾选这类高频小操作。
- **方案**：\`onMutate\` 里 \`cancelQueries\` → 存快照 → \`setQueryData\` 写预期值；\`onError\` 用 context 回滚；\`onSettled\` 失效定稿。
- **取舍**：体验最好但逻辑最多，失败会「闪回」，需要 toast 解释；支付、库存扣减等强一致场景不适合乐观更新。

### 5. staleTime 和 gcTime 有什么区别？

- **问题**：误以为缓存会一直保留，或以为设了 \`staleTime\` 就不发请求。
- **方案**：\`staleTime\` 定义新鲜期，决定是否后台刷新；\`gcTime\` 定义无订阅者后的存活期，决定何时被回收。
- **取舍**：调大 \`staleTime\` 减少请求但数据更旧；调大 \`gcTime\` 提升返回体验但占内存。

### 6. SWR 与 TanStack Query 怎么选？

- **问题**：两者都能缓存，容易凭感觉盲选，或在同一项目里混用两套。
- **方案**：按功能完整度与体积取舍——SWR 轻量、选项式 API；Query 功能全、mutation 生命周期清晰。RSC 下把首屏取数交给服务端。
- **取舍**：引入缓存库增加学习成本，但比自己维护一套缓存可靠得多；关键是只保留一份数据真相。
`;export{n as default};
