const n=`---
title: "Next.js App Router 完全指南：路由篇"
category: "React"
tags: ["Next.js", "App Router", "路由", "React Server Components", "布局", "并行路由"]
difficulty: "中等"
series: "Next.js 从入门到深入"
seriesPart: 1
---

# Next.js App Router 完全指南：路由篇

> 基于 Next.js v16.x（App Router）

## 一、Next.js 路由体系概览

### 1.1 Page Router vs App Router

Next.js 提供了两套路由系统：

| 特性 | Page Router (\`pages/\`) | App Router (\`app/\`) |
|------|----------------------|--------------------|
| **引入版本** | 初始（v1） | v13.4+（稳定） |
| **基础** | React 组件 | **React Server Components** |
| **布局** | 手动实现（_app.tsx） | 原生嵌套布局 |
| **数据加载** | \`getServerSideProps\` / \`getStaticProps\` | 直接在组件中 \`async/await\` |
| **加载状态** | 需手动实现 | \`loading.tsx\` 自动支持 |
| **错误处理** | 需手动实现 | \`error.tsx\` 自动支持 |
| **流式渲染** | ❌ 不支持 | ✅ 原生支持（Streaming） |
| **路由类型** | 基于文件系统 | 基于文件系统（增强） |

> **面试关键词**：「App Router 基于 React Server Components」是理解 Next.js 现代化的关键起点

### 1.2 文件即路由

App Router 采用**文件系统路由**：文件夹路径 = URL 路径，文件决定 UI 内容。

\`\`\`
app/
├── page.tsx              →  /
├── layout.tsx            →  共享布局
├── loading.tsx           →  加载界面
├── error.tsx             →  错误界面
├── not-found.tsx         →  404 页面
├── about/
│   └── page.tsx          →  /about
├── blog/
│   ├── page.tsx          →  /blog
│   └── [slug]/
│       └── page.tsx      →  /blog/:slug
└── dashboard/
    └── (overview)/
        └── page.tsx      →  /dashboard（路由组，不影响 URL）
\`\`\`

---

## 二、特殊文件体系

### 2.1 文件名即约定

App Router 的每个文件夹路径下都可以放置以下**特殊文件**，每个文件承担一个渲染阶段：

\`\`\`
当前路由层级
     │
     ▼
┌─────────────┐
│  layout.tsx  │  ← 布局（持久化，不重新挂载）
├─────────────┤
│ template.tsx │  ← 模板（每次导航重新挂载）
├─────────────┤
│ error.tsx   │  ← 错误边界（捕获子组件异常）
├─────────────┤
│ loading.tsx │  ← 加载界面（Suspense fallback）
├─────────────┤
│ page.tsx    │  ← 页面主要内容
├─────────────┤
│ not-found.tsx│ ← 404 页面
└─────────────┘
\`\`\`

**执行/渲染层级顺序：**

\`\`\`
Layout (parent)
  └── Template (parent)
       └── Error Boundary (parent)
            └── Loading (parent → Suspense)
                 └── Error Boundary (current)
                      └── Loading (current → Suspense)
                           └── Page (current)
\`\`\`

### 2.2 layout.tsx —— 布局（持久化共享）

\`\`\`tsx
// app/layout.tsx — 根布局（必需）
// 只有根布局需要包含 <html> 和 <body>

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-CN">
      <body>
        <header>全局导航</header>
        <main>{children}</main>
        <footer>页脚</footer>
      </body>
    </html>
  );
}
\`\`\`

**布局的核心特性：**

\`\`\`typescript
// 1. 嵌套布局 —— 子目录的 layout 会自动嵌入父 layout 的 children 位置
// app/layout.tsx（根布局） → app/dashboard/layout.tsx → page.tsx

// 2. 持久化 —— 布局在页面间导航时不会重新挂载
// 导航 /dashboard → /dashboard/settings 时，dashboard/layout.tsx 保持不变
// 因此布局中的状态（如 React state）会保持

// 3. 布局可以获取数据（Server Component）
// 因为是服务端组件，可以直接 async/await
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getUser(); // 服务端直接请求
  return (
    <div>
      <aside>{user.name} 的控制台</aside>
      {children}
    </div>
  );
}
\`\`\`

### 2.3 template.tsx —— 模板（每次重新挂载）

\`\`\`tsx
// app/(marketing)/template.tsx
// template 和 layout 的区别：
// - layout：导航时保持状态，不重新挂载
// - template：每次导航都重新创建实例

export default function MarketingTemplate({
  children,
}: {
  children: React.ReactNode;
}) {
  const [count, setCount] = useState(0); // 每次导航都会重置为 0
  return (
    <div>
      <p>访问次数（仅本次）：{count}</p>
      <button onClick={() => setCount(c + 1)}>+1</button>
      {children}
    </div>
  );
}
\`\`\`

**layout vs template 选择决策：**

| 场景 | 选 layout | 选 template |
|------|-----------|-------------|
| 导航栏/侧边栏 | ✅ 持久化状态 | ❌ 每次重建 |
| 页面过渡动画 | ❌ 无卸载事件 | ✅ 每次挂载可触发入场动画 |
| 分析追踪 | ❌ 不触发重新挂载 | ✅ useEffect 每次运行 |
| 依赖页面数据的头部导航 | ❌ 可能过期 | ✅ 每次获取最新 |

### 2.4 loading.tsx —— 加载界面

\`\`\`tsx
// app/dashboard/loading.tsx
// 自动包裹当前层级及子层级的 page.tsx 在 React Suspense 中

export default function Loading() {
  return (
    <div className="flex items-center justify-center min-h-screen">
      <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-500" />
    </div>
  );
}
\`\`\`

\`\`\`tsx
// 更精细的控制：直接在 page 中使用 Suspense

// app/dashboard/page.tsx
import { Suspense } from 'react';
import { UserProfile, RecentOrders, LoadingSkeleton } from './components';

export default function DashboardPage() {
  return (
    <div>
      <h1>控制台</h1>
      
      {/* loading.tsx 是页面级的 Suspense */}
      {/* 你也可以在页面内部分拆出多个 Suspense */}
      
      <Suspense fallback={<LoadingSkeleton />}>
        <UserProfile />         {/* 独立流式加载 */}
      </Suspense>
      
      <Suspense fallback={<LoadingSkeleton />}>
        <RecentOrders />        {/* 独立流式加载 */}
      </Suspense>
    </div>
  );
}
\`\`\`

**loading.tsx 的工作原理：**

\`\`\`
┌──────────────────────────────────────┐
│ layout.tsx                           │
│  ┌────────────────────────────────┐  │
│  │ loading.tsx（Suspense fallback）│  │
│  │  ┌──────────────────────────┐  │  │
│  │  │ Suspense                 │  │  │
│  │  │   ┌──────────────────┐   │  │  │
│  │  │   │ page.tsx (async) │   │  │  │
│  │  │   │   await fetch()  │   │  │  │
│  │  │   └──────────────────┘   │  │  │
│  │  └──────────────────────────┘  │  │
│  └────────────────────────────────┘  │
└──────────────────────────────────────┘

当 page.tsx 在等待异步数据时，loading.tsx 作为 Suspense 的 fallback 显示
数据就绪后，page.tsx 替换 loading.tsx
\`\`\`

### 2.5 error.tsx —— 错误处理

\`\`\`tsx
'use client'; // error.tsx 必须是客户端组件！

// app/dashboard/error.tsx
export default function Error({
  error,        // 错误对象
  reset,        // 重置函数（尝试重新渲染）
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="error-container">
      <h2>出错了！</h2>
      <p className="text-red-500">{error.message}</p>
      <button
        onClick={() => reset()} // 尝试重新渲染
        className="btn-primary"
      >
        重试
      </button>
    </div>
  );
}
\`\`\`

**error.tsx 的工作原理：**

\`\`\`tsx
// 底层实现 ≈ React Error Boundary 的封装
// error.tsx 会自动被包裹在 ErrorBoundary 中

// 关键特性：
// 1. error.tsx 只捕获其层级及子层级的错误
// 2. 同级 layout.tsx 的错误不会被 error.tsx 捕获（layout 在上层）
// 3. error.tsx 必须是客户端组件（'use client'）
// 4. reset() 会尝试重新渲染子组件树

// 嵌套错误边界的好处：
// app/dashboard/error.tsx         → 捕获 dashboard 下的错误
// app/dashboard/settings/error.tsx → 捕获 settings 下的错误
// 粒度控制：settings 的错误不影响 dashboard 的正常显示
\`\`\`

**正确理解嵌套层级：**

\`\`\`
app/layout.tsx                    ← 不受 app/error.tsx 保护
  app/error.tsx                   ← 保护 app/page.tsx 及子路由
    app/page.tsx
  app/dashboard/layout.tsx        ← 不受 app/dashboard/error.tsx 保护
    app/dashboard/error.tsx       ← 保护 app/dashboard/page.tsx
      app/dashboard/page.tsx
\`\`\`

### 2.6 not-found.tsx —— 404 页面

\`\`\`tsx
// app/not-found.tsx — 全局 404（路由不匹配时）
// app/blog/not-found.tsx — 局部 404（blog 区域内触发 notFound() 时）

import Link from 'next/link';

export default function NotFound() {
  return (
    <div>
      <h2>页面不存在</h2>
      <p>您访问的页面可能已被移除或不存在。</p>
      <Link href="/">返回首页</Link>
    </div>
  );
}
\`\`\`

**notFound 的两种触发方式：**

\`\`\`typescript
// 方式 1：路由不匹配 → 自动触发
// 访问 /non-existent-path → app/not-found.tsx

// 方式 2：手动调用 notFound() 函数
import { notFound } from 'next/navigation';

// app/blog/[slug]/page.tsx
export default async function BlogPost({ params }: { params: { slug: string } }) {
  const post = await getPost(params.slug);

  if (!post) {
    notFound(); // → 触发最近的 not-found.tsx
  }

  return <article>{post.content}</article>;
}

// 查找规则：
// - 如果在 app/blog/[slug]/ 下调用 → 找 app/blog/[slug]/not-found.tsx
// - 如果没有 → 找 app/blog/not-found.tsx
// - 如果没有 → 找 app/not-found.tsx
// - 如果还没有 → 浏览器默认 404
\`\`\`

---

## 三、服务端组件与客户端组件

### 3.1 核心区别

| 维度 | 服务端组件（默认） | 客户端组件（'use client'） |
|------|------------------|------------------------|
| **渲染位置** | 服务器 | 浏览器 |
| **JavaScript 体积** | 0（不发送到客户端） | 包含所有 JS 依赖 |
| **数据获取** | 直接 \`async/await\` | useEffect / SWR / React Query |
| **状态管理** | ❌ 无 useState | ✅ useState / useReducer |
| **副作用** | ❌ 无 useEffect | ✅ useEffect / onClick 等 |
| **访问后端** | 直接读数据库、文件系统 | 通过 API 请求 |
| **可交互性** | ❌ 纯静态/动态内容 | ✅ 完整的浏览器交互 |

### 3.2 'use client' 的使用原则

\`\`\`tsx
// 服务端组件（默认）— app/page.tsx
// ✅ 可以直接 async/await
// ✅ 不增加客户端 JS 体积
export default async function HomePage() {
  const posts = await getPosts(); // 服务端直接获取

  return (
    <div>
      <h1>博客</h1>
      {posts.map(post => (
        <PostCard key={post.id} post={post} />
      ))}
    </div>
  );
}
\`\`\`

\`\`\`tsx
'use client';
// 客户端组件 — 只在需要浏览器交互时使用

import { useState } from 'react';

export function LikeButton({ postId }: { postId: string }) {
  const [liked, setLiked] = useState(false);

  return (
    <button onClick={() => setLiked(!liked)}>
      {liked ? '❤️ 已赞' : '🤍 点赞'}
    </button>
  );
}
\`\`\`

**'use client' 的边界——组件树的"切割点"：**

\`\`\`
ServerComponent (默认, 无需标注)
├── ServerChild (默认, 继续在服务端)
├── ClientComponent ('use client') ← 从这里开始，整棵子树都是客户端组件
│   ├── ClientChild (自动客户端，无需 'use client')
│   └── ClientChild
└── ServerChild2 (默认，仍在服务端)
\`\`\`

> **最佳实践**：尽可能让组件在服务端渲染，只在需要交互的地方用 \`'use client'\` 切一刀。把逻辑放在 Server Component，把交互交 Client Component。

### 3.3 服务端组件不能用的 API

\`\`\`tsx
// ❌ 服务端组件禁止使用：
import { useState, useEffect } from 'react';          // ❌ 状态/副作用
import { useContext, createContext } from 'react';     // ❌ 上下文（部分情况）
import { useRouter, usePathname, useSearchParams } from 'next/navigation'; // ❌ 客户端 hooks
import { useSession } from 'next-auth/react';          // ❌ 客户端 hooks

// ✅ 但是可以：
import { notFound, redirect } from 'next/navigation'; // ✅ 服务端函数
import { cookies, headers } from 'next/headers';       // ✅ 服务端 API
import { readFile } from 'fs/promises';                // ✅ Node.js API
import { db } from '@/lib/db';                          // ✅ 直接查数据库
\`\`\`

---

## 四、路由导航

### 4.1 四种导航方式

\`\`\`tsx
// 方式 1：<Link> 组件（推荐 —— 预获取 + 客户端导航）
import Link from 'next/link';

export default function Nav() {
  return (
    <nav>
      <Link href="/about" className="nav-link">关于</Link>
      <Link href={\`/blog/\${post.slug}\`} className="nav-link">
        {post.title}
      </Link>
      {/* scroll={false} 禁用导航后的自动滚动到顶部 */}
      <Link href="/dashboard" scroll={false}>控制台</Link>
    </nav>
  );
}
\`\`\`

\`\`\`tsx
'use client';
// 方式 2：useRouter Hook（客户端组件——程序式导航）
import { useRouter } from 'next/navigation';

export function SubmitButton() {
  const router = useRouter();

  return (
    <button
      onClick={async () => {
        const result = await submitForm();
        if (result.success) {
          router.push('/dashboard');       // 导航到新页面
          // router.replace('/dashboard'); // 替换当前历史
          // router.back();                // 回退
          // router.forward();             // 前进
          // router.refresh();             // 刷新当前路由（用服务端最新数据）
        }
      }}
    >
      提交
    </button>
  );
}
\`\`\`

\`\`\`tsx
// 方式 3：redirect 函数（服务端组件）
import { redirect } from 'next/navigation';

export default async function AdminPage() {
  const user = await getCurrentUser();
  
  if (!user.isAdmin) {
    redirect('/login'); // 服务端重定向（返回 307 响应）
  }

  return <div>管理面板</div>;
}
\`\`\`

### 4.2 <Link> 的预获取（Prefetching）机制

\`\`\`typescript
// <Link> 的核心优势：自动预获取
// - 当 <Link> 出现在视口（viewport）中时，Next.js 会自动预取链接页面的数据
// - 预获取只在生产环境生效（开发环境不会）
// - 可以显著降低页面切换的等待感

// prefetch 行为：
// 1. 静态路由：预取完整页面内容（包括数据）
// 2. 动态路由：只预取第一层 loading 边界内容

<Link href="/about" prefetch={true}>  {/* 默认 true */}
<Link href="/about" prefetch={false}> {/* 禁用预获取 */}
\`\`\`

### 4.3 usePathname —— 当前路由判定

\`\`\`tsx
'use client';
import { usePathname } from 'next/navigation';
import Link from 'next/link';

// 场景：导航高亮当前链接
export function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const isActive = pathname === href || pathname.startsWith(href + '/');

  return (
    <Link
      href={href}
      className={isActive ? 'nav-link active' : 'nav-link'}
    >
      {children}
    </Link>
  );
}
\`\`\`

### 4.4 导航时浏览器滚动行为

\`\`\`typescript
// App Router 默认的滚动行为：
// 1. 导航到新路由 → 滚动到顶部
// 2. 前进/后退 → 保持之前位置

// 禁用自动滚动到顶部：
<Link href="/dashboard" scroll={false}>
  控制台
</Link>

// 程序式导航禁用滚动：
router.push('/dashboard', { scroll: false });
\`\`\`

> **面试加分**：Link 的预获取是 Next.js 性能优化的关键策略。生产环境中，视口内的 Link 会自动触发数据预加载，让页面切换几乎瞬间完成。

---

## 五、动态路由

### 5.1 动态路由参数

\`\`\`typescript
// 文件结构：
// app/blog/[slug]/page.tsx  → 访问 /blog/hello-world
// app/blog/[category]/[slug]/page.tsx  → 访问 /blog/tech/react-intro

// 参数通过 params 属性传递给页面
export default async function BlogPost({
  params,
  searchParams, // 可选：URL 查询参数
}: {
  params: { slug: string };
  searchParams?: { [key: string]: string | string[] | undefined };
}) {
  const post = await getPost(params.slug);

  return (
    <article>
      <h1>{post.title}</h1>
      {searchParams?.preview === 'true' && (
        <p className="preview-banner">预览模式</p>
      )}
      <div>{post.content}</div>
    </article>
  );
}
\`\`\`

### 5.2 动态路由参数类型

| 类型 | 文件模式 | 匹配 URL | 示例 |
|------|---------|---------|------|
| 基本动态 | \`[slug]\` | 单段 | \`/blog/hello\` |
| 捕获所有 | \`[...slug]\` | 多段 | \`/blog/2024/01/hello\` → \`{ slug: ['2024','01','hello'] }\` |
| 可选捕获 | \`[[...slug]]\` | 多段或空 | \`/blog\` 或 \`/blog/a/b\` → \`{ slug: undefined \\| ['a','b'] }\` |

\`\`\`tsx
// app/blog/[...slug]/page.tsx — 捕获所有
export default function CatchAllPage({ params }: {
  params: { slug: string[] };
}) {
  // 访问 /blog/2024/01/post-1
  // params.slug = ['2024', '01', 'post-1']
  return <div>Path: {params.slug.join(' / ')}</div>;
}

// app/blog/[[...slug]]/page.tsx — 可选捕获（包含根路径）
export default function OptionalCatchAll({ params }: {
  params: { slug?: string[] };
}) {
  // 访问 /blog → params.slug = undefined
  // 访问 /blog/2024 → params.slug = ['2024']
  return <div>{params.slug ? params.slug.join('/') : '博客首页'}</div>;
}
\`\`\`

### 5.3 generateStaticParams —— 静态生成

\`\`\`typescript
// 配合静态生成（SSG），提前生成所有动态路由
export async function generateStaticParams() {
  const posts = await getAllPosts();

  return posts.map((post) => ({
    slug: post.slug,
  }));
}

// 在构建时生成：/blog/hello-world, /blog/react-guide, ...
// 未在此列表中的路由 → 按需生成（ISR 或 SSR）/ 返回 404
\`\`\`

### 5.4 generateMetadata —— 动态路由的 SEO

\`\`\`typescript
import type { Metadata } from 'next';

export async function generateMetadata({
  params,
}: {
  params: { slug: string };
}): Promise<Metadata> {
  const post = await getPost(params.slug);

  return {
    title: post.title,
    description: post.excerpt,
    openGraph: {
      title: post.title,
      images: [post.coverImage],
    },
  };
}
\`\`\`

---

## 六、路由组

### 6.1 路由组的作用

路由组使用 **\`(folderName)\`** 语法，将文件夹标记为**逻辑分组**，**不影响 URL 路径**。

\`\`\`
app/
├── (marketing)/              ← 路由组：不会出现在 URL 中
│   ├── layout.tsx            ← 专属布局（如营销风格页脚）
│   ├── page.tsx              →  /
│   └── pricing/
│       └── page.tsx          →  /pricing
│
├── (dashboard)/              ← 路由组：不同布局
│   ├── layout.tsx            ← 专属布局（含侧边栏）
│   ├── settings/
│   │   └── page.tsx          →  /dashboard/settings
│   └── profile/
│       └── page.tsx          →  /dashboard/profile
│
└── layout.tsx                ← 根布局（全局，删除后每组需自建）
\`\`\`

**路由组的核心用途：**

\`\`\`typescript
// 1. 按逻辑分组代码（不影响 URL）
// app/(docs)/getting-started/page.tsx → /getting-started
// app/(api-docs)/reference/page.tsx   → /reference

// 2. 同一层级不同布局
// app/(marketing)/layout.tsx  → 无侧边栏的营销布局
// app/(dashboard)/layout.tsx  → 带侧边栏的仪表盘布局

// 3. 创建多个根布局（需删除 app/layout.tsx）
// app/(site)/layout.tsx     → 包含 <html>/<body>
// app/(admin)/layout.tsx    → 包含 <html>/<body>
\`\`\`

### 6.2 路由组注意事项

\`\`\`typescript
// ⚠️ 路由组不会影响 URL，但会影响路由解析的层级关系
// ⚠️ 多个根布局共存时，每个布局都必须有 <html>/<body>
// ⚠️ 不同路由组中的同名路由会冲突（如两个 (group)/page.tsx 都会匹配 /）

// 命名约定：使用有意义的组名
// ✅ app/(marketing)/layout.tsx     — 营销站点布局
// ✅ app/(dashboard)/layout.tsx     — 控制台布局
// ❌ app/(group1)/layout.tsx        — 无意义命名
\`\`\`

---

## 七、平行路由

### 7.1 基本概念

平行路由使用 **\`@folderName\`** 语法，在**同一个布局中同时渲染多个页面**，类似 Vue 的具名插槽。

\`\`\`
app/
├── layout.tsx              ← 定义 parallel route 插槽
├── page.tsx                → /
├── @analytics/             ← analytics 插槽
│   ├── page.tsx            → /（analytics）
│   └── views/
│       └── page.tsx        → /views（analytics）
├── @settings/              ← settings 插槽
│   ├── page.tsx            → /（settings）
│   └── profile/
│       └── page.tsx        → /profile（settings）
\`\`\`

\`\`\`tsx
// app/layout.tsx — 平行路由的布局
export default function RootLayout({
  children,            // ← page.tsx
  analytics,           // ← @analytics/page.tsx
  settings,            // ← @settings/page.tsx
}: {
  children: React.ReactNode;
  analytics: React.ReactNode;
  settings: React.ReactNode;
}) {
  return (
    <html>
      <body>
        <header>全局导航</header>
        <main>{children}</main>
        <aside>
          {analytics}     {/* 独立渲染 analytics 内容 */}
          {settings}      {/* 独立渲染 settings 内容 */}
        </aside>
      </body>
    </html>
  );
}
\`\`\`

### 7.2 平行路由的独立状态

\`\`\`typescript
// 每个插槽拥有独立的：
// - 加载状态（loading.tsx）
// - 错误处理（error.tsx）
// - 路由状态

// 插槽 A 加载中，插槽 B 已渲染完成
// → A 显示 loading，B 正常显示
// ← 互不影响！
\`\`\`

### 7.3 子导航与 default.tsx

\`\`\`tsx
// 平行路由的子导航问题：

// 场景：用户访问 /settings/profile
// 1. 通过 <Link> 导航 → ✅ 正常，平行路由保持状态
// 2. 通过浏览器地址栏直接访问 /settings/profile
//    → 刷新整个页面
//    → 所有插槽都会重新渲染

// ⚠️ 直接访问 /settings/profile 时，如果 @analytics 没有对应 profiles/page.tsx
// 就会报 404！

// 解决方案：default.tsx —— 为每个插槽提供"找不到对应路由"时的降级界面

// app/@analytics/default.tsx
export default function Default() {
  return <div>分析面板（默认视图）</div>;
}
\`\`\`

**default.tsx 的查找规则：**

\`\`\`
访问 /settings/profile
├── @analytics/settings/profile → ❌ 不存在
│   └── app/@analytics/default.tsx → ✅ 显示默认内容
│
├── @settings/settings/profile → ✅ 存在，正常渲染
│
└── children → 取 app/settings/profile/page.tsx → ✅
\`\`\`

### 7.4 条件渲染

\`\`\`tsx
// 平行路由 + 路由组 = 条件渲染

// 场景：根据用户角色显示不同的 dashboard
export default function DashboardLayout({
  admin,
  user,
}: {
  admin: React.ReactNode;
  user: React.ReactNode;
}) {
  const { role } = useCurrentUser();

  return (
    <div>
      {role === 'admin' ? admin : user}
    </div>
  );
}
\`\`\`

---

## 八、拦截路由

### 8.1 拦截路由的作用

拦截路由允许你在**当前路由拦截其他路由**，并在当前上下文中展示，同时保持目标路由的独立 URL。

\`\`\`
app/
├── feed/
│   └── page.tsx            → /feed（信息流）
├── photo/
│   └── [id]/
│       └── page.tsx        → /photo/123（照片详情页）
└── feed/
    └── (..)photo/
        └── [id]/
            └── page.tsx    → 在 /feed 页面拦截 /photo/123
\`\`\`

### 8.2 拦截层级（⚠️ 匹配的是 URL 层级，而非文件目录层级）

这是拦截路由最容易混淆的地方。Next.js 官方文档明确说明：

> The \`(..)\` convention is based on *route segments*, not the file-system.

**路由组 \`(name)\` 和平行路由 \`@name\` 不参与层级计算**，因为它们不会出现在 URL 中。

\`\`\`typescript
// (.)       → 同级（同 URL 层级）
// (..)      → 上一级（上一 URL 层级）
// (..)(..)  → 上两级
// (...)     → 根目录

// ✅ 参与层级计算
// - 普通文件夹 blog/           —— 1 层
// - 动态路由 [slug]/           —— 1 层
// - 捕获所有 [...slug]/        —— 1 层

// ❌ 不参与层级计算（不计入）
// - 路由组 (marketing)/        —— 忽略
// - 平行路由 @modal/           —— 忽略
\`\`\`

**核心算法：** 从拦截路由文件出发，沿着文件路径向上走，遇到非 URL 文件夹（路由组/平行路由）跳过，遇到 URL 文件夹则计数，然后根据 \`(.)\` / \`(..)\` 标记决定从 URL 树中的哪个位置挂载后续路径。

\`\`\`typescript
// ===== 示例 1：标准情况（原始文档例子正确） =====
//
// app/
// ├── feed/
// │   └── page.tsx            → /feed
// ├── photo/
// │   └── [id]/
// │       └── page.tsx        → /photo/123
// └── feed/
//     └── (..)photo/
//         └── [id]/
//             └── page.tsx
//
// 解析过程：
// ① 路径：feed → (..)photo → [id]
// ② feed 贡献 1 个 URL 段
// ③ (..) 表示在此基础上上一级 → 回到根 /
// ④ photo/[id] 匹配 → /photo/123 ✓

// ===== 示例 2：路由组不影响计算 =====
//
// app/
// ├── (marketing)/
// │   ├── feed/
// │   │   └── page.tsx        → /feed
// │   ├── photo/
// │   │   └── [id]/
// │   │       └── page.tsx    → /photo/123
// │   └── feed/
// │       └── (..)photo/
// │           └── [id]/
// │               └── page.tsx
//
// 解析过程：
// ① 路径：(marketing) → feed → (..)photo → [id]
// ② (marketing) 不贡献 URL 段（路由组，忽略）
// ③ feed 贡献 1 个 URL 段
// ④ (..) 上一级 → 回到根 /
// ⑤ photo/[id] → /photo/123 ✓
// 
// 结论：URL 层级计算与无路由组时完全一致，(..) 依然正确

// ===== 示例 3：平行路由不影响计算 =====
//
// app/
// ├── feed/
// │   └── page.tsx             → /feed
// ├── photo/
// │   └── [id]/
// │       └── page.tsx         → /photo/123
// ├── @modal/
// │   └── (..)photo/
// │       └── [id]/
// │           └── page.tsx     ← @modal 是插槽，不占 URL 层级
// └── layout.tsx
//
// 官方文档原话：
// "@modal is a slot and **not** a segment. This means that the photo
//  route is only one segment level higher, despite being two file-system
//  levels higher."
//
// 解析过程（文件系统上是 2 级：@modal → (..)photo，但 URL 上只跳 1 级）：
// ① 路径：@modal → (..)photo → [id]
// ② @modal 不贡献 URL 段（平行路由，忽略）
// ③ (..) 从根级上一级... 但已经在根级了
// ④ 实际上 (..)photo 在平行路由插槽中，插槽内容在与 layout 同级的
//    URL 树中挂载。(..) 表示从 layout 同级位置往上走
// ⑤ 结果：/photo/123 ✓

// ===== 示例 4：(.) 同层拦截的实际场景 =====
//
// app/
// ├── blog/
// │   ├── [slug]/
// │   │   ├── page.tsx            → /blog/hello
// │   │   └── (.)comments/
// │   │       └── page.tsx        → 拦截 /blog/hello/comments
// │   └── archive/
// │       └── page.tsx            → /blog/archive
//
// 解析：
// ① blog → [slug] → (.)comments
// ② blog = 1 层，[slug] = 1 层（共 2 层）
// ③ (.) 表示同级 → 替换 [slug] 为 comments
// ④ 结果：/blog/hello/comments ✓
//
// 对比 (..)：如果在同样位置放 (..)archive
// ① blog → [slug] → (..)archive
// ② (..) 表示上 1 级 → 到 blog 层
// ③ archive → /blog/archive ✓
\`\`\`

**层级计算决策表：**

| 拦截路由文件位置 | 要拦截的 URL | 应使用标记 | 说明 |
|----------------|------------|-----------|------|
| \`app/feed/\` | \`/photo/123\` | \`(..)photo/[id]\` | feed→上1级→根→photo |
| \`app/(m)/feed/\` | \`/photo/123\` | \`(..)photo/[id]\` | 路由组忽略，同标准情况 |
| \`app/@modal/\` | \`/photo/123\` | \`(..)photo/[id]\` | 平行路由忽略，同标准情况 |
| \`app/blog/[slug]/\` | \`/blog/hello/comments\` | \`(.)comments\` | 同层级替换 |
| \`app/blog/[slug]/\` | \`/blog/archive\` | \`(..)archive\` | 上1级到blog |
| \`app/blog/[slug]/\` | \`/\` | \`(..)(..)page\` | 上2级到根 |

### 8.3 典型场景

\`\`\`tsx
// 场景：社交信息流中的图片浏览
// - 点击图片 → 在当前页弹模态框（拦截路由）
// - 模态框的 URL = /photo/123（真实的独立页面 URL）
// - 分享 /photo/123 → 其他人看到的是完整照片页
// - 关闭模态框 → 回到信息流位置

// 这种模式结合了：
// - 良好的用户体验（不跳转、保持上下文）
// - 良好的 SEO（照片有独立 URL）
// - 良好的分享性（URL 是可分享的）
\`\`\`

> **面试加分**：截取路由是实现"模态框 + 独立 URL"双模式的最佳实践，解决了 SPA 模态框无法分享 URL 的问题。

---

## 九、路由处理程序（Route Handlers）

### 9.1 什么是路由处理程序

路由处理程序（Route Handlers）是 Next.js App Router 中**创建 API 端点**的方式。在前端项目中，当你的页面需要数据接口，但又不想单独部署一个后端服务时，路由处理程序就是最直接的方案。

\`\`\`
app/
├── api/
│   ├── users/
│   │   ├── route.ts        →  GET/POST /api/users
│   │   └── [id]/
│   │       └── route.ts    →  GET/PUT/DELETE /api/users/123
│   ├── auth/
│   │   └── login/
│   │       └── route.ts    →  POST /api/auth/login
│   └── rss.xml/
│       └── route.ts        →  GET /rss.xml（返回 XML）
\`\`\`

**核心规则：\`page.tsx\` 与 \`route.ts\` 不能共存于同一层级**。因为一个路由段不能同时返回页面 UI 和 API 响应。

\`\`\`typescript
// ❌ 错误：同一目录下 page 和 route 不能共存
// app/api/data/
// ├── page.tsx        → 渲染页面
// └── route.ts        → 返回 JSON  → 冲突！

// ✅ 正确：分开层级
// app/api/data/route.ts    → 处理 API
// app/data/page.tsx        → 渲染页面
\`\`\`

### 9.2 基础用法

\`\`\`typescript
// app/api/hello/route.ts
// 支持：GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS

export async function GET(request: Request) {
  return Response.json({ message: 'Hello World' });
}

export async function POST(request: Request) {
  const body = await request.json();
  return Response.json({ received: body }, { status: 201 });
}
\`\`\`

### 9.3 Request 与 Response

Next.js 在 Web 标准 API 之上提供了扩展：

\`\`\`typescript
// NextRequest — 基于 Web Request API 的扩展
import { NextRequest, NextResponse } from 'next/server';

export async function GET(request: NextRequest) {
  // nextUrl — URL 操作扩展
  const searchParams = request.nextUrl.searchParams;
  const query = searchParams.get('q');
  
  // 快捷读取 cookies
  const token = request.cookies.get('token');
  
  // 快捷读取 headers
  const userAgent = request.headers.get('user-agent');
  
  return NextResponse.json({
    query,
    hasToken: !!token,
    userAgent,
  });
}
\`\`\`

**NextRequest 的 nextUrl vs Web URL API：**

\`\`\`typescript
export async function GET(request: NextRequest) {
  // Web URL API 标准方式
  const url = new URL(request.url);
  const q1 = url.searchParams.get('q');
  
  // NextRequest.nextUrl 方式（更便捷）
  const q2 = request.nextUrl.searchParams.get('q');
  const pathname = request.nextUrl.pathname;
  const isDev = request.nextUrl.hostname === 'localhost';
  
  // nextUrl 支持修改后重新构建
  request.nextUrl.searchParams.set('ref', 'api');
  const newUrl = request.nextUrl.toString(); // 包含 ref 参数
  
  return NextResponse.json({ pathname, q: q2 });
}
\`\`\`

### 9.4 路由参数与查询参数

\`\`\`typescript
// app/api/products/[category]/[id]/route.ts
export async function GET(
  request: NextRequest,
  { params }: { params: { category: string; id: string } }
) {
  // 路由参数（路径参数）
  const { category, id } = params;
  
  // 查询参数（URL 上的 ?key=value）
  const searchParams = request.nextUrl.searchParams;
  const includeReviews = searchParams.get('includeReviews');
  const page = searchParams.get('page') || '1';

  const product = await getProduct(category, id);

  return NextResponse.json({
    product,
    query: { includeReviews, page },
  });
}

// 访问 /api/products/electronics/42?includeReviews=true&page=2
// params: { category: 'electronics', id: '42' }
// searchParams: { includeReviews: 'true', page: '2' }
\`\`\`

### 9.5 Cookie 与 Headers 处理

\`\`\`typescript
// 方式 1：通过 NextRequest / NextResponse
import { NextRequest, NextResponse } from 'next/server';

export async function GET(request: NextRequest) {
  // 读取
  const token = request.cookies.get('session');
  const allCookies = request.cookies.getAll();

  const response = NextResponse.json({ authenticated: !!token });

  // 设置 Cookie
  response.cookies.set('session', 'abc123', {
    httpOnly: true,
    secure: true,
    maxAge: 60 * 60 * 24, // 1 天
    path: '/',
  });

  // 删除 Cookie
  response.cookies.delete('old-token');

  return response;
}

// 方式 2：通过 next/headers 包（服务端组件和路由处理程序都可以用）
import { cookies, headers } from 'next/headers';

export async function GET() {
  const cookieStore = await cookies(); // 或直接用 cookies()（无需 await 的场景）
  const token = cookieStore.get('session');

  const headersList = await headers();
  const referer = headersList.get('referer');
  const userAgent = headersList.get('user-agent');

  return NextResponse.json({
    hasToken: !!token,
    from: referer,
    ua: userAgent,
  });
}
\`\`\`

### 9.6 重定向

\`\`\`typescript
import { redirect } from 'next/navigation'; // 注意不是 next/server！
import { NextResponse } from 'next/server';

export async function GET() {
  // 方式 1：next/navigation 的 redirect（推荐，会抛异常）
  // redirect('/login'); // 用于特定条件

  // 方式 2：NextResponse.redirect
  return NextResponse.redirect(new URL('/login', request.url));
  
  // 方式 3：NextResponse.rewrite（URL 不变，但返回不同内容）
  // return NextResponse.rewrite(new URL('/fallback', request.url));
}
\`\`\`

### 9.7 请求体与 FormData

\`\`\`typescript
// JSON 请求体
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    // body 已自动解析为 JavaScript 对象
    const { name, email } = body;
    
    const user = await createUser({ name, email });
    return NextResponse.json(user, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: 'Invalid JSON' },
      { status: 400 }
    );
  }
}

// FormData 请求体
export async function PUT(request: NextRequest) {
  const formData = await request.formData();
  
  const name = formData.get('name') as string;
  const avatar = formData.get('avatar') as File; // 文件上传
  const roles = formData.getAll('roles'); // 多值字段

  // 处理文件
  const buffer = Buffer.from(await avatar.arrayBuffer());
  const savedPath = await saveFile(buffer, avatar.name);

  return NextResponse.json({ name, avatarPath: savedPath });
}
\`\`\`

### 9.8 设置 CORS

\`\`\`typescript
// 使用 NextResponse 设置跨域头
export async function GET(request: NextRequest) {
  const response = NextResponse.json({ data: 'public' });

  response.headers.set('Access-Control-Allow-Origin', '*');
  response.headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  response.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  return response;
}

// OPTIONS 请求（预检请求）
export async function OPTIONS(request: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '86400', // 缓存预检结果 24h
    },
  });
}

// ⚠️ 如需全局 CORS，建议用中间件统一处理，而不是在每个 route.ts 中重复设置
\`\`\`

### 9.9 缓存行为

\`\`\`typescript
// ⚠️ 路由处理程序的缓存策略与 page 不同

// 情况 1：GET 请求默认缓存
// 使用 Response.json() 或 NextResponse.json() 的 GET 请求会被缓存
// 开发模式下不缓存，生产模式才生效
// 测试：npm run build && npm run start

// 情况 2：设置 revalidate 控制缓存时间
export const revalidate = 10; // 至少 10 秒后才会重新验证

export async function GET() {
  const data = await fetch('https://api.example.com/data');
  const result = await data.json();
  
  return NextResponse.json({
    ...result,
    timestamp: Date.now(), // 缓存期内 timestamp 不变
  });
}
// 10 秒后首次请求触发重新验证，后台更新缓存
// 缓存未更新前仍返回旧数据（stale-while-revalidate）

// 情况 3：动态函数退出缓存
export async function GET(request: NextRequest) {
  // 以下任意一个操作都会使该路由处理程序退出缓存：
  const headersList = await headers();    // 使用 headers → 动态
  const cookieStore = await cookies();    // 使用 cookies → 动态
  const { searchParams } = request.nextUrl; // 读取查询参数 → 动态

  return NextResponse.json({ time: Date.now() }); // 每次请求都会变化
}

// 情况 4：完全退出缓存
export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({ now: Date.now() }); // 每次都不缓存
}
\`\`\`

### 9.10 响应非 UI 内容（XML / RSS / 流）

\`\`\`typescript
// 返回 RSS XML
// app/rss.xml/route.ts
export async function GET() {
  const siteUrl = 'https://example.com';
  const posts = await getAllPosts();

  const rssXml = \`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>My Blog</title>
    <link>\${siteUrl}</link>
    \${posts.map(post => \`
    <item>
      <title>\${post.title}</title>
      <link>\${siteUrl}/blog/\${post.slug}</link>
      <pubDate>\${new Date(post.date).toUTCString()}</pubDate>
    </item>\`).join('')}
  </channel>
</rss>\`;

  return new Response(rssXml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}

// Streaming（如 OpenAI 打字效果）
export async function POST(request: NextRequest) {
  const { prompt } = await request.json();
  
  // 创建 ReadableStream
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'gpt-4',
          messages: [{ role: 'user', content: prompt }],
          stream: true,
        }),
      });

      const reader = response.body?.getReader();
      if (!reader) return;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        controller.enqueue(value); // 逐块推送
      }
      controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  });
}
\`\`\`

---

## 十、中间件（Middleware）

### 10.1 什么是中间件

中间件允许你在**每个请求被路由处理之前**执行代码。它位于项目的**根目录**（与 \`app/\` 同级），命名为 \`middleware.ts\`。

\`\`\`
my-project/
├── middleware.ts          ← 在这里！
├── app/
│   ├── page.tsx
│   ├── dashboard/
│   │   └── page.tsx
│   └── api/
│       └── route.ts
└── next.config.ts
\`\`\`

### 10.2 基础用法

\`\`\`typescript
// middleware.ts
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export function middleware(request: NextRequest) {
  console.log(\`[Middleware] \${request.method} \${request.nextUrl.pathname}\`);
  
  return NextResponse.next(); // 继续处理请求
}

// 匹配配置（重要！默认匹配所有请求）
export const config = {
  matcher: [
    // 匹配 /dashboard 开头的所有路径
    '/dashboard/:path*',
    // 排除静态资源和 API 健康检查
    '/((?!api/health|_next/static|_next/image|favicon.ico).*)',
  ],
};
\`\`\`

### 10.3 matcher 配置详解

\`\`\`typescript
// middleware.ts
export const config = {
  matcher: [
    // 匹配单个路径
    '/about',           // 只匹配 /about
    
    // 通配符匹配
    '/dashboard/:path*', // /dashboard, /dashboard/settings, /dashboard/settings/profile
    
    // 多路径匹配
    '/api/:function*',  // /api/users, /api/auth/login
    
    // 排除特定路径（用正则）
    '/((?!api/auth|_next/static).*)',
    // 匹配所有除了 /api/auth/* 和静态资源
    
    // 精确排除
    '/((?!_next/static|_next/image|favicon.ico).*)',
    // Next.js 建议至少排除这些静态资源
  ],
};

// ⚠️ matcher 必须是静态字符串，不能使用变量
// ⚠️ matcher 在构建时计算，不支持动态值

// 备选方案：在函数内用条件语句（更灵活，但性能略差）
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  
  // 排除静态资源
  if (
    pathname.startsWith('/_next') ||
    pathname.startsWith('/api/health') ||
    pathname === '/favicon.ico'
  ) {
    return NextResponse.next();
  }
  
  // 只有特定路径执行中间件逻辑
  if (pathname.startsWith('/dashboard')) {
    return authMiddleware(request);
  }
  
  return NextResponse.next();
}
\`\`\`

### 10.4 典型场景：鉴权

\`\`\`typescript
// middleware.ts — 全站鉴权
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const token = request.cookies.get('session')?.value;
  const isLoggedIn = !!token;

  // 需要登录才能访问的路径
  const protectedPaths = ['/dashboard', '/profile', '/settings'];
  const isProtected = protectedPaths.some(path => pathname.startsWith(path));

  if (isProtected && !isLoggedIn) {
    // 未登录 → 重定向到登录页，并记录来源
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('redirect', pathname);
    return NextResponse.redirect(loginUrl);
  }

  // 已登录访问登录页 → 重定向到首页
  if (isLoggedIn && pathname.startsWith('/login')) {
    return NextResponse.redirect(new URL('/dashboard', request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/dashboard/:path*', '/profile/:path*', '/login'],
};
\`\`\`

### 10.5 实战：频率限制（Rate Limiting）

\`\`\`typescript
// middleware.ts — 限流（每分钟最多 3 次请求）
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

const rateLimitMap = new Map<string, { count: number; resetTime: number }>();

export function middleware(request: NextRequest) {
  // 仅对 API 路由做限流
  if (!request.nextUrl.pathname.startsWith('/api')) {
    return NextResponse.next();
  }

  const ip = request.headers.get('x-forwarded-for') ?? 
             request.headers.get('x-real-ip') ?? 
             'unknown';
  const now = Date.now();
  const windowMs = 60 * 1000; // 1 分钟窗口
  const maxRequests = 3;       // 最多 3 次

  const record = rateLimitMap.get(ip);

  if (!record || now > record.resetTime) {
    // 新窗口
    rateLimitMap.set(ip, { count: 1, resetTime: now + windowMs });
    return NextResponse.next();
  }

  if (record.count >= maxRequests) {
    // 超过限制
    return new NextResponse('Too Many Requests', {
      status: 429,
      headers: {
        'Retry-After': String(Math.ceil((record.resetTime - now) / 1000)),
      },
    });
  }

  record.count++;
  return NextResponse.next();
}

export const config = {
  matcher: ['/api/:path*'],
};

// ⚠️ 注意：生产环境应用 Redis 或数据库存储，Map 在多个实例间不共享
\`\`\`

### 10.6 中间件的执行顺序

\`\`\`
请求进入
    │
    ▼
① headers（next.config.js）
    │
    ▼
② redirects（next.config.js）
    │
    ▼
③ 中间件（middleware.ts）
   ├── rewrites 处理
   ├── redirects 处理
   ├── headers 设置
   └── ...
    │
    ▼
④ beforeFiles（next.config.js 中的 rewrites）
    │
    ▼
⑤ 基于文件系统的路由
   ├── public/ 静态文件
   ├── _next/static/（构建资源）
   ├── pages/（Page Router）
   └── app/（App Router）
    │
    ▼
⑥ afterFiles（next.config.js 中的 rewrites）
    │
    ▼
⑦ 动态路由（如 /blog/[slug]）
    │
    ▼
⑧ fallback rewrites（next.config.js）
    │
    ▼
    响应返回
\`\`\`

### 10.7 中间件代码组织（项目大型化时的拆分）

\`\`\`typescript
// ❸ 最佳实践：高阶函数组合
// middleware.ts
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

// 中间件拆分为独立的函数

// 1. 鉴权中间件
function authMiddleware(request: NextRequest): NextResponse | null {
  const token = request.cookies.get('session');
  if (!token && request.nextUrl.pathname.startsWith('/dashboard')) {
    return NextResponse.redirect(new URL('/login', request.url));
  }
  return null; // 继续下一个中间件
}

// 2. 限流中间件
function rateLimitMiddleware(request: NextRequest): NextResponse | null {
  if (!request.nextUrl.pathname.startsWith('/api')) return null;
  // ... 限流逻辑
  return null;
}

// 3. 国际化中间件
function i18nMiddleware(request: NextRequest): NextResponse | null {
  const { pathname } = request.nextUrl;
  const defaultLocale = 'zh-CN';
  // ... 语言检测逻辑
  return null;
}

// 4. 日志中间件
function loggingMiddleware(request: NextRequest): void {
  console.log(\`[\${new Date().toISOString()}] \${request.method} \${request.nextUrl.pathname}\`);
}

// 主中间件：控制执行顺序
export function middleware(request: NextRequest) {
  loggingMiddleware(request);       // 1. 日志（不影响请求）
  
  const auth = authMiddleware(request);      // 2. 鉴权
  if (auth) return auth;
  
  const rateLimit = rateLimitMiddleware(request); // 3. 限流
  if (rateLimit) return rateLimit;
  
  const i18n = i18nMiddleware(request);      // 4. 国际化
  if (i18n) return i18n;
  
  return NextResponse.next();
}

export const config = {
  matcher: '/((?!_next/static|_next/image|favicon.ico).*)',
};
\`\`\`

### 10.8 中间件的限制与注意事项

\`\`\`typescript
// ⚠️ 中间件的运行环境是 Edge Runtime
// 这意味着：
// - ❌ 不能使用 Node.js 原生 API（fs, path, crypto 等）
// - ❌ 不能使用 process.env（运行时用 NextRequest 携带 env）
// - ❌ 不能直接查询数据库
// - ✅ 可以使用 Web API（fetch, URL, Request, Response 等）
// - ✅ 可以读写 cookie
// - ✅ 可以重定向、重写 URL

// ⚠️ 中间件不是路由处理程序的替代品：
// - 中间件：请求预处理（鉴权、重定向、header 修改）
// - 路由处理程序：实际数据逻辑（数据库查询、业务处理）
// - 两者各司其职，不要把所有逻辑都塞进中间件

// ⚠️ 性能考量：
// - 中间件在每个匹配请求时执行
// - 应保持轻量：大量计算会延迟每个请求的响应
// - 使用 matcher 精确匹配，减少不必要的执行
\`\`\`

---

## 十一、面试要点

### 11.1 高频问题层级

| 层级 | 问题 | 期望 |
|------|------|------|
| 入门 | App Router 和 Page Router 的区别？特殊文件有哪些？路由处理程序怎么创建？ | 基本概念清晰 |
| 中等 | layout 和 template 的区别？服务端组件和客户端组件的区别？中间件能做什么？ | 深入理解渲染机制 |
| 进阶 | 平行路由的 default.tsx 解决的是什么问题？截取路由如何实现模态框 + URL？路由处理程序的缓存策略？ | 复杂路由场景的掌握 |
| 深入 | 预获取机制如何在 Link 中实现？服务端组件如何流式传输？中间件在请求生命周期中的执行顺序？ | 底层性能机制理解 |

### 11.2 合格 vs 优秀

**合格回答**：
- 知道 App Router 基于文件系统路由
- 了解 layout/loading/error/page 等特殊文件
- 理解 \`'use client'\` 的作用
- 会用 \`<Link>\` 和 \`useRouter\` 导航
- 知道在 \`route.ts\` 中定义 API 端点

**优秀回答**：
- 能清晰解释 layout 和 template 的挂载行为差异（持久 vs 重建）
- 能说明服务端组件的流式渲染原理
- 知道平行路由多插槽的独立状态管理
- 理解截取路由的 \`(..)\` 语法匹配规则（基于 URL 层级而非文件层级）
- 能讨论预获取机制在静态路由和动态路由上的不同行为
- 理解路由处理程序的缓存行为（GET 默认缓存、revalidate、dynamic 退出缓存）
- 知道中间件的执行顺序以及在 Edge Runtime 中的限制
- 能结合 CWV 指标分析数据获取策略

### 11.3 常见追问

1. **App Router 和 Page Router 选哪个？** 新项目推荐 App Router，它拥有更好的性能、更简洁的数据获取方式。Page Router 仅建议在旧项目或需要极简迁移路径时使用。
2. **layout.tsx 和 template.tsx 的区别是什么？** layout 持久化（导航时不重新挂载），template 每次导航重新创建。layout 适用于导航栏/侧边栏等持久 UI，template 适用于需要重置状态或动画的场景。
3. **如何实现不同页面不同布局？** 使用路由组 \`(groupName)\`，在同一层级创建多个 layout.tsx。
4. **服务端组件如何获取数据？** 直接用 \`async/await\`，不需要 useEffect/SWR。可以访问数据库、文件系统、后端 API 等。
5. **error.tsx 为什么需要 'use client'？** 因为错误处理需要交互（重试按钮、状态重置），需要浏览器端的 useState 和事件处理。
6. **平行路由什么时候用 default.tsx？** 当一个平行路由插槽在目标 URL 下没有对应的 page.tsx 时，default.tsx 作为降级显示，否则会返回 404。
7. **route.ts 和 page.tsx 可以在同一目录中共存吗？** 不可以。同一路由段既返回页面又返回 API 响应会导致冲突。应分别放在不同层级或路径。
8. **路由处理程序的 GET 请求默认缓存吗？** 是的。使用 Response.json() 的 GET 请求在生产环境会被缓存。可以通过 \`export const dynamic = 'force-dynamic'\` 退出缓存，或用 \`revalidate\` 设置缓存时间。
9. **中间件和 API 路由有什么区别？** 中间件用于请求预处理（鉴权、重定向、header 修改），运行在 Edge Runtime；API 路由（route.ts）用于实际业务逻辑，可以访问 Node.js API 和数据库。
10. **中间件的 matcher 配置有什么作用？** 限制中间件只对匹配的路径执行，提高性能。应在 matcher 中排除静态资源（_next/static, favicon.ico 等）。

---

## 十二、扩展延伸

### 相关话题

- **[Next.js App Router 完全指南：渲染篇](nextjs-rendering.md)** — 本系列第 2 篇，涵盖渲染类型、RSC、Suspense 与 Streaming、渲染策略、最佳实践
- **Next.js 数据获取方案** — 本系列第 3 篇（待更新），涵盖 RSC 数据流、Server Actions、缓存策略（ISR、全站缓存、按需重验证）
- **React Server Components 原理** — 理解 RSC 的序列化协议（RSC Payload）和流式传输是进阶必备
- **[React 源码核心（Fiber、并发模式）](react-core-source.md)** — App Router 的流式渲染依赖 React 18+ 的 Suspense 和并发特性
- **[shadcn/ui 使用指南](shadcn-ui-guide.md)** — Next.js + shadcn/ui 是当前主流的技术栈组合

### 延伸思考

- **Next.js v16 的变化**：从 v13 的 App Router 稳定版到 v16，路由体系持续增强，中间件（Middleware）、拦截路由（Intercepting Routes）、平行路由的稳定性大幅提升。
- **Route Handlers 与 Server Actions**：两者都用于服务端逻辑。Route Handlers 适合创建传统 REST API 给外部客户端调用；Server Actions 更适合表单提交、数据变更后刷新 RSC 数据。Next.js 推荐在 App Router 中优先使用 Server Actions 处理数据变更。
- **中间件 vs Route Handlers vs Server Actions**：三者的职责边界：中间件做"请求预处理"、Route Handlers 做"对外 API"、Server Actions 做"内部数据操作"。不要把它们的功能混用。
- **与 Remix 的对比**：同为基于文件系统路由的全栈框架，Remix 更强调 Web 标准（Form、loader/action），Next.js 更强调 React 创新（RSC、Server Actions）。
- **SSR → SSG → ISR → RSC**：Next.js 的数据获取策略经历了完整的演进，从 getServerSideProps 到 RSC + Server Actions 代表了 React 全栈开发的范式转变。
`;export{n as default};
