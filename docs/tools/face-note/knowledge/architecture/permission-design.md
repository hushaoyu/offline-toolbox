# 前端权限设计：路由、按钮、动态菜单与 Token 续期

前端权限的本质是「根据用户身份控制可见性和可操作性」，但它不是安全边界。面试时要明确：前端权限提升体验，后端权限保证安全。

## 一、权限模型

| 模型 | 说明 | 适用 |
| --- | --- | --- |
| RBAC | 用户 → 角色 → 权限 | 大多数中后台 |
| ABAC | 基于属性（部门、资源归属、时间） | 精细、动态场景 |
| ACL | 直接给资源配置访问列表 | 文件、文档协作 |

常见数据结构：

```js
{
  user: { id: 'u1', name: '张三', roles: ['admin'] },
  roles: {
    admin: ['user:read', 'user:write', 'order:*'],
    viewer: ['user:read']
  },
  menus: [
    { path: '/dashboard', permission: 'dashboard:view' },
    { path: '/users', permission: 'user:read' }
  ]
}
```

权限点建议用「资源:操作」命名，支持通配符 `order:*`。

## 二、路由权限

### 2.1 静态路由 + 过滤

路由表写全，登录后按权限过滤：

```js
const routes = [
  { path: '/dashboard', component: Dashboard, meta: { permission: 'dashboard:view' } },
  { path: '/users', component: Users, meta: { permission: 'user:read' } }
];

const allowed = routes.filter((route) => hasPermission(route.meta.permission));
```

优点：实现简单，路由表可读。缺点：无权限路由仍然存在于代码里，首屏包可能更大。

### 2.2 动态路由

登录后请求菜单/权限，调用 `router.addRoute` 动态注册：

```js
const modules = import.meta.glob('../views/**/*.vue');

async function registerRoutes(menus) {
  menus.forEach((menu) => {
    router.addRoute('layout', {
      path: menu.path,
      name: menu.name,
      component: modules[`../views/${menu.component}.vue`],
      meta: { permission: menu.permission }
    });
  });
}
```

注意：

- 刷新后动态路由丢失，要在路由守卫里重新注册。
- 404 通配路由要最后注册，否则会抢先匹配。
- 退出登录要移除动态路由，避免切换账号后残留。
- 路由懒加载失败要有兜底。

### 2.3 路由守卫

```js
router.beforeEach(async (to) => {
  if (!token) return { path: '/login', query: { redirect: to.fullPath } };
  if (!userLoaded) await loadUserAndRoutes();
  if (to.meta.permission && !hasPermission(to.meta.permission)) return '/403';
  return true;
});
```

<svg viewBox="0 0 720 470" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="路由守卫权限判断流程图" style="width:100%;max-width:720px;height:auto;font-family:'PingFang SC','Microsoft YaHei',sans-serif;">
  <defs>
    <marker id="pdGray" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 0 L 10 5 L 0 10 z" fill="#666"/></marker>
  </defs>
  <rect x="170" y="20" width="220" height="36" rx="18" fill="#e8eef7" stroke="#5a7fb5"/>
  <text x="280" y="43" text-anchor="middle" font-size="13" font-weight="bold" fill="#34495e">路由跳转触发 beforeEach</text>
  <line x1="280" y1="56" x2="280" y2="92" stroke="#666" stroke-width="1.5" marker-end="url(#pdGray)"/>
  <rect x="190" y="96" width="180" height="48" rx="10" fill="#f0f3f8" stroke="#7a8ba6"/>
  <text x="280" y="125" text-anchor="middle" font-size="13" fill="#3a4a63">已登录？（有 token）</text>
  <text x="412" y="112" font-size="12" fill="#555">否</text>
  <line x1="370" y1="120" x2="491" y2="120" stroke="#666" stroke-width="1.5" marker-end="url(#pdGray)"/>
  <rect x="495" y="102" width="130" height="36" rx="16" fill="#fdecec" stroke="#d9534f" stroke-width="2"/>
  <text x="560" y="125" text-anchor="middle" font-size="12" fill="#c9302c">重定向 /login</text>
  <text x="288" y="172" font-size="12" fill="#555">是</text>
  <line x1="280" y1="144" x2="280" y2="188" stroke="#666" stroke-width="1.5" marker-end="url(#pdGray)"/>
  <rect x="190" y="192" width="180" height="48" rx="10" fill="#f0f3f8" stroke="#7a8ba6"/>
  <text x="280" y="221" text-anchor="middle" font-size="13" fill="#3a4a63">用户信息已加载？</text>
  <text x="408" y="208" font-size="12" fill="#555">否</text>
  <line x1="370" y1="216" x2="461" y2="216" stroke="#666" stroke-width="1.5" marker-end="url(#pdGray)"/>
  <rect x="465" y="190" width="190" height="52" rx="8" fill="#fff4e5" stroke="#f0ad4e" stroke-width="2"/>
  <text x="560" y="211" text-anchor="middle" font-size="13" font-weight="bold" fill="#c77c11">await 获取用户信息</text>
  <text x="560" y="231" text-anchor="middle" font-size="11" fill="#8a6d3b">loadUserAndRoutes()</text>
  <path d="M560 242 V266 H283" fill="none" stroke="#666" stroke-width="1.5"/>
  <text x="289" y="258" font-size="12" fill="#555">是</text>
  <line x1="280" y1="240" x2="280" y2="284" stroke="#666" stroke-width="1.5" marker-end="url(#pdGray)"/>
  <rect x="190" y="288" width="180" height="48" rx="10" fill="#f0f3f8" stroke="#7a8ba6"/>
  <text x="280" y="317" text-anchor="middle" font-size="13" fill="#3a4a63">有该路由权限？</text>
  <text x="288" y="362" font-size="12" fill="#555">是</text>
  <line x1="280" y1="336" x2="280" y2="376" stroke="#666" stroke-width="1.5" marker-end="url(#pdGray)"/>
  <rect x="215" y="380" width="130" height="36" rx="16" fill="#e9f7ec" stroke="#4caf50" stroke-width="2"/>
  <text x="280" y="403" text-anchor="middle" font-size="12" fill="#2e7d32">next() 放行</text>
  <text x="412" y="304" font-size="12" fill="#555">否</text>
  <line x1="370" y1="312" x2="491" y2="312" stroke="#666" stroke-width="1.5" marker-end="url(#pdGray)"/>
  <rect x="495" y="294" width="130" height="36" rx="16" fill="#fdecec" stroke="#d9534f" stroke-width="2"/>
  <text x="560" y="317" text-anchor="middle" font-size="12" fill="#c9302c">重定向 403</text>
  <text x="360" y="452" text-anchor="middle" font-size="12" fill="#555">判断顺序：先验登录（token），再确保用户信息已加载，最后校验目标路由权限——任一环节不通过立即重定向</text>
</svg>

**看图要点**：三个判断对应守卫代码里的三次短路——没 token 直接重定向 `/login` 并带上 `redirect` 参数；用户信息未加载时先 `await loadUserAndRoutes()` 补齐数据与动态路由，再汇入下一步判断（刷新后路由重建也走这条边）；前两关都通过才校验目标路由的 `meta.permission`，有权限则放行（Vue Router 4 中即 `return true`，旧版写法是 `next()`），无权限重定向 403。任一环节不通过都会立即 return，后续判断不再执行。

不要在守卫里做过多同步阻塞操作；权限数据缓存到内存或 store。

## 三、按钮权限

### 3.1 指令（Vue）

```js
app.directive('permission', {
  mounted(el, binding) {
    if (!hasPermission(binding.value)) el.parentNode?.removeChild(el);
  }
});
```

```html
<button v-permission="'user:write'">新增用户</button>
```

### 3.2 组件/HOC（React）

```tsx
function Can({ permission, children, fallback = null }) {
  return hasPermission(permission) ? children : fallback;
}

<Can permission="user:write">
  <button>新增用户</button>
</Can>
```

### 3.3 只隐藏不够

隐藏按钮只是体验层。接口必须再次校验权限，否则用户可以直接调接口。对于高风险操作，前端还应做二次确认和审计。

## 四、动态菜单

菜单通常由后端返回，前端只负责渲染：

```js
function buildMenu(list) {
  return list
    .filter((item) => !item.permission || hasPermission(item.permission))
    .map((item) => ({
      ...item,
      children: item.children ? buildMenu(item.children) : undefined
    }));
}
```

要点：

- 菜单、路由、按钮使用同一套权限点，避免三处不一致。
- 菜单顺序由后端或配置决定，前端不要硬编码。
- 无权限时隐藏菜单，但直接访问 URL 仍要被路由守卫拦截。
- 面包屑、标签页、快捷入口也要同步过滤。

## 五、Token 与无感续期

### 5.1 Token 存放

- `localStorage`：简单，但 XSS 可读。
- `HttpOnly Cookie`：JS 不可读，需配合 CSRF 防护。
- 内存 + 刷新恢复：安全性较好，刷新会丢，需要 refresh token。

没有绝对安全的前端存储，关键是缩短有效期、配合 CSP、防 XSS。

### 5.2 双 Token

- `accessToken`：短期（如 15 分钟），放在请求头。
- `refreshToken`：长期（如 7 天），HttpOnly Cookie 或安全存储。

### 5.3 无感刷新与并发控制

多个请求同时 401 时，只发起一次刷新，其余请求排队：

```js
let refreshing = null;
let queue = [];

async function refreshToken() {
  if (!refreshing) {
    refreshing = fetch('/api/refresh', { method: 'POST' })
      .then((res) => res.json())
      .then((data) => {
        setToken(data.accessToken);
        queue.forEach((resolve) => resolve(data.accessToken));
        queue = [];
        return data.accessToken;
      })
      .catch((err) => {
        queue.forEach((_, reject) => reject(err));
        queue = [];
        logout();
        throw err;
      })
      .finally(() => { refreshing = null; });
  }
  return refreshing;
}

async function request(config) {
  try {
    return await http(config);
  } catch (err) {
    if (err.status !== 401) throw err;
    const token = await new Promise((resolve, reject) => {
      queue.push(resolve);
      refreshToken().catch(reject);
    });
    return http({ ...config, headers: { ...config.headers, Authorization: `Bearer ${token}` } });
  }
}
```

注意：刷新接口本身不能走同一套 401 拦截，否则会死循环；刷新失败要统一登出并提示。

### 5.4 权限变化

- 角色变更后要刷新权限和路由。
- 后端返回 403 时给出明确提示，不要静默失败。
- 多标签页登录态同步可以用 `storage` 事件或 BroadcastChannel。

## 六、安全边界

1. 前端权限只控制「看不看得到、点不点得动」，不能防住直接调接口。
2. 后端每个接口都要鉴权，按资源和操作校验。
3. 敏感操作加二次验证、风控和审计日志。
4. 防止越权：水平越权（访问他人资源）和垂直越权（低权限执行高权限操作）都要校验资源归属。
5. 前端不要信任 URL 参数、localStorage 中的角色信息。

## 七、面试答题模板

1. 先讲模型：RBAC，用户-角色-权限，权限点用「资源:操作」。
2. 路由：静态过滤或动态 `addRoute`，守卫里校验，注意刷新和退出清理。
3. 按钮：指令/组件封装，隐藏不等于安全。
4. 菜单：后端下发，统一权限点，直接访问 URL 仍要拦截。
5. Token：短期 access + 长期 refresh，并发 401 只刷新一次，失败统一登出。
6. 边界：前端体验、后端安全，防水平/垂直越权。
