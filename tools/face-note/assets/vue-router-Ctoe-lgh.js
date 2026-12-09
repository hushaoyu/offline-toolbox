const e=`---
title: "Vue Router 4：路由模式、导航守卫与权限控制实战"
category: "Vue"
tags: ["vue3", "vue-router", "history", "guard", "permission"]
difficulty: "中等"
---

# Vue Router 4：路由模式、导航守卫与权限控制实战

> **本文目标**：把 Vue Router 4 的四条主线讲透——hash / history / memory 三种模式的底层差异与刷新 404 的根因、routes 数组如何被编译成 matcher、一次导航中十几个守卫的精确执行顺序，以及以 \`addRoute\` 为核心的动态权限方案；最后补齐懒加载、keep-alive、scrollBehavior 等工程细节。  
> **面试定位**：Vue 生态必考模块。P5 要能说清两种模式的区别和 basic 守卫用法，P6 要能画出完整守卫链、写出登录 + 动态路由方案，P7 要能从"URL 命中服务器路径"这一根因出发解释 404，并把守卫顺序讲成"鉴权应该放在哪一层"的工程取舍。

---

## 目录

1. [三种路由模式：hash、history 与 memory](#一三种路由模式hashhistory-与-memory)
2. [路由匹配原理：从 routes 数组到 matcher](#二路由匹配原理从-routes-数组到-matcher)
3. [导航解析流程：守卫链的完整顺序](#三导航解析流程守卫链的完整顺序)
4. [权限控制实战：登录态与动态路由](#四权限控制实战登录态与动态路由)
5. [路由懒加载：chunk 拆分与预取](#五路由懒加载chunk-拆分与预取)
6. [四个高频坑与正确写法](#六四个高频坑与正确写法)
7. [面试可讲点](#面试可讲点)

---

## 一、三种路由模式：hash、history 与 memory

### 1.1 hash 模式：井号之后的"法外之地"

hash 模式利用 URL 中 \`#\` 之后的片段（fragment）来保存路由状态，形如 \`https://example.com/#/user/42\`。

它之所以"天然可用"，是因为浏览器有一条硬性约定：**fragment 不参与 HTTP 请求**。把 \`/#/user/42\` 发给服务器时，请求行里只有 \`GET / HTTP/1.1\`，\`#\` 及之后的内容在浏览器端就被剥离了。因此无论用户刷新多少次、直接粘贴多深的链接，服务器收到的永远是 \`/\`，返回 \`index.html\`，前端再读取 \`location.hash\` 完成匹配。

\`\`\`ts
import { createRouter, createWebHashHistory } from 'vue-router'

const router = createRouter({
  history: createWebHashHistory(),
  routes: []
})
\`\`\`

配套的监听是 \`hashchange\` 事件。优点是零服务端配置、兼容性最好，适合无法修改 Nginx 的静态托管；缺点是 URL 带 \`#\` 不美观、页内锚点失效、OAuth 等第三方回调可能丢弃 \`#\` 之后的内容，且服务端拿不到完整路径，不利于 SEO 与埋点。

### 1.2 history 模式：pushState 换来的"真 URL"

history 模式使用 HTML5 History API，URL 形如 \`https://example.com/user/42\`，与后端路由风格一致，没有 \`#\`。

\`\`\`ts
import { createRouter, createWebHistory } from 'vue-router'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: []
})
\`\`\`

核心 API 只有两个：

- \`history.pushState(state, title, url)\` / \`replaceState(...)\`：**修改地址栏但不发起请求**，也不会触发页面刷新。这是前端路由能够"无刷新换页"的根本。
- \`popstate\` 事件：用户点击浏览器前进/后退、或调用 \`history.back()\` 时触发，Vue Router 借此同步内部状态并重新匹配。

还有一个细节：\`pushState\` 本身**不会**触发 \`popstate\`，所以 \`router.push\` 之后的导航流程由 Vue Router 手动接管，只有用户前进/后退才走 \`popstate\` 分支。

history 模式的代价是：**URL 变成了真实的服务器路径**。用户刷新 \`/user/42\` 时，浏览器会老老实实向服务器请求 \`GET /user/42\`。如果服务器上没有这个资源（纯前端项目当然没有），就会返回 404。这就是"history 模式刷新 404"的全部根因。

### 1.3 memory 模式：没有地址栏的路由

第三种是 \`createMemoryHistory()\`，它把路由栈存在内存里，完全不碰 \`location\` 和 \`history\`。

\`\`\`ts
import { createRouter, createMemoryHistory } from 'vue-router'

// SSR：每次请求创建一个独立实例，避免多个请求共享路由状态
export function createAppRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes
  })
}
\`\`\`

适用场景有两个：**SSR**（服务端没有 \`window\`，且必须为每个请求隔离路由状态）和**单元测试**（可以直接断言 \`router.currentRoute.value.fullPath\`，不受 jsdom 地址栏干扰）。浏览器里使用会导致地址栏不变、前进后退失效，一般不要选。

### 1.4 刷新 404 的根因与三种解法

把一次刷新拆开看，问题非常清楚：

\`\`\`text
用户刷新 https://example.com/user/42 （history 模式）
──────────────────────────────────────────────────────────
浏览器  ──GET /user/42──▶  服务器
                              │
                              ├─ 有 /user/42 这个文件？ ── 是 ──▶ 返回文件（正常）
                              │
                              └─ 没有 ──▶ 404 Not Found  ❌ 页面白屏
\`\`\`

而 SPA 真正需要的是：不管请求什么路径，都先返回 \`index.html\`，让前端路由接管后续匹配。这就是所谓的 **rewrite 回退（fallback）**。

\`\`\`nginx
server {
  listen       80;
  root         /usr/share/nginx/html;
  index        index.html;

  location / {
    # 不存在的路径统一回退到 SPA 入口，交给前端路由匹配
    try_files $uri $uri/ /index.html;
  }
}
\`\`\`

三种常见解法：

1. **服务端 rewrite**：如上，Nginx 用 \`try_files\`，Apache 用 \`.htaccess\` 的 \`FallbackResource /index.html\`，Node/Express 用 \`app.get('*', ...)\` 兜底。这是标准答案。
2. **换回 hash 模式**：零配置，代价是 URL 带 \`#\`。
3. **预渲染 / SSG**：用 \`vite-plugin-prerender\` 之类为每个路由生成静态 HTML，适合内容型站点，但后台系统不适用。

子路径部署时（如 \`/admin/\`），\`createWebHistory\` 必须传入 base，Nginx 的 \`try_files\` 也要指向子目录下的 \`index.html\`，否则会出现"刷新 404"与"静态资源 404"的组合故障。

---

## 二、路由匹配原理：从 routes 数组到 matcher

### 2.1 createRouter 做了什么

\`createRouter\` 并不是简单地"把 routes 存起来"，它在初始化时**把所有路由记录规范化并编译成匹配器**。

\`\`\`ts
const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: Home },
    {
      path: '/user/:id',
      component: UserLayout,
      children: [
        { path: '', name: 'user-profile', component: UserProfile },
        { path: 'posts', name: 'user-posts', component: UserPosts }
      ]
    }
  ]
})
\`\`\`

内部流程可以概括为：

1. **规范化**：补全 \`path\`（子路由相对路径拼接成 \`/user/:id/posts\`）、继承 \`meta\`、生成 \`matched\` 数组。
2. **编译**：把 \`string | RegExp\` 形式的 path 编译成 \`(path: string) => RouteRecord | undefined\` 的匹配函数，同时抽出 \`params\` 的键名。
3. **索引**：Vue Router 4 会根据路径的**静态前缀**做分组（score 机制），让"静态路径优先于动态参数"成为默认行为，所以 \`/user/new\` 会优先命中静态路由，无需关心声明顺序。

匹配结果不是一个路由记录，而是一个 \`RouteLocationMatched[]\`。\`route.matched\` 就是从根到当前页面的完整链路，\`<router-view>\` 正是靠它做层级渲染的。

### 2.2 path-to-regexp 思路：把 \`/user/:id\` 变成正则

Vue Router 4 的 matcher 借鉴了 \`path-to-regexp\` 的思路（4.x 起为减小体积自行实现了精简版），核心是把参数占位符替换为捕获组：

\`\`\`ts
// 概念示意，非源码逐行复刻
function compile(path: string) {
  const keys: string[] = []
  const pattern = path
    .replace(/\\//g, '\\\\/')
    .replace(/:(\\w+)/g, (_, key) => {
      keys.push(key)
      return '([^\\\\/]+)'
    })
  return { keys, regex: new RegExp(\`^\${pattern}$\`) }
}

compile('/user/:id')
// keys   -> ['id']
// regex  -> /^\\/user\\/([^\\/]+)$/
\`\`\`

掌握这个模型后，三个现象就都能解释了：

- \`:id\` 默认只匹配单段（\`[^/]+\`），所以 \`/user/42/posts\` 不会命中 \`/user/:id\`；
- \`:pathMatch(.*)*\` 中的 \`(.*)\` 允许跨段匹配，\`*\` 表示可重复零次或多次，因此能兜住任意深度的路径；
- 自定义正则 \`:id(\\\\d+)\` 会替换默认捕获组，于是 \`/user/abc\` 直接不匹配，可以用于"数字 ID 才走详情页"这类约束。

### 2.3 嵌套路由与 \`<router-view>\` 的层级出口

嵌套路由的本质是**渲染出口的嵌套**，而不是路径的嵌套。父组件模板里必须自己放一个 \`<router-view>\`，子路由才会渲染在那里：

\`\`\`vue
<!-- UserLayout.vue -->
<script setup lang="ts">
import { RouterView } from 'vue-router'
<\/script>

<template>
  <section class="user-layout">
    <aside>用户中心导航</aside>
    <main>
      <!-- 子路由的出口，没有它子页面不会显示 -->
      <RouterView />
    </main>
  </section>
</template>
\`\`\`

对应关系是：\`route.matched[0]\` 渲染在 \`App.vue\` 的 \`<router-view>\`，\`matched[1]\` 渲染在 \`UserLayout\` 的 \`<router-view>\`，以此类推。层级深度由 \`matched.length\` 决定，所以"子路由不显示"的第一排查项永远是——父组件里是不是漏了 \`<RouterView />\`。

另外，\`path: ''\` 的子路由是**默认子路由**，访问 \`/user/42\` 时会同时渲染父布局与默认子组件；如果要让父路径本身重定向，写成 \`{ path: '', redirect: { name: 'user-profile' } }\` 即可。还有一个限制：**子路由以 \`/\` 开头会被视为绝对路径**，不再是父子关系，\`matched\` 也就断了。

---

## 三、导航解析流程：守卫链的完整顺序

### 3.1 一次完整导航的守卫顺序

这是本专题最值得背下来的一张图。假设从 \`/user/1\` 跳转到 \`/user/2\`，且两者复用同一个组件：

\`\`\`text
router.push('/user/2')
        │
        ▼
① 失活组件  beforeRouteLeave(to, from)           组件内守卫
        │  （next(false) 可终止；next('/login') 可改道）
        ▼
② 全局      beforeEach(to, from)                 最常用的鉴权位
        │
        ▼
③ 复用组件  beforeRouteUpdate(to, from)          仅同一组件被复用时触发
        │  （/user/1 → /user/2，组件实例不变）
        ▼
④ 路由配置  beforeEnter(to, from)                写在 routes 里的单条路由守卫
        │
        ▼
⑤ 解析异步  解析所有 matched 记录中的异步组件
        │  （await 完成 () => import() 的 Promise）
        ▼
⑥ 激活组件  beforeRouteEnter(to, from, next)     此时实例尚未创建，this 不可用
        │  ⚠️ 唯一支持 next(vm => {}) 回调的守卫
        ▼
⑦ 全局      beforeResolve(to, from)              所有守卫与异步组件都已完成
        │
        ▼
⑧ 导航确认  isReady / currentRoute 更新
        │
        ▼
⑨ 全局      afterEach(to, from)                  导航已提交，无法阻止
        │
        ▼
⑩ DOM 更新  组件渲染、beforeRouteEnter 的 next(vm) 回调执行
\`\`\`

几个必须记住的结论：

- **离开类守卫在前，进入类守卫在后**，全局 \`beforeEach\` 夹在中间；所以"控制能不能进"的鉴权逻辑放 \`beforeEach\`，"控制能不能走"的未保存提示放 \`beforeRouteLeave\`。
- **\`beforeRouteUpdate\` 只在复用组件时出现**，如果是不同组件，链路里就没有 ③。
- **异步组件解析在 \`beforeRouteEnter\` 之前**，这保证了进入守卫拿到的 \`to\` 已经是可用的组件。
- **\`afterEach\` 无法阻止导航**，它只能做事后处理（关闭进度条、埋点、设置标题），不要在里面写鉴权。
- 任何一个前置守卫返回 \`false\`，后续守卫全部不执行；如果改道（返回一个路由地址），会**以新目标重新走一遍完整链路**，而不是从当前步骤继续。

### 3.2 每个守卫能访问什么

| 守卫 | 所在位置 | 能否拿到组件实例 | 典型用途 |
|------|----------|------------------|----------|
| \`beforeRouteLeave\` | 组件内 | ✅ \`this\` | 未保存表单拦截 |
| \`beforeEach\` | 全局 | ❌（可用 store） | 登录校验、埋点开始 |
| \`beforeRouteUpdate\` | 组件内 | ✅ \`this\` | 同组件换参数重新拉数据 |
| \`beforeEnter\` | 路由配置 | ❌ | 单页面级额外校验 |
| \`beforeRouteEnter\` | 组件内 | ❌ 需 \`next(vm => {})\` | 进入前的数据预取 |
| \`beforeResolve\` | 全局 | ❌ | 等待所有异步依赖就绪 |
| \`afterEach\` | 全局 | ❌ | 关闭进度条、改 title |

### 3.3 \`next\` 与返回值：Vue Router 4 的新写法

Vue Router 3 时代守卫必须调用 \`next()\`，漏写会导致导航卡死。Vue Router 4 保留了 \`next\` 以兼容迁移，但**推荐直接用返回值**表达结果：

\`\`\`ts
// ❌ 旧写法：容易漏调 next 导致"点了没反应"
router.beforeEach((to, from, next) => {
  if (!isLogged() && to.meta.requiresAuth) {
    next({ name: 'login', query: { redirect: to.fullPath } })
  } else {
    next()
  }
})

// ✅ 推荐写法：返回值即结果
router.beforeEach((to) => {
  if (!isLogged() && to.meta.requiresAuth) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }
  return true // 或 undefined，都表示放行
})
\`\`\`

返回值语义：\`false\` 取消导航；路由地址（对象或字符串）表示重定向；\`true\` / \`undefined\` 表示放行。注意**不要在同一个守卫里既调用 \`next\` 又返回值**，两者混用会产生不可预期的重复导航。

\`beforeRouteEnter\` 是唯一的例外——此时组件实例还没创建，所以守卫的第三个参数 \`next\` 支持传入回调，回调会在**组件挂载之后**执行，参数就是组件实例：

\`\`\`vue
<script setup lang="ts">
import { ref } from 'vue'
import { onBeforeRouteEnter } from 'vue-router'

const chartRef = ref<HTMLDivElement | null>(null)

function initChart() {
  // 依赖已挂载的真实 DOM
  if (chartRef.value) {
    renderChart(chartRef.value)
  }
}

// 暴露给 next(vm => ...) 回调，否则外部拿不到这个方法
defineExpose({ initChart })

onBeforeRouteEnter((_to, _from, next) => {
  next((vm) => {
    // 回调执行时实例已挂载，可以安全访问 DOM
    ;(vm as unknown as { initChart: () => void }).initChart()
  })
})
<\/script>
\`\`\`

实际项目里更常见的做法是"守卫里只发请求、把结果写进 store，\`next()\` 直接放行"，只有必须操作实例（初始化图表、聚焦输入框、滚动到锚点）时才用 \`next(vm)\`。在 \`<script setup>\` 中，组合式 API 形式是 \`onBeforeRouteEnter\` / \`onBeforeRouteUpdate\` / \`onBeforeRouteLeave\`，注册的守卫会随组件卸载自动清理，这也是它比 Options API 写法更安全的地方。

---

## 四、权限控制实战：登录态与动态路由

### 4.1 先分清两件事：认证与授权

工程上常把权限拆成两层：

- **认证（Authentication）**：你是谁？未登录就跳登录页，属于"能不能进门"。
- **授权（Authorization）**：你能看什么？已登录但角色不够就跳 403，属于"进门后能进哪个房间"。

两者放在不同位置：认证用全局 \`beforeEach\` 统一拦截最省事；授权既可以继续放 \`beforeEach\` 读 \`meta.roles\`，也可以用后端返回的菜单/路由表来"物理隔离"——用户根本没有那条路由，自然也就访问不到。

### 4.2 登录态校验：跳登录并带 redirect

\`\`\`ts
// src/router/guards.ts
import type { Router } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

const WHITE_LIST = ['/login', '/403', '/404']

export function setupGuards(router: Router) {
  router.beforeEach((to) => {
    const auth = useAuthStore()

    // 1. 白名单直接放行
    if (WHITE_LIST.includes(to.path)) return true

    // 2. 未登录：跳登录，并把原目标塞进 query
    if (!auth.token) {
      return {
        name: 'login',
        query: { redirect: to.fullPath }
      }
    }

    // 3. 已登录但用户信息还没拉过（刷新页面后的第一次导航）
    if (!auth.user) {
      return auth.fetchUser().then(() => true).catch(() => {
        auth.logout()
        return { name: 'login', query: { redirect: to.fullPath } }
      })
    }

    // 4. 角色不够：单独给 403，避免和"未登录"混为一谈
    const roles = to.meta.roles as string[] | undefined
    if (roles && !roles.some((role) => auth.roles.includes(role))) {
      return { name: 'forbidden' }
    }

    return true
  })

  router.afterEach((to) => {
    document.title = (to.meta.title as string) ?? '后台管理系统'
  })
}
\`\`\`

登录页消费 \`redirect\` 时要注意安全：只接受站内路径，避免开放重定向。

\`\`\`ts
// src/views/LoginView.vue 中的提交逻辑
const route = useRoute()
const router = useRouter()

async function onSubmit() {
  await auth.login(form)
  const redirect = route.query.redirect
  const target =
    typeof redirect === 'string' && redirect.startsWith('/')
      ? redirect
      : '/dashboard'
  await router.replace(target)
}
\`\`\`

\`/login\` 必须放进白名单，否则会出现"跳登录 → 被拦 → 再跳登录"的死循环；跳转用 \`replace\`，避免用户点返回又回到登录页。

### 4.3 动态路由：addRoute 与菜单生成

"前端固定路由表 + \`meta.roles\` 过滤"实现简单，但所有页面代码仍会打进 bundle，用户改一下 URL 依然可能摸到页面（虽然会被守卫挡住）。更彻底的做法是**后端按角色下发路由表，前端 \`addRoute\` 动态注册**。

\`\`\`ts
// src/router/index.ts
import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'

export const constantRoutes: RouteRecordRaw[] = [
  { path: '/login', name: 'login', component: () => import('@/views/LoginView.vue') },
  { path: '/403', name: 'forbidden', component: () => import('@/views/ForbiddenView.vue') },
  { path: '/:pathMatch(.*)*', name: 'not-found', component: () => import('@/views/NotFoundView.vue') }
]

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: constantRoutes,
  scrollBehavior: () => ({ top: 0 })
})

export default router
\`\`\`

\`\`\`ts
// src/router/permission.ts
import type { RouteRecordRaw } from 'vue-router'
import router from './index'
import { useAuthStore } from '@/stores/auth'

// 视图组件映射：后端只下发字符串 key，避免把组件函数序列化
const viewModules = import.meta.glob('@/views/**/*.vue')

function toRouteRecord(item: MenuItem): RouteRecordRaw {
  const loader = viewModules[\`/src/views/\${item.component}.vue\`]
  if (!loader) throw new Error(\`未找到视图组件: \${item.component}\`)
  return {
    path: item.path,
    name: item.name,
    component: loader,
    meta: { title: item.title, roles: item.roles, icon: item.icon },
    children: item.children?.map(toRouteRecord)
  }
}

export async function registerDynamicRoutes() {
  const auth = useAuthStore()
  const menus = await auth.fetchMenus() // 后端返回当前角色可见的菜单树

  menus.forEach((item) => {
    // addRoute 可重复注册，但同名路由会先被移除再覆盖
    router.addRoute(toRouteRecord(item))
  })

  // 关键：动态路由加完后，当前这次导航需要重新解析一次
  // 否则直接访问深链接时仍会命中兜底的 404
  await router.replace(router.currentRoute.value.fullPath)
}
\`\`\`

这里有两个高频追问：

**为什么 \`addRoute\` 之后要重新导航？** 因为 \`addRoute\` 只改变 matcher，不会重新匹配当前 URL；刷新 \`/order/list\` 时会先命中 404，必须 \`replace\` 一次同一地址。

**子路由挂在谁下面？** 如果布局是"侧边栏 + 内容区"，应该把动态路由作为某个布局路由的 \`children\`，即 \`router.addRoute('layout', routeRecord)\`，而不是一条条挂到根上，否则每条路由都得重复渲染布局。

### 4.4 退出登录：resetRouter 与清理顺序

动态路由必须能删干净，否则换账号登录后上一个角色的路由还在，权限形同虚设。

\`\`\`ts
// src/router/reset.ts
import router from './index'
import { constantRoutes } from './index'

export function resetRouter() {
  // 思路一：记录并逐个删除
  const constantNames = new Set(
    constantRoutes.map((r) => r.name).filter(Boolean) as string[]
  )
  router.getRoutes().forEach((route) => {
    if (route.name && !constantNames.has(route.name as string)) {
      router.removeRoute(route.name)
    }
  })
}

// 思路二：用新 matcher 覆盖旧 matcher（Vue Router 4.1+ 的 addRoute 返回值）
let removeRouteFns: Array<() => void> = []

export function addTrackedRoute(record: Parameters<typeof router.addRoute>[0]) {
  removeRouteFns.push(router.addRoute(record))
}

export function clearTrackedRoutes() {
  removeRouteFns.forEach((remove) => remove())
  removeRouteFns = []
}
\`\`\`

退出登录的完整顺序是：先 \`clearTrackedRoutes()\` → 再清空 token / 用户信息 / 菜单缓存 → 最后 \`router.replace('/login')\`；顺序反了会出现"守卫先重定向、动态路由还没删"的竞态。

### 4.5 404 兜底：从 \`'*'\` 到 \`'/:pathMatch(.*)*'\`

Vue Router 3 里的 \`{ path: '*', component: NotFound }\` 在 Vue Router 4 会直接报错，因为 4.x 废弃了 \`*\` 写法，统一改为具名参数 + 自定义正则 + 可重复修饰符：

\`\`\`ts
// ✅ Vue Router 4 的正确写法
{ path: '/:pathMatch(.*)*', name: 'not-found', component: NotFoundView }
\`\`\`

\`(.*)\` 允许匹配包含 \`/\` 的内容，末尾的 \`*\` 允许重复匹配多段。只写 \`/:pathMatch(.*)\` 也能匹配单层，但多级路径如 \`/a/b/c\` 会失败。另外，**404 路由必须最后注册**：虽然 Vue Router 4 会按 score 排序、通配路由优先级最低，但动态 \`addRoute\` 之后仍建议确认兜底路由在列表末尾，必要时重新注册一次。

权限控制的整体流程可以概括为：

\`\`\`text
应用启动 / 刷新页面
        │
        ▼
有 token ？ ── 否 ──▶ /login?redirect=当前地址 ──▶ 登录成功 ──┐
        │ 是                                                  │
        ▼                                                     │
动态路由已注册 ？ ── 否 ──▶ fetchMenus() ──▶ addRoute() ──▶ replace(fullPath)
        │ 是                                                  │
        ▼                                                     │
to.meta.roles 校验 ── 不通过 ──▶ /403                         │
        │ 通过                                                │
        ▼                                                     │
渲染页面 / 拉取用户信息 ◀─────────────────────────────────────┘

退出登录：removeRoute 全部动态路由 ──▶ 清 store ──▶ replace('/login')
\`\`\`

---

## 五、路由懒加载：chunk 拆分与预取

### 5.1 \`() => import()\` 到底发生了什么

路由配置里的 \`component\` 既可以是一个组件对象，也可以是一个返回 Promise 的函数：

\`\`\`ts
const routes: RouteRecordRaw[] = [
  {
    path: '/dashboard',
    name: 'dashboard',
    // 动态 import：打包工具看到它就会单独拆出一个 chunk
    component: () => import('@/views/DashboardView.vue')
  },
  {
    path: '/order/list',
    name: 'order-list',
    component: () => import(/* webpackChunkName: "order" */ '@/views/order/OrderList.vue')
  }
]
\`\`\`

关键在于：\`import()\` 是**运行时**才发起模块请求的语法，返回 Promise。构建工具（Vite 用 Rollup，Vue CLI 用 webpack）在静态分析阶段把它识别为"拆分点"，生成独立文件，并把原来的 \`import\` 改写成运行时加载函数。

\`\`\`text
构建产物
─────────────────────────────────────────────
index-3f2a1c.js      主包：vue + vue-router + 布局 + 登录页
DashboardView-8b1e2d.js   ┐
OrderList-4c9a77.js       ├─ 按路由拆分的 chunk，首次访问才下载
UserDetail-2d6f90.js      ┘
─────────────────────────────────────────────

运行时：
push('/order/list') ──▶ 匹配路由 ──▶ component 是函数 ──▶ 调用它
                                        │
                                        ▼
                              浏览器请求 OrderList-4c9a77.js
                                        │
                                        ▼
                              模块就绪 ──▶ 进入 beforeRouteEnter ──▶ 渲染
\`\`\`

这也是"懒加载能减小首屏体积"的原因：主包只含路由表与公共依赖，业务页面按需下载；代价是**首跳多一次网络往返**，所以常配合预取。

### 5.2 预取策略：别让它变成"首屏更慢"

- **webpack 的 \`webpackPrefetch\`**：\`import(/* webpackPrefetch: true */ '...')\` 会在浏览器空闲时插入 \`<link rel="prefetch">\`，优先级最低，不抢首屏带宽。
- **Vite / Rollup**：不识别 webpack 的魔法注释，路由 chunk 默认不会被预取；需要自己实现空闲预取，或用 \`manualChunks\` 控制拆分粒度。
- **手动空闲预取**：在登录后或首屏渲染完成后，对高频页面执行一次 \`import()\`，模块会被浏览器缓存，后续跳转直接命中。

\`\`\`ts
// 登录成功后预取高频页面，失败静默忽略
export function prefetchRoutes() {
  const warmup = [
    () => import('@/views/DashboardView.vue'),
    () => import('@/views/order/OrderList.vue')
  ]
  const idle =
    window.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 2000))

  warmup.forEach((load) => {
    idle(() => {
      load().catch(() => {})
    })
  })
}
\`\`\`

预取不是越多越好：把所有页面 warmup 等于把懒加载变回"一次性下载"，还会挤占接口带宽；按菜单预取前 3–5 个入口页即可。

### 5.3 与 \`defineAsyncComponent\` 的区别

两者都能"异步加载组件"，但职责完全不同：

| 维度 | 路由懒加载 | \`defineAsyncComponent\` |
|------|------------|------------------------|
| 作用层级 | 路由记录 | 任意组件（弹窗、图表、富文本） |
| 加载时机 | 导航解析阶段（\`beforeRouteEnter\` 之前） | 组件首次渲染时 |
| 加载状态 | 路由级进度条 / \`router.isReady()\` | \`loadingComponent\`、\`errorComponent\`、\`delay\`、\`timeout\` |
| 失败处理 | 导航报错，可 \`onError\` 统一兜底 | \`onError\` 回调 + 重试 |
| 与守卫关系 | 参与导航解析，会阻塞导航 | 不参与路由守卫 |

\`\`\`vue
<script setup lang="ts">
import { defineAsyncComponent } from 'vue'

// 弹窗只在打开时才需要，路由懒加载管不到它
const RichEditor = defineAsyncComponent({
  loader: () => import('@/components/RichEditor.vue'),
  loadingComponent: LoadingSpinner,
  delay: 200,
  timeout: 10_000
})
<\/script>
\`\`\`

一句话：路由懒加载是"按页面拆包"，\`defineAsyncComponent\` 是"按组件控制加载与降级"；前者由路由器调度，后者不参与路由解析。

---

## 六、四个高频坑与正确写法

### 6.1 params 刷新后"消失"

先说结论：**params 只有写进 path 才会出现在 URL 里**。很多人这样跳转：

\`\`\`ts
// 路由定义为 { path: '/user/detail', component: UserDetail }
router.push({ path: '/user/detail', params: { id: '42' } })
\`\`\`

此时地址栏是 \`/user/detail\`，\`id\` 只存在于内存中的路由状态；刷新页面后路由从 URL 重新解析，\`id\` 自然就没了。三种修复方式：

\`\`\`ts
// ✅ 方案一：把参数声明进 path（推荐，语义最清晰）
{ path: '/user/:id', name: 'user-detail', component: UserDetail }

// ✅ 方案二：改用 query，参数一定在 URL 上
router.push({ path: '/user/detail', query: { id: '42' } })

// ✅ 方案三：用 props 解耦组件与 $route
{ path: '/user/:id', component: UserDetail, props: true }
\`\`\`

\`props: true\` 会把 \`route.params\` 作为 props 传给组件，组件不再依赖 \`useRoute()\`，可测试性更好；需要把 query 或静态值混进去时用函数形式：

\`\`\`ts
{ path: '/user/:id', component: UserDetail, props: (route) => ({ id: route.params.id, tab: route.query.tab ?? 'profile' }) }
\`\`\`

另外，params 的另一个坑是**类型**：\`route.params.id\` 的类型是 \`string | string[]\`，在 \`props: true\` 下要做一次显式转换（\`Number(props.id)\`），否则 \`id === 1\` 的比较永远不成立。

### 6.2 keep-alive 与 router-view 联动

\`\`\`vue
<template>
  <RouterView v-slot="{ Component, route }">
    <KeepAlive :include="cachedViews" :max="10">
      <component :is="Component" :key="route.name" />
    </KeepAlive>
  </RouterView>
</template>
\`\`\`

三个要点：第一，必须通过 \`v-slot\` 拿到真正的页面组件，直接写 \`<KeepAlive><RouterView /></KeepAlive>\` 缓存的是 RouterView 本身，所有页面共用一个槽。第二，\`:key\` 决定缓存粒度，\`route.name\` 是一个路由一份缓存，\`route.fullPath\` 会按参数各缓存一份，容易膨胀。第三，\`include\` 匹配**组件 name**，\`<script setup>\` 需用 \`defineOptions({ name: 'UserList' })\` 显式声明，否则白名单失效。

### 6.3 scrollBehavior：滚动位置要自己还

Vue Router 默认**不会**恢复滚动位置，必须配置 \`scrollBehavior\`：

\`\`\`ts
const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition // 浏览器前进/后退：还原
    if (to.hash) return { el: to.hash, behavior: 'smooth' } // 锚点
    return { top: 0 } // 新页面：回到顶部
  }
})
\`\`\`

注意它只在 history 模式且由路由器触发的导航中生效；\`keep-alive\` 缓存的页面切回来时 DOM 还在，\`savedPosition\` 通常为 \`null\`，需要自己在 \`onActivated\` 里恢复滚动容器位置。如果页面滚动发生在某个 \`overflow: auto\` 的容器里而不是 \`window\`，也要手动处理。

### 6.4 嵌套路由的命名视图

命名视图用于"同一层级渲染多个出口"，比如"侧边栏 + 主内容 + 底部日志"：

\`\`\`vue
<!-- App.vue -->
<RouterView name="sidebar" />
<RouterView />
<RouterView name="footer" />
\`\`\`

\`\`\`ts
{
  path: '/dashboard',
  components: {
    default: DashboardMain,
    sidebar: DashboardSidebar,
    footer: DashboardFooter
  }
}
\`\`\`

坑在于：**嵌套路由的命名视图必须写在对应层级的 \`components\` 里**，子路由只负责填充父级 \`default\` 出口下的 \`<RouterView>\`；如果父级只写了 \`default\`，子级的命名视图会找不到出口而静默不渲染。

---

## 面试可讲点

### 1. hash 和 history 的区别？history 模式为什么刷新会 404？

- **问题**：两者都能实现"无刷新切换页面"，但一个零配置可用，一个上线就白屏，差异容易被背成"有没有 \`#\`"。
- **方案**：hash 依赖"fragment 不参与 HTTP 请求"，监听 \`hashchange\`，任何服务器都能跑；history 用 \`pushState\` 改地址不发请求、用 \`popstate\` 响应前进后退，URL 是真实路径，因此刷新时浏览器会请求 \`/user/42\`，服务器上不存在该文件就返回 404。根因是**URL 直接命中了服务器不存在的路径**，解法是服务端 \`try_files $uri $uri/ /index.html\` 之类的 rewrite 回退，而不是前端加个 catch-all 路由就能解决。
- **取舍**：hash 胜在部署零成本、兼容性最好，输在 URL 美观度、锚点冲突和 SEO；history 胜在 URL 语义与埋点友好，代价是必须掌握服务器配置，且子路径部署时 base 与 rewrite 要同时正确。

### 2. 导航守卫的执行顺序是什么？鉴权应该放在哪一层？

- **问题**：只知道"有 beforeEach"，被追问组件内守卫和异步组件的相对位置就答不上来，落到代码里就容易把鉴权写进 \`afterEach\` 或 \`beforeRouteEnter\`。
- **方案**：顺序是 \`beforeRouteLeave\`（失活组件）→ \`beforeEach\`（全局）→ \`beforeRouteUpdate\`（复用组件）→ \`beforeEnter\`（路由配置）→ 解析异步组件 → \`beforeRouteEnter\` → \`beforeResolve\` → 确认导航 → \`afterEach\` → DOM 更新。全局鉴权放 \`beforeEach\`，因为它最早能拿到 \`to\` 且对所有路由生效；未保存提示放 \`beforeRouteLeave\`；\`beforeRouteEnter\` 时实例还不存在，只能用 \`next(vm => {})\`。
- **取舍**：\`beforeEach\` 统一拦截维护成本最低，但每次导航都要查一次状态，需要缓存用户信息；\`beforeEnter\` 粒度细但要逐条路由重复配置；\`afterEach\` 无法阻止导航，只能做事后处理。写在越靠前的位置，越能避免无谓的组件解析与请求。

### 3. 登录权限控制怎么做？为什么动态路由要 addRoute 后再 replace 一次？

- **问题**：只做"没 token 就跳登录"只能挡住页面入口，不同角色仍能通过手输 URL 访问不该看的页面；或者换账号后上一位用户的路由还残留。
- **方案**：token 存在 store 与 localStorage，\`beforeEach\` 中未登录跳 \`/login?redirect=fullPath\`；已登录但用户信息为空时先 \`fetchUser\`；角色校验读 \`to.meta.roles\`，不通过跳 403。更彻底的是后端下发菜单树，前端用 \`import.meta.glob\` 把字符串映射成组件，\`addRoute\` 注册，并在注册完成后 \`router.replace(currentRoute.fullPath)\` 重新匹配——否则直连深链接会先命中 404。退出时用 \`removeRoute\` 清理所有动态路由，再清 store，最后跳登录。
- **取舍**：前端固定路由 + \`meta.roles\` 实现快、可读性好，但页面代码仍在包内，属于"看得见进不去"；后端动态路由真正做到了代码级隔离，代价是路由表与组件路径需要约定、类型提示变弱、404 兜底顺序要额外维护。

### 4. 路由懒加载的原理？和 defineAsyncComponent 有什么不同？

- **问题**：会说"用 \`() => import()\` 就行"，但讲不清为什么能拆包、首跳为什么变慢，也分不清它和异步组件的边界。
- **方案**：\`import()\` 是运行时返回 Promise 的语法，构建工具静态分析后把目标模块拆成独立 chunk，路由导航时调用该函数、等待 Promise 完成后再进入 \`beforeRouteEnter\`。首屏只加载主包，业务页面按需下载。需要降低首跳延迟时，在空闲时预取高频页面；Vite 不认 webpack 的 \`webpackPrefetch\` 注释，预取要自己做。
- **取舍**：拆得越细，首屏越小，但 chunk 数量上升、HTTP 请求增多、公共依赖可能重复；\`manualChunks\` 把 vue、组件库等稳定依赖合并成 vendor 是常见折中。\`defineAsyncComponent\` 面向组件级加载与 loading/error 降级，不参与路由解析，两者解决的不是同一个问题。

### 5. params 为什么刷新就丢？keep-alive 和 router-view 怎么配合？

- **问题**：\`router.push({ path, params })\` 跳转正常，刷新后详情页变空白；加了 \`<KeepAlive><RouterView /></KeepAlive>\` 后所有页面共用一份缓存。
- **方案**：params 只有声明在 path 里（\`/user/:id\`）才会写进 URL，否则只存在内存，刷新即丢失；修复方式是改 path、改 query 或用 \`props: true\` 解耦。keep-alive 必须通过 \`RouterView\` 的 \`v-slot\` 拿到 \`Component\`，再用 \`:key="route.name"\` 控制缓存粒度、\`:include\` 白名单配合 \`defineOptions({ name })\`。
- **取舍**：path 参数语义清晰、可分享，但会改变路由层级；query 更灵活但类型都是字符串；keep-alive 保留状态与滚动位置，代价是内存常驻与"数据不刷新"，适合列表/表单页，不适合强实时页面。

`;export{e as default};
