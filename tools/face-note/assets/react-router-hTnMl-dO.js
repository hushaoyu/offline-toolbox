const n=`---
title: "React Router v6/7：路由设计与数据加载"
category: "React"
tags: ["react", "react-router", "loader", "spa", "data-router"]
difficulty: "中等"
---

# React Router v6/7：路由设计与数据加载

> **本文目标**：以 v6.4+ 与 v7 的口径，讲清 v6 的路由模型、嵌套与 \`Outlet\`、loader/action 数据路由的工作时序，以及它与 Next.js 文件路由的取舍边界。  
> **面试定位**：中级到高级前端的高频题，考察点是「路由不只是跳转，而是 URL 与数据的同步协议」。

---

## 目录

1. [v6 的设计变化：从声明式跳转到路由表](#一v6-的设计变化从声明式跳转到路由表)
2. [路由匹配与嵌套](#二路由匹配与嵌套)
3. [数据 API：loader 与 action](#三数据-apiloader-与-action)
4. [懒加载与代码分割](#四懒加载与代码分割)
5. [认证与权限：路由级守卫](#五认证与权限路由级守卫)
6. [SPA 路由 vs Next.js 文件路由](#六spa-路由-vs-nextjs-文件路由)
7. [面试可讲点](#面试可讲点)

---

## 一、v6 的设计变化：从声明式跳转到路由表

### 1.1 Switch → Routes：匹配方式从「先到先得」变成「按权重排名」

v5 的 \`<Switch>\` 是顺序敏感的：它遍历子节点，取第一个 \`path\` 匹配的分支，所以 \`/users/:id\` 必须写在 \`/users/new\` 后面，否则 \`new\` 会被当成 \`:id\`。v6 的 \`<Routes>\` 不再看书写顺序，而是对候选分支做**排名（ranking）**：静态段权重最高，动态段次之，通配 \`*\` 最低。同一段位置上，写得越具体越优先。

\`\`\`tsx
// v5：顺序错了就匹配错
<Switch>
  <Route path="/users/:id" component={UserPage} />
  <Route path="/users/new" component={NewUser} /> {/* 永远进不来 */}
</Switch>

// v6：顺序无关，/users/new 一定命中静态分支
<Routes>
  <Route path="/users/new" element={<NewUser />} />
  <Route path="/users/:id" element={<UserPage />} />
  <Route path="*" element={<Navigate to="/" replace />} />
</Routes>
\`\`\`

注意排名只解决「匹配谁」，不解决「谁渲染」——嵌套关系仍然由 JSX 的父子结构决定，这也是 v6 把配置从「平铺列表」改成「树」的原因。

### 1.2 component / render 属性移除，统一为 element

v5 的 \`component={Foo}\` 无法传 props，只能用 \`render={() => <Foo id={1} />}\`，后者每次渲染都会新建函数，容易造成子树重挂载。v6 只剩 \`element\`，它就是一个普通 React 元素，props 直接写：

\`\`\`tsx
<Route path="/users/:id" element={<UserPage editable={false} />} />
\`\`\`

\`element\` 的语义也更干净：**匹配成功就渲染这个元素**，没有隐式注入的 \`match\`、\`location\` 等 props，需要什么就用 Hook 取。

### 1.3 相对路径与相对链接

v5 里子路由的 \`path\` 必须写全量路径，\`<Link>\` 也要靠 \`match.url\` 手动拼接。v6 规定：嵌套路由中以 \`/\` 开头的 \`path\` 是绝对路径，否则**相对于父路由**；\`<Link to>\` 同样相对于当前所在路由解析。

\`\`\`tsx
<Route path="/projects/:projectId" element={<ProjectLayout />}>
  <Route path="settings" element={<ProjectSettings />} />   {/* /projects/:projectId/settings */}
  <Route path="files/*" element={<Files />} />              {/* 通配吞掉剩余段 */}
</Route>
\`\`\`

组件里 \`to="settings"\` 得到 \`/projects/42/settings\`，\`to="../"\` 逐级上溯，\`to="?tab=log"\` 只改 query，\`to="#top"\` 只改 hash。这让「同一套路由挂在不同前缀下」成为可能，也避免了手拼 URL 的转义问题。

### 1.4 useNavigate 取代 history

\`useHistory\`、\`history.push/replace/goBack\` 在 v6 全部删除，换成 \`useNavigate\`：

\`\`\`tsx
const navigate = useNavigate();

navigate("/login");                                   // push
navigate("/login", { replace: true, state: { from } }); // 不留下历史记录
navigate(-1);                                          // 等价 goBack
navigate("settings");                                  // 相对跳转
\`\`\`

关键点：\`navigate\` 是**命令式**的，只在事件回调、effect 里用；渲染期做跳转用 \`<Navigate to="/login" replace />\`，否则会在渲染过程中产生副作用。另一个容易混的是 \`useNavigation()\`——它不负责跳转，只返回数据路由当前的导航状态（\`idle\` / \`loading\` / \`submitting\`），用于做进度条和按钮禁用。

### 1.5 嵌套路由 + Outlet：布局只渲染一次

v6 的嵌套不是「把子路由塞进父组件的 children」，而是父路由的 \`element\` 里留一个 \`<Outlet />\` 插槽：

\`\`\`tsx
function AppLayout() {
  return (
    <div className="app">
      <Header />
      <main>
        <Outlet /> {/* 子路由在这里出现 */}
      </main>
      <Footer />
    </div>
  );
}

<Routes>
  <Route path="/" element={<AppLayout />}>
    <Route index element={<Home />} />
    <Route path="projects/:projectId" element={<ProjectLayout />}>
      <Route index element={<ProjectOverview />} />
      <Route path="settings" element={<ProjectSettings />} />
    </Route>
  </Route>
</Routes>
\`\`\`

导航到 \`/projects/42/settings\` 时，\`AppLayout\` 不会卸载重挂，\`Header\` 里的输入框、滚动位置、订阅都保留，只有 \`<Outlet>\` 内的内容替换。这是 v6 相比 v5「每条路由各写一遍布局」最实际的收益。

### 1.6 useRoutes：把路由表变成数据

\`<Routes>\` 是 JSX 糖，等价物是 \`useRoutes(RouteObject[])\`。一旦路由变成普通对象数组，就可以按权限过滤、按模块拼装、从后端下发：

\`\`\`tsx
import { useRoutes, type RouteObject } from "react-router-dom";

const routes: RouteObject[] = [
  { path: "/", element: <AppLayout />, children: [
    { index: true, element: <Home /> },
    { path: "login", element: <Login /> },
  ] },
];

export default function App() {
  return useRoutes(routes);
}
\`\`\`

这份 \`RouteObject[]\` 稍后可以原样交给 \`createBrowserRouter\`——差别只在于后者在组件树之外创建，因此能挂 \`loader\` / \`action\`。v6 把「路由是数据」这一步铺垫好，才有了 v6.4 的数据路由。

**取舍**：\`element\` 写法直观、类型友好，但路由表分散在 JSX 里不便于动态生成；\`useRoutes\` 可编程性强，但失去了 JSX 的静态检查便利，二者常按「静态骨架用 JSX、权限分支用对象」混用。

---

## 二、路由匹配与嵌套

### 2.1 路径按段匹配

\`path\` 以 \`/\` 分段，每一段可以是三种形态：静态段（\`settings\`）、动态段（\`:projectId\`）、通配段（\`*\`）。匹配结果是「从根到叶的整条分支」，而不是单个路由。父分支的 \`params\` 会合并进子分支，所以子组件里用 \`useParams()\` 能直接拿到 \`projectId\`。

排名规则可以粗略记成：静态 > 动态 > 通配，段数相同时逐段比较。不要依赖「书写顺序」写路由，这是 v5 遗留的习惯，在 v6 里没有任何作用。

### 2.2 index route

\`index\` 是「父路径的默认子路由」：它不增加路径段，不能有 children，父布局渲染后由它填充 \`<Outlet>\`。

\`\`\`tsx
<Route path="projects/:projectId" element={<ProjectLayout />}>
  <Route index element={<ProjectOverview />} />      {/* /projects/42 */}
  <Route path="settings" element={<ProjectSettings />} /> {/* /projects/42/settings */}
</Route>
\`\`\`

没有 \`index\` 时，访问父路径 \`Outlet\` 渲染 \`null\`，页面只剩外壳——这是「父路由有布局但忘记写默认页」的典型空白页原因。

### 2.3 动态段与通配

\`\`\`tsx
<Route path="files/*" element={<Files />} />

function Files() {
  const params = useParams();
  // /files/a/b.txt → params["*"] === "a/b.txt"
  return <p>{params["*"]}</p>;
}
\`\`\`

\`params\` 的值是**未解码**的原始段，需要 \`decodeURIComponent\` 再使用；生成链接时用 \`encodeURIComponent\`，两边不要漏。通配段只用于「把剩余路径整体接住」的场景（文件浏览器、CMS 预览），不要拿它替代真正的嵌套。

### 2.4 useParams / useSearchParams / useLocation 的分工

| Hook | 读什么 | 是否可写 | 典型用途 |
| --- | --- | --- | --- |
| \`useParams\` | 路径动态段 | 否 | 详情页 ID、租户标识 |
| \`useSearchParams\` | query string | 是（\`setSearchParams\`） | 筛选、分页、Tab、排序 |
| \`useLocation\` | 整个 location（含 \`state\`、\`key\`） | 否 | 埋点、过渡动画、依赖 \`key\` 重置 |

\`\`\`tsx
function ProjectPage() {
  const { projectId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();

  const tab = searchParams.get("tab") ?? "overview";

  return (
    <div>
      <h1>project {projectId}</h1>
      <p>当前路径：{location.pathname}</p>
      <button onClick={() => setSearchParams({ tab: "logs" }, { replace: true })}>
        切换到 {tab === "logs" ? "概览" : "日志"}
      </button>
    </div>
  );
}
\`\`\`

选择原则：**能放 URL 的状态就放 URL**。\`useState\` 里的筛选条件无法分享、刷新即丢、前进后退失效，用 \`useSearchParams\` 后这些问题一并消失；只有「纯 UI 瞬时状态」（弹窗开合、悬停）才留在组件内。

---

## 三、数据 API：loader 与 action

### 3.1 createBrowserRouter + RouterProvider

数据路由不再是 \`<BrowserRouter><App /></BrowserRouter>\`，而是先建 \`router\` 实例，再交给 \`RouterProvider\`：

\`\`\`tsx
// router.tsx
import {
  createBrowserRouter,
  RouterProvider,
  type LoaderFunctionArgs,
} from "react-router-dom";

export interface Project {
  id: string;
  name: string;
  updatedAt: string;
}

export async function projectLoader({ params }: LoaderFunctionArgs): Promise<Project> {
  const res = await fetch(\`/api/projects/\${params.projectId}\`);
  if (res.status === 404) throw new Response("Not Found", { status: 404 });
  if (!res.ok) throw new Error("项目加载失败");
  return (await res.json()) as Project;
}

const router = createBrowserRouter([
  {
    path: "/",
    element: <AppLayout />,
    errorElement: <RootError />,
    children: [
      { index: true, element: <Home /> },
      {
        path: "projects/:projectId",
        element: <ProjectLayout />,
        loader: projectLoader,
        errorElement: <ProjectError />,
        children: [
          { index: true, element: <ProjectOverview /> },
          { path: "settings", element: <ProjectSettings /> },
        ],
      },
    ],
  },
]);

createRoot(document.getElementById("root")!).render(
  <RouterProvider router={router} />,
);
\`\`\`

\`createHashRouter\` 用于 file:// 或无法配置重写的静态托管，\`createMemoryRouter\` 用于测试和 React Native 式的非浏览器环境。

### 3.2 loader：把数据获取提前到导航期

\`loader\` 在**路由匹配成功、组件渲染之前**被调用，入参只有 \`{ request, params }\`，不能使用任何 Hook。它返回的 Promise 决定了这次导航何时「提交」：

- 同一个导航中，各级匹配路由的 loader **并行发起**，不是一个等一个。
- 父级 \`params\` 未变化时，父 loader 不会重跑；子分支变化会触发该分支重新校验（revalidation），具体边界可用 \`shouldRevalidate\` 收窄。
- 返回 \`Response\` 时 React Router 会自动 \`.json()\`；返回普通对象则原样传给 \`useLoaderData\`。
- loader 抛出的任何东西（\`Response\`、\`Error\`）都会交给最近的 \`errorElement\`。

\`\`\`tsx
function ProjectOverview() {
  const project = useLoaderData() as Project;
  return <h2>{project.name}</h2>;
}
\`\`\`

需要读祖先路由的数据时用 \`useRouteLoaderData("0-1")\`（配合 \`id\` 字段），它让「布局 loader 取一次、多个子页面共享」成为可能。

### 3.3 action + Form：提交与自动失效

\`<Form>\` 是「不劫持浏览器语义」的增强表单：它序列化 \`FormData\`，交给目标路由的 \`action\`；action 完成后，React Router 自动重新执行该分支上所有 loader——这就是「提交后列表自动刷新」的来源，不需要手动 \`refetch\`。

\`\`\`tsx
import {
  Form,
  redirect,
  useActionData,
  useNavigation,
  type ActionFunctionArgs,
} from "react-router-dom";

export async function projectAction({ request, params }: ActionFunctionArgs) {
  const formData = await request.formData();
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return { error: "名称不能为空" };

  await fetch(\`/api/projects/\${params.projectId}\`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });

  return redirect(\`/projects/\${params.projectId}\`);
}

function ProjectSettings() {
  const actionData = useActionData() as { error?: string } | undefined;
  const navigation = useNavigation();
  const submitting = navigation.state === "submitting";

  return (
    <Form method="post">
      <input name="name" defaultValue="" />
      {actionData?.error ? <p role="alert">{actionData.error}</p> : null}
      <button type="submit" disabled={submitting}>
        {submitting ? "保存中…" : "保存"}
      </button>
    </Form>
  );
}
\`\`\`

### 3.4 errorElement 与 useRouteError

\`errorElement\` 捕获两类错误：loader/action 抛出的异常，以及该分支组件渲染时抛出的异常。它在**同一路由层级替换整个分支**，所以不要把 \`errorElement\` 写在叶子路由上却期望保住布局——想要布局不消失，就把 \`errorElement\` 放在父路由。

\`\`\`tsx
import { isRouteErrorResponse, useRouteError } from "react-router-dom";

function ProjectError() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) {
    return <p>项目不存在或已被删除</p>;
  }
  return <p>加载出错：{error instanceof Error ? error.message : "未知错误"}</p>;
}
\`\`\`

用 \`throw new Response("...", { status: 404 })\` 表达 HTTP 语义，页面就能同时拿到状态码和文案；用普通 \`Error\` 则表示「客户端异常」。

### 3.5 redirect：把守卫写进数据层

\`\`\`tsx
import { redirect, type LoaderFunctionArgs } from "react-router-dom";

export async function requireAuthLoader({ request }: LoaderFunctionArgs) {
  const user = await getCurrentUser();
  if (!user) {
    const url = new URL(request.url);
    throw redirect(\`/login?from=\${encodeURIComponent(url.pathname + url.search)}\`);
  }
  return user;
}
\`\`\`

\`redirect\` 本质是一个带 \`Location\` 头的 \`Response\`，在 loader / action 里 \`throw\` 或 \`return\` 都可以；\`replace\` 选项用于避免登录页堆进历史栈。用 \`throw\` 的好处是类型上不需要伪造返回值。

### 3.6 一次导航的完整时序

\`\`\`text
用户点击 <Link to="/projects/42">
        │
        ▼
┌──────────────────────────────────────────────────────┐
│ 1. 匹配：用新 location 算出整条路由分支              │
│    /  →  projects/:projectId  →  index               │
└──────────────────────────────────────────────────────┘
        │  同一轮并行发起，组件尚未渲染
        ├───────────────► loader(AppLayout)        ──┐
        ├───────────────► loader(projectLoader)    ──┤ await fetch
        └───────────────► route.lazy() 加载页面模块  ──┘
        │
        ▼  全部 resolve（任一 reject 则转 errorElement）
┌──────────────────────────────────────────────────────┐
│ 2. 一次性提交渲染（数据已就位，组件内无 loading 分支）│
│    <AppLayout> → <Outlet> → <ProjectLayout>          │
│                → <Outlet> → <ProjectOverview>        │
└──────────────────────────────────────────────────────┘
        │
        ▼
  useNavigation().state: "loading" ──► "idle"
\`\`\`

对比传统写法：组件挂载 → \`useEffect\` 发请求 → \`setState\` → 渲染空态 → 数据到达 → 再渲染。每一次进入详情页都是「空白闪烁 + 额外一次渲染」，父子组件各自请求还会形成瀑布。loader 把「取数据」搬到路由层，让**数据成为导航的一部分**，这也是「Router 真正要解决的是数据与 URL 同步」的含义。

**取舍**：loader 让页面拿到数据时组件已是「就绪状态」，逻辑更干净；代价是导航变慢（必须等数据才能切换），需要用 \`useNavigation\` 做 pending UI，或用 \`defer\` + \`<Await>\` 做流式降级。纯展示型、数据可后置的页面，用组件内请求反而更快看到骨架。

---

## 四、懒加载与代码分割

### 4.1 route.lazy（v6.4+）

\`route.lazy\` 在导航期按需加载路由模块，并把 \`loader\`、\`action\`、\`ErrorBoundary\` 一起带进来：

\`\`\`tsx
const router = createBrowserRouter([
  {
    path: "settings",
    lazy: async () => {
      const mod = await import("./routes/project-settings");
      return { Component: mod.default, loader: mod.loader };
    },
  },
]);
\`\`\`

它不是 \`React.lazy\` 的语法糖：\`lazy\` 返回的路由片段可以被数据路由在**导航阶段**解析，因此模块下载与 loader 取数可以并行；首屏命中懒路由时用 \`HydrateFallback\` 兜底。限制是 \`lazy\` 只能返回渲染与数据相关字段（\`Component\`、\`loader\`、\`action\`、\`ErrorBoundary\`、\`handle\`），**不能返回 \`path\`、\`index\`、\`children\`**——路径结构必须在建表时静态可知。

### 4.2 React.lazy + Suspense 的差异

\`\`\`tsx
const ProjectSettings = React.lazy(() => import("./routes/project-settings"));

<Route
  path="settings"
  element={
    <Suspense fallback={<Spinner />}>
      <ProjectSettings />
    </Suspense>
  }
  loader={projectSettingsLoader}
/>;
\`\`\`

| 维度 | \`route.lazy\` | \`React.lazy\` |
| --- | --- | --- |
| 加载时机 | 导航期，与 loader 并行 | 渲染期，组件第一次被渲染时 |
| 能带 loader/action | 能 | 不能，需单独静态声明 |
| 失败兜底 | 交给 \`errorElement\` | 交给 \`Suspense\` 上层的 Error Boundary |
| 首屏体验 | 可用 \`HydrateFallback\` 统一控制 | fallback 只覆盖该子树 |
| 适用 | 数据路由 | 非路由场景、局部组件 |

### 4.3 loader 与懒加载的配合

\`React.lazy\` 的常见坑是「loader 已经在取数，组件模块却要等渲染到才下载」，等于串行。v7 framework mode 里 \`<Link prefetch="intent">\`（hover/focus 时预取模块与数据）能消除这段等待；library mode 下可以自己在 hover 时 \`import()\` 预热模块：

\`\`\`tsx
function ProjectLink({ id }: { id: string }) {
  return (
    <Link
      to={\`/projects/\${id}\`}
      onMouseEnter={() => void import("./routes/project-settings")}
    >
      project {id}
    </Link>
  );
}
\`\`\`

**取舍**：\`route.lazy\` 能真正把「加载代码」纳入导航事务，是数据路由下的默认选择；\`React.lazy\` 更通用，但在路由层使用会把 loader 与组件拆成两条时间线，容易退化成瀑布。

---

## 五、认证与权限：路由级守卫

### 5.1 loader 中 redirect：无闪烁守卫

把 \`requireAuthLoader\` 挂在受保护分支的父路由上，未登录时导航会在「提交渲染」之前被重定向，用户不会看到受保护页面的任何一帧：

\`\`\`tsx
const router = createBrowserRouter([
  { path: "/login", element: <Login /> },
  {
    path: "/",
    element: <AppLayout />,
    children: [
      {
        element: <ProtectedLayout />,
        loader: requireAuthLoader,
        children: [
          { path: "dashboard", element: <Dashboard /> },
          { path: "projects/:projectId", loader: projectLoader, element: <ProjectLayout /> },
        ],
      },
    ],
  },
]);
\`\`\`

注意守卫的生效范围：loader 只在**进入该分支时**执行一次。会话中途 token 过期不会自动重跑 loader，需要配合接口层的 401 拦截统一 \`navigate("/login")\`，或对关键分支设置 \`shouldRevalidate\` 在每次导航时重新校验。

### 5.2 Outlet 布局守卫：适合客户端态

如果登录态只存在于内存（例如 token 存于内存 + refresh cookie），首次进入时 loader 拿不到，可以让一个布局组件负责判断：

\`\`\`tsx
function ProtectedLayout() {
  const user = useAuthStore((s) => s.user);
  const location = useLocation();

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  return <Outlet />;
}
\`\`\`

它在渲染期判断，因此会先渲染一次再跳转（可能有一帧空白）；好处是能直接消费 Context/状态库，并随登录态变化实时响应。

### 5.3 与状态管理解耦

关键约束：**loader 在 React 组件树之外执行，不能 \`useContext\`、不能 \`useSelector\`**。所以鉴权逻辑不要藏在组件里，而是抽成独立模块：

\`\`\`ts
// auth.ts —— 不依赖 React
export async function getCurrentUser(): Promise<{ id: string } | null> {
  const res = await fetch("/api/me", { headers: withAuthHeader() });
  return res.ok ? ((await res.json()) as { id: string }) : null;
}
\`\`\`

loader 调 \`getCurrentUser()\`，组件调同一个函数或读 store，两边共享同一份事实来源，避免「loader 认为已登录、组件认为未登录」的割裂。另一个方向是权限粒度：菜单级隐藏放在组件层（拿得到用户信息），路由级拦截放在 loader，两者职责分开。

**取舍**：loader 守卫零闪烁但无法响应会话中途变化；布局守卫实时但会闪。生产里通常两者并用——loader 管首屏与直接输入 URL，布局守卫管会话过期。

---

## 六、SPA 路由 vs Next.js 文件路由

| 维度 | React Router（SPA / library mode） | Next.js App Router |
| --- | --- | --- |
| 路由定义 | 代码中声明 \`RouteObject[]\` | 文件系统约定（\`app/**/page.tsx\`、\`layout.tsx\`） |
| 数据获取 | \`loader\` / \`action\`，导航期执行 | Server Component 内 \`async\` 取数、Route Handler |
| 缓存模型 | 客户端缓存，需自己实现 | 请求记忆化、路由缓存、可配 revalidate |
| SSR / SEO | 默认无，需自行搭建或选 framework mode | 内置流式 SSR、Metadata API |
| 部署要求 | 任意静态托管 + history 回退（\`/* → /index.html\`） | Node/Edge 运行时；纯静态导出会牺牲动态能力 |
| 心智模型 | 客户端优先，数据与 UI 同一进程 | 服务端优先，默认在服务器上取数与渲染 |
| 迁移成本 | 与现有 REST/GraphQL 后端天然契合 | 需要接受 RSC、Server Action 的约束 |

选型结论：

- **内部后台、管理端、已有成熟 API 的项目**：React Router 更轻，路由即代码，权限过滤、动态路由都好做；部署只需要静态托管加重写规则，成本最低。
- **内容站、电商、对 SEO 与首屏有硬要求**：Next.js 的文件路由 + SSR 直接省掉一整套同构渲染基建。
- **边界正在消失**：React Router v7 的 framework mode 也提供 SSR、预渲染和 \`prefetch\`，Next.js 也可以用客户端组件做纯 SPA。选型时看「数据在哪一侧产生」比看「路由怎么定义」更可靠。

最后补一个部署细节：SPA 用 History 路由时，直接访问 \`/projects/42\` 会被静态服务器当成文件路径返回 404，必须配置回退到 \`index.html\`（Nginx \`try_files $uri /index.html;\`）。Hash 路由（\`createHashRouter\`）不需要这条规则，但 URL 不美观、不利于 SEO。

---

## 面试可讲点

### 1. v6 相对 v5 最本质的变化是什么？

- **问题**：多数人只答「Switch 变 Routes、component 变 element」，停留在 API 层。
- **方案**：本质是**路由从平铺列表变成树**：匹配按权重排名而非顺序，布局靠嵌套 + \`<Outlet>\` 复用，路径与链接默认相对，配置可以用 \`useRoutes\` 表达成数据。
- **取舍**：树形结构让布局复用和代码分割更自然，但学习成本上升；平铺写法在超大型路由表里反而更难维护，所以 v6 才提供了对象化的逃生口。

### 2. loader 解决了什么问题？和 useEffect 请求有什么本质区别？

- **问题**：组件内请求会产生「空态闪烁 → 数据到达 → 再渲染」，父子各自请求还会形成瀑布。
- **方案**：loader 在导航期预取，同一导航内各级 loader 并行，数据就绪后一次性提交渲染；提交后自动 revalidation，action 完成后列表自动刷新。
- **取舍**：换来无闪烁与数据一致性，代价是导航被数据阻塞，需要 \`useNavigation\` 做 pending UI 或 \`defer\` 做流式降级；纯展示页面用组件内请求反而首屏更快。

### 3. 路由级鉴权为什么优先放 loader？

- **问题**：在组件里判断登录态再 \`<Navigate>\`，会先渲染受保护内容一帧，存在闪烁与信息泄露风险。
- **方案**：父路由挂 \`requireAuthLoader\`，未登录直接 \`throw redirect("/login?from=...")\`，导航在提交渲染前就被拦截。
- **取舍**：loader 拿不到 Context，鉴权要抽成独立模块；且它只在进入分支时执行，会话中途过期仍需接口层 401 兜底。

### 4. route.lazy 和 React.lazy 怎么选？

- **问题**：两者都能做代码分割，混用后 loader 与组件加载变成串行。
- **方案**：数据路由下用 \`route.lazy\`，导航期就把 \`Component\`、\`loader\`、\`ErrorBoundary\` 一起取回，与取数并行；非路由的局部组件用 \`React.lazy\` + \`Suspense\`。
- **取舍**：\`route.lazy\` 不能定义 \`path\`/\`children\`，路由结构必须静态可知；\`React.lazy\` 更灵活，但在路由层使用会削弱数据路由的时序优势。

### 5. React Router 和 Next.js 怎么选？

- **问题**：两者都能做「页面 + 路由 + 数据」，容易被当成同一层东西比较。
- **方案**：看数据在哪产生——已有 REST/GraphQL、以客户端交互为主选 React Router；需要 SSR/SEO/RSC、数据在服务端选 Next.js；部署上 SPA 必须配 history 回退。
- **取舍**：React Router 更轻、部署自由，但 SSR 与缓存要自建；Next.js 开箱即用，但绑定运行时与框架约定，迁移成本高。

### 6. 哪些状态应该放进 URL？

- **问题**：筛选、分页、Tab 放在 \`useState\` 里，刷新丢失、无法分享、前进后退失效。
- **方案**：用 \`useSearchParams\` 承载可分享状态，用 \`useParams\` 承载资源标识，\`useLocation\` 只读用于埋点与动画；只有瞬时 UI 状态留在组件内。
- **取舍**：URL 变长、需要处理默认值与非法值；但换来可分享、可回放、可与 loader 联动的导航语义，收益远大于成本。
`;export{n as default};
