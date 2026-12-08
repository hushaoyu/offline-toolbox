const n=`---
title: "Next.js App Router 完全指南：渲染篇"
category: "React"
tags: ["Next.js", "App Router", "渲染", "RSC", "SSR", "SSG", "ISR", "Streaming", "Suspense"]
difficulty: "中等"
series: "Next.js 从入门到深入"
seriesPart: 2
---

# Next.js App Router 完全指南：渲染篇

> 基于 Next.js v16.x（App Router）
> 配套阅读：[路由篇](nextjs-app-router.md)

## 一、渲染类型概览

### 1.1 四种渲染方式

Next.js 提供了四种不同的渲染方式，覆盖了从静态站点到动态内容的全部场景：

| 渲染方式 | 英文 | 数据获取时机 | 输出内容 | 适用场景 |
|---------|------|-------------|---------|---------|
| **CSR** | Client-Side Rendering | 浏览器端 | 空 HTML + JS 加载后渲染 | 仪表盘、管理后台 |
| **SSR** | Server-Side Rendering | 每次请求（服务端） | 服务端渲染完整 HTML | 动态内容、SEO 重要页面 |
| **SSG** | Static Site Generation | 构建时 | 预先生成静态 HTML | 博客、文档站、营销页面 |
| **ISR** | Incremental Static Regeneration | 构建时 + 按需 | 静态 HTML + 后台更新 | 电商商品页、新闻站 |

\`\`\`mermaid
graph LR
    subgraph "数据获取时机"
        A[构建时] -->|SSG/ISR| B[静态 HTML]
        C[请求时] -->|SSR| D[动态 HTML]
        E[浏览器端] -->|CSR| F[JS 渲染]
    end
    
    B --> G[CDN 缓存]
    D --> H[服务端响应]
    F --> I[客户端渲染]
\`\`\`

### 1.2 CSR —— 客户端渲染

**传统 SPA 模式**：服务端返回空的 HTML 骨架，所有内容依赖浏览器下载并执行 JavaScript 后进行渲染。

\`\`\`tsx
// 传统 CSR 模式（非 Next.js 特有）
// 1. 浏览器请求页面 → 返回空 HTML
// 2. 浏览器下载并解析 JS Bundle
// 3. JS 执行，React 挂载，渲染真实内容
// 4. 数据通过 API 获取（useEffect + fetch）

function Dashboard() {
  const [data, setData] = useState(null);
  
  useEffect(() => {
    fetch('/api/dashboard')
      .then(res => res.json())
      .then(setData);
  }, []);
  
  if (!data) return <Loading />;
  return <DashboardView data={data} />;
}
\`\`\`

**CSR 的优缺点：**

| 维度 | 评价 |
|------|------|
| **首屏加载** | ❌ 慢（需要下载 JS → 执行 → 请求数据） |
| **SEO** | ❌ 差（爬虫看不到内容） |
| **服务端负载** | ✅ 低（静态文件托管即可） |
| **交互体验** | ✅ 路由切换流畅（SPA） |
| **Next.js 中的使用** | \`'use client'\` + 客户端数据获取 |

> **Next.js 中的 CSR**：在 App Router 中，如果你刻意在客户端组件中用 \`useEffect + fetch\` 获取数据，就是 CSR 模式。但 Next.js 推荐优先使用服务端渲染能力，避免纯 CSR。

### 1.3 SSR —— 服务端渲染

**每次请求都在服务端渲染 HTML**：用户请求时，服务端获取数据、渲染组件、生成完整 HTML 返回浏览器。

\`\`\`tsx
// Next.js App Router 中的 SSR（默认动态渲染）
// app/products/[id]/page.tsx

export default async function ProductPage({ params }: { params: { id: string } }) {
  // 每次请求都会执行（不会缓存）
  const product = await fetch(\`https://api.example.com/products/\${params.id}\`, {
    cache: 'no-store', // 强制不缓存 → SSR 行为
  }).then(res => res.json());

  return (
    <div>
      <h1>{product.name}</h1>
      <p>{product.description}</p>
      <PriceTag price={product.price} />
    </div>
  );
}
\`\`\`

**SSR 在 App Router 中的实现方式：**

\`\`\`typescript
// 方式 1：使用 fetch 的 cache: 'no-store'
fetch(url, { cache: 'no-store' });

// 方式 2：使用动态函数（cookies、headers、searchParams）
export default async function Page() {
  const cookieStore = await cookies(); // 触发动态渲染
  const data = await fetch(url);       // 不再缓存
  return <div>{data}</div>;
}

// 方式 3：路由段配置
export const dynamic = 'force-dynamic';

// 方式 4：revalidate = 0
export const revalidate = 0;
\`\`\`

**SSR 的优缺点：**

| 维度 | 评价 |
|------|------|
| **SEO** | ✅ 好（服务端返回完整 HTML） |
| **首屏加载** | ✅ 快（HTML 已包含内容） |
| **数据实时性** | ✅ 每次请求最新数据 |
| **服务端负载** | ❌ 高（每个请求都需渲染） |
| **TTFB** | ❌ 较长（等待服务端渲染完） |

> **面试关键词**：SSR 不等同于 App Router 的默认渲染模式。在 App Router 中，默认是**静态渲染**（尽可能缓存），只有用了动态 API 或 \`dynamic='force-dynamic'\` 才会变成 SSR。

### 1.4 SSG —— 静态站点生成

**构建时生成所有页面**：在 \`next build\` 时一次性渲染所有页面，输出静态 HTML。

\`\`\`tsx
// app/blog/[slug]/page.tsx — SSG

// 1. 构建时生成所有可能的路径
export async function generateStaticParams() {
  const posts = await fetch('https://api.example.com/posts').then(res => res.json());
  
  return posts.map(post => ({
    slug: post.slug,
  }));
  // 构建时生成：/blog/hello-world, /blog/react-guide, ...
}

// 2. 构建时获取数据并渲染
export default async function BlogPost({ params }: { params: { slug: string } }) {
  // 默认缓存行为（force-cache）→ 构建时获取一次
  const post = await fetch(\`https://api.example.com/posts/\${params.slug}\`).then(res => res.json());

  return (
    <article>
      <h1>{post.title}</h1>
      <div>{post.content}</div>
    </article>
  );
}
\`\`\`

**SSG 的触发条件：**

\`\`\`typescript
// SSG 是默认行为，当满足以下条件时：
// 1. 页面没有使用动态 API（cookies、headers、searchParams）
// 2. fetch 请求默认使用 force-cache
// 3. 没有 export const dynamic = 'force-dynamic'
// 4. 定义了 generateStaticParams（明确静态生成）
// 5. 或者路由在构建时可完整确定

// 查看构建输出：
// λ  (Server)     → 动态渲染（SSR）
// ○  (Static)     → 自动静态生成（自动 SSG）
// ●  (SSG)        → 手动静态生成（有 generateStaticParams）
\`\`\`

**SSG 的优缺点：**

| 维度 | 评价 |
|------|------|
| **速度** | ✅ 极快（CDN 直接返回 HTML） |
| **SEO** | ✅ 好 |
| **服务端负载** | ✅ 几乎为零（纯静态） |
| **实时性** | ❌ 差（构建后内容不会变） |
| **内容量** | ❌ 大量页面构建时间增长 |

> **面试关键词**：App Router 中即使没有 \`generateStaticParams\`，只要页面是静态的（没有动态 API），Next.js 构建时也会自动尝试静态生成（显示 ○ Static）。

### 1.5 ISR —— 增量静态再生

**在 SSG 的基础上，以时间间隔或按需方式重新生成页面**：首次构建时生成静态页面，之后根据配置的时间间隔（\`revalidate\`）或在特定事件触发时，在后台重新生成新版本。

\`\`\`tsx
// app/products/[id]/page.tsx — ISR

// 方式 1：基于时间的 ISR（revalidate）
export default async function ProductPage({ params }: { params: { id: string } }) {
  const product = await fetch(\`https://api.example.com/products/\${params.id}\`, {
    next: { revalidate: 60 }, // 最多缓存 60 秒
  }).then(res => res.json());

  return (
    <div>
      <h1>{product.name}</h1>
      <p>价格: ¥{product.price}</p>
    </div>
  );
}

// 方式 2：路由段级别 revalidate
export const revalidate = 60; // 该页面所有数据至少缓存 60 秒
\`\`\`

\`\`\`typescript
// 方式 3：按需重新验证（On-Demand ISR）—— 推荐
import { revalidatePath, revalidateTag } from 'next/cache';

// 在 Server Action 或 Route Handler 中触发
export async function updateProduct(formData: FormData) {
  'use server';
  
  // 更新数据库中的商品
  await db.product.update(formData);
  
  // 方式 A：按路径重新验证
  revalidatePath(\`/products/\${formData.get('id')}\`);
  
  // 方式 B：按标签重新验证（更精准）
  revalidateTag('products');
}

// 配合 fetch 使用标签
export default async function ProductPage({ params }: { params: { id: string } }) {
  const product = await fetch(\`https://api.example.com/products/\${params.id}\`, {
    next: { 
      tags: ['products'], // 打标签
    },
  }).then(res => res.json());
  
  return <div>...</div>;
}
\`\`\`

**ISR 的工作原理：**

\`\`\`
第一次请求 /products/1（构建时或首次访问时）
    │
    ▼
服务端渲染 HTML，缓存，返回给客户端
    │
    ▼
60 秒内再次请求 /products/1
    │
    ▼
直接返回缓存的 HTML（立即响应）
    │
    ▼
60 秒后的第一个请求
    │
    ▼
返回旧缓存（stale）同时后台触发重新渲染
    │
    ▼
新 HTML 生成后替换缓存（下次请求得到新内容）
\`\`\`

**ISR 的优缺点：**

| 维度 | 评价 |
|------|------|
| **速度** | ✅ 快（CDN 缓存命中时） |
| **实时性** | ✅ 较好（后台异步更新） |
| **服务端负载** | ✅ 低（只在需要时重新生成） |
| **构建速度** | ✅ 快（不需要构建所有页面） |
| **复杂度** | ❌ 中等（需理解 stale-while-revalidate 模型） |

**四种渲染方式的对比总结：**

\`\`\`
                构建时                    请求时                    浏览器
                │                        │                        │
SSG     ● ──────► 生成静态 HTML ────────► CDN 直接返回 ──────────► ▲ 极快
                │                        │                        │
ISR     ● ──────► 生成静态 HTML ────────► CDN 返回 + 后台更新 ───► ▲ 快
                │                        │                        │
SSR             │               ────────► 服务端渲染返回 ────────► ▲ 实时
                │                        │                        │
CSR             │                        │          ─────────────► ▼ 需加载 JS
                │                        │                        │
\`\`\`

---

## 二、React Server Components（RSC）

### 2.1 什么是 RSC

**React Server Components（RSC）是 React 18+ 引入的一种新型组件范式**，组件默认在服务端运行，输出一种特殊的序列化格式（RSC Payload）而非传统 HTML。

RSC 是理解 Next.js App Router 整个渲染体系的**核心概念**——它是 App Router 区别于 Page Router 的根本原因。

\`\`\`typescript
// 传统认知误区：
// ❌ "RSC = SSR" —— 完全错误
// ❌ "RSC 就是服务端渲染" —— 不是一回事
// ✅ "RSC 是一种在服务端运行的 React 组件，输出的是组件树描述（RSC Payload），而非 HTML"

// SSR：React 组件 → HTML 字符串（传统服务端渲染）
// RSC：React 组件 → RSC Payload（JSON-like 的虚拟 DOM 描述）
\`\`\`

### 2.2 RSC Payload —— 服务端组件的输出

RSC 在服务端运行后，输出的不是 HTML，而是一种称为 **RSC Payload** 的特殊数据结构。

\`\`\`typescript
// RSC Payload 的结构（简化示意）
// 它是一个压缩的、可流式传输的数据格式，包含：
// 1. 服务端组件的渲染结果（虚拟 DOM 树描述）
// 2. 客户端组件的"占位符"（"这里放一个客户端组件"的标记）
// 3. 从服务端传递到客户端组件的 props
// 4. 引用的 JavaScript 文件地址

// 伪代码示意 RSC Payload：
{
  // 服务端已渲染的内容（直接可用）
  html: '<header><h1>欢迎回来，小明</h1></header>',
  
  // 客户端组件的占位标记
  placeholders: [
    { id: 'c1', module: '/components/LikeButton.js', props: { postId: '123' } },
    { id: 'c2', module: '/components/CommentForm.js', props: {} },
  ],
  
  // Suspense 边界
  suspense: [
    { id: 's1', fallback: '<div>加载中...</div>' },
  ],
}
\`\`\`

**RSC Payload vs HTML 的关键区别：**

| 维度 | SSR（HTML） | RSC Payload |
|------|------------|-------------|
| **格式** | HTML 字符串 | 序列化数据结构 |
| **客户端恢复** | Hydration（水合） | 直接引用，无需水合 |
| **流式传输** | ❌ 不支持 | ✅ 原生支持 |
| **客户端组件** | 需完整 JS Bundle | 仅引用模块路径 |
| **状态保持** | 水合后恢复 | 天然保持 |

### 2.3 RSC 的核心价值

\`\`\`typescript
// 1. 零客户端 JS 体积
// 服务端组件渲染的内容不会打包到客户端的 JS Bundle 中

// ❌ 传统做法（所有组件都发到客户端）：
import MarkdownRenderer from 'react-markdown';
import SyntaxHighlighter from 'react-syntax-highlighter';

// ✅ RSC 做法（仅在服务端运行，客户端零开销）：
// app/blog/[slug]/page.tsx — 这是 Server Component（默认）
import MarkdownRenderer from 'react-markdown';    // 不进入客户端 Bundle
import SyntaxHighlighter from 'react-syntax-highlighter'; // 不进入客户端 Bundle

export default async function BlogPost({ params }: { params: { slug: string } }) {
  const content = await getContent(params.slug);
  return <MarkdownRenderer content={content} />;  // 服务端渲染成 HTML，客户端看不到这些 import
}

// 2. 直接访问后端资源
export default async function Page() {
  const data = await db.query('SELECT * FROM users'); // 直接查数据库
  const file = await fs.readFile('data.json', 'utf-8'); // 直接读文件系统
  return <div>{data}</div>;
}

// 3. 自动代码分割
// 服务端组件天然按组件粒度分割，无需 React.lazy()
\`\`\`

### 2.4 RSC 与 SSR 的协同

**RSC 和 SSR 不是替代关系，而是协同关系**。在 Next.js App Router 中，两者配合工作的流程：

\`\`\`
请求进入
    │
    ▼
┌─────────────────────────────────────────────────────────┐
│ ① React Server Components（RSC）阶段                      │
│    ├── 运行服务端组件（async/await 获取数据）                │
│    └── 输出 RSC Payload（描述组件树的结构数据）              │
└─────────────────────────────────────────────────────────┘
    │
    ▼
┌─────────────────────────────────────────────────────────┐
│ ② React Server Rendering（SSR）阶段                      │
│    ├── 读取 RSC Payload                                  │
│    └── 将 RSC Payload 渲染为 HTML（首次请求优化）           │
└─────────────────────────────────────────────────────────┘
    │
    ▼
┌─────────────────────────────────────────────────────────┐
│ ③ 浏览器接收                                            │
│    ├── 接收 HTML（立即显示内容）                           │
│    └── 接收 RSC Payload（客户端 Recovery/水合）            │
└─────────────────────────────────────────────────────────┘
\`\`\`

\`\`\`typescript
// 关键理解：
// - RSC：解决的是"减少客户端 JS 体积"和"直接访问后端"的问题
// - SSR：解决的是"首屏 HTML"的问题（让爬虫和用户立即看到内容）
// - 两者结合：既减少 JS 体积，又有完整的首屏 HTML

// Next.js App Router 的渲染管线：
// 服务端组件（RSC）→ RSC Payload → SSR 生成 HTML → 发送到客户端
//                                                     →
//                                            客户端接收 HTML（首屏）
//                                            客户端接收 RSC Payload（恢复交互）
\`\`\`

> **面试加分**：RSC 是 React 团队推动的范式变革——它从根本上改变了"组件一定在客户端运行"的假设。理解 RSC Payload 的序列化机制，可以帮助你更好地理解 Suspense 和 Streaming 的工作方式。

---

## 三、服务端组件与客户端组件

### 3.1 核心对比

| 维度 | 服务端组件（默认） | 客户端组件（'use client'） |
|------|------------------|------------------------|
| **声明方式** | 无需声明（默认） | 文件顶部 \`'use client'\` |
| **渲染环境** | 服务端 | 客户端（浏览器） |
| **数据获取** | 直接 \`async/await\` | useEffect / SWR / TanStack Query |
| **React Hooks** | ❌ 不可用 | ✅ 全部可用 |
| **事件处理** | ❌ 不可用 | ✅ onClick / onSubmit 等 |
| **状态管理** | ❌ 不可用 | ✅ useState / useReducer |
| **副作用** | ❌ 不可用 | ✅ useEffect / useLayoutEffect |
| **浏览器 API** | ❌ 不可用 | ✅ window / document / localStorage |
| **客户端 JS 体积** | ✅ 零 | ❌ 包含所有依赖 |
| **数据库/文件系统** | ✅ 直接访问 | ❌ 必须通过 API |

### 3.2 组件树的分界

\`\`\`tsx
// 理解"分界"（Boundary）是关键——
// 'use client' 定义了一个分界线，分界线之下的所有组件都是客户端组件

// app/page.tsx — Server Component（默认）
export default async function HomePage() {
  const posts = await getPosts(); // 服务端获取数据

  return (
    <div>
      <h1>博客站点</h1>
      {posts.map(post => (
        <PostCard key={post.id} post={post} />
      ))}
      <LikeButton /> {/* ← 这是客户端组件 */}
    </div>
  );
}
\`\`\`

\`\`\`tsx
// components/LikeButton.tsx — Client Component
'use client';

import { useState } from 'react';

export default function LikeButton() {
  const [liked, setLiked] = useState(false);
  
  return (
    <button onClick={() => setLiked(!liked)}>
      {liked ? '❤️' : '🤍'}
    </button>
  );
}
\`\`\`

\`\`\`
渲染分界图：

ServerComponent（page.tsx — 服务端）
│
├── ServerChild（自动继承服务端）
│   └── ServerGrandChild
│
├── ClientComponent（'use client' 分界） ← 自此以下全在客户端
│   ├── ClientChild（自动客户端）
│   │   └── ClientGrandChild
│   └── ClientChild2
│
└── ServerChild2（仍在服务端）
\`\`\`

### 3.3 服务端组件向客户端组件传递 props

服务端组件可以将数据作为 props 传给客户端组件，这是串联两端的主要桥梁：

\`\`\`tsx
// 服务端组件（获取数据）→ 客户端组件（渲染交互）
// app/page.tsx — Server Component
export default async function Page() {
  // 服务端获取数据
  const products = await getProducts();
  const user = await getCurrentUser();

  return (
    <div>
      {/* 数据通过 props 传递给客户端组件 */}
      <ProductList 
        products={products}      // ✅ 可序列化的数据才能传递
        userName={user.name}     // ✅ 字符串没问题
        onBuy={handleBuy}        // ❌ 函数不能从服务端传到客户端
      />
    </div>
  );
}
\`\`\`

\`\`\`tsx
'use client';
// components/ProductList.tsx — Client Component

export default function ProductList({ 
  products, 
  userName 
}: { 
  products: Product[]; 
  userName: string;
}) {
  const [cart, setCart] = useState<string[]>([]);

  return (
    <div>
      <p>欢迎，{userName}</p> {/* 使用服务端传来的数据 */}
      {products.map(p => (
        <div key={p.id}>
          <span>{p.name}</span>
          <button onClick={() => setCart([...cart, p.id])}>
            加入购物车
          </button>
        </div>
      ))}
    </div>
  );
}
\`\`\`

**序列化限制——从服务端传到客户端的数据必须是可序列化的：**

\`\`\`typescript
// ✅ 可以传递：
// - string, number, boolean, null, undefined
// - 普通对象、数组
// - Date（会被序列化为字符串）
// - Map, Set, BigInt（支持有限）

// ❌ 不能传递：
// - Function
// - Class 实例
// - Symbol
// - React 组件（不能传组件本身作为值）
// - 循环引用的对象
\`\`\`

### 3.4 'use client' 的放置策略

\`\`\`typescript
// 策略 1：尽可能靠下 —— 只在叶子组件使用 'use client'

// ✅ 推荐：只有需要交互的按钮才是客户端组件
// app/products/page.tsx — Server Component
// components/AddToCartButton.tsx — Client Component

// ❌ 不推荐：整个页面标记为客户端组件
// 'use client'  ← 只为了用 onClick 就把整个页面变成客户端组件？
// 那会失去 RSC 的所有优势！

// 策略 2：服务端组件负责数据获取和布局，客户端组件负责交互
//
// 服务端组件：page.tsx — 获取数据、布局、SEO
// └── 客户端组件：InteractiveSection — 用户交互、状态管理
//     └── 客户端组件：Button — 事件处理
//
// 策略 3：用"包裹模式"将客户端组件封装为独立文件
// components/
// ├── wrapper/
// │   ├── ClientButton.tsx    ← 'use client'
// │   └── ClientSlider.tsx    ← 'use client'
// └── page/
//     ├── HeroSection.tsx     ← Server Component（引用上面的 wrapper）
//     └── ProductGrid.tsx     ← Server Component
\`\`\`

### 3.5 Server-Only 与 Client-Only 的注意事项

\`\`\`typescript
// 服务端组件不能用的（运行时限制）：
import { useState } from 'react';               // ❌
import { useEffect } from 'react';              // ❌
import { useContext } from 'react';             // ❌
import { useRouter } from 'next/navigation';     // ❌
import { usePathname } from 'next/navigation';   // ❌

// 客户端组件不能用的（打包限制）：
import { readFileSync } from 'fs';              // ❌ 浏览器无 fs
import { db } from '@/lib/db';                   // ❌ 客户端无数据库
import { headers } from 'next/headers';          // ❌ 客户端无 headers
import { revalidatePath } from 'next/cache';     // ❌ 客户端无缓存控制
\`\`\`

> **面试加分**：面试中常问"服务端组件能不能用 useContext"——答案是**部分场景不能**。React Context 依赖于组件树在客户端运行时提供，而服务端组件不会在客户端运行。但如果 context 是纯服务端的（如 Server Context），理论上可以，不过 React 目前没有正式支持。

---

## 四、Suspense 与 Streaming

### 4.1 Suspense 基础

Suspense 是 React 18+ 提供的**声明式加载状态处理机制**。在 App Router 中，它被深度集成到路由系统中。

\`\`\`tsx
// 基础用法：用 Suspense 包裹异步组件
import { Suspense } from 'react';

export default function DashboardPage() {
  return (
    <div>
      <h1>控制台</h1>
      
      {/* 在 UserProfile 加载完成前，显示 LoadingSkeleton */}
      <Suspense fallback={<LoadingSkeleton />}>
        <UserProfile />      {/* 这是一个 async 服务端组件 */}
      </Suspense>
      
      {/* 多个 Suspense 边界彼此独立 */}
      <Suspense fallback={<CardSkeleton />}>
        <RecentOrders />
      </Suspense>
    </div>
  );
}

// UserProfile 是一个 async 服务端组件
async function UserProfile() {
  const user = await fetch('https://api.example.com/user').then(res => res.json());
  // 这个 await 会触发 Suspense 边界展示 fallback
  return <div>{user.name} 的档案</div>;
}
\`\`\`

**Suspense 的渲染流程：**

\`\`\`
页面加载
    │
    ▼
┌─────────────────────────────────────────┐
│ layout.tsx 渲染完毕                      │
├─────────────────────────────────────────┤
│ loading.tsx（页面级 Suspense fallback）   │
│  ┌──────────────────────────────────┐   │
│  │ <Suspense fallback={骨架屏}>      │   │
│  │   ┌────────────────────────┐    │   │
│  │   │ UserProfile（loading）   │    │   │
│  │   └────────────────────────┘    │   │
│  │ </Suspense>                     │   │
│  │                                  │   │
│  │ <Suspense fallback={骨架屏}>      │   │
│  │   ┌────────────────────────┐    │   │
│  │   │ RecentOrders（loading）  │    │   │
│  │   └────────────────────────┘    │   │
│  │ </Suspense>                     │   │
│  └──────────────────────────────────┘   │
└─────────────────────────────────────────┘

UserProfile 数据就绪 →
    │
    ▼
┌─────────────────────────────────────────┐
│ UserProfile 内容替换骨架屏                │
│ RecentOrders 仍在加载（继续显示骨架屏）    │
└─────────────────────────────────────────┘

RecentOrders 数据就绪 →
    │
    ▼
┌─────────────────────────────────────────┐
│ 所有组件加载完毕                          │
└─────────────────────────────────────────┘
\`\`\`

### 4.2 loading.tsx —— 路由级的 Suspense

\`loading.tsx\` 是 App Router 对 Suspense 的**路由级封装**，它会自动包裹当前层级的 \`page.tsx\` 在一个 Suspense 边界中。

\`\`\`tsx
// app/dashboard/loading.tsx
// 自动成为 app/dashboard/page.tsx 的 Suspense fallback

export default function DashboardLoading() {
  return (
    <div className="animate-pulse">
      <div className="h-8 bg-gray-200 rounded w-1/3 mb-4" />
      <div className="h-32 bg-gray-200 rounded mb-2" />
      <div className="h-32 bg-gray-200 rounded mb-2" />
    </div>
  );
}
\`\`\`

**loading.tsx 的限制：**

\`\`\`typescript
// loading.tsx 覆盖的是整个 page.tsx
// 如果页面中有多个独立数据源，loading.tsx 会让所有内容一起等待
// 解决方案：在 page.tsx 中使用多个 Suspense 边界实现"渐进式加载"

// ✅ 推荐：在 page.tsx 中精细控制
export default function Page() {
  return (
    <div>
      <h1>页面标题（立即显示）</h1>
      
      <Suspense fallback={<ProfileSkeleton />}>
        <SlowProfile />
      </Suspense>
      
      <Suspense fallback={<ListSkeleton />}>
        <SlowList />
      </Suspense>
    </div>
  );
}

// ❌ loading.tsx 只能整体 fallback
// app/dashboard/loading.tsx — 整个页面替换为骨架
\`\`\`

### 4.3 Streaming —— 流式传输

**Streaming（流式传输）** 是 Suspense 在传输层的延伸。服务端**边渲染边发送**，浏览器**边接收边显示**，无需等待所有数据就绪。

\`\`\`typescript
// 传统 SSR：一次性返回（所有数据就绪才发送）
// 请求 → 等 A 数据 → 等 B 数据 → 等 C 数据 → 完整 HTML → 浏览器显示

// Streaming SSR：流式返回（谁先就绪谁先发送）
// 请求 → A 就绪 → 发送 A → B 就绪 → 发送 B → C 就绪 → 发送 C
//         浏览器立即显示 A → 追加 B → 追加 C
\`\`\`

**Streaming 在 Next.js 中的实现：**

\`\`\`tsx
// app/dashboard/page.tsx
// Suspense 边界天然成为流式传输的"块"

import { Suspense } from 'react';

export default function DashboardPage() {
  return (
    <div>
      {/* 这部分不是 Suspense → 先发送（阻塞内容） */}
      <h1>控制台</h1>
      <nav>导航栏</nav>
      
      {/* 每个 Suspense 块独立流式传输 */}
      <Suspense fallback={<div>用户信息加载中...</div>}>
        <UserProfile />     {/* 流式块 1 */}
      </Suspense>
      
      <Suspense fallback={<div>订单加载中...</div>}>
        <RecentOrders />    {/* 流式块 2 */}
      </Suspense>
      
      <Suspense fallback={<div>推荐加载中...</div>}>
        <Recommendations /> {/* 流式块 3 */}
      </Suspense>
    </div>
  );
}
\`\`\`

**Streaming 的视觉呈现效果：**

\`\`\`
时间线 →
─────┬─────┬─────┬─────┬─────┬─────┬─────┬─────┬─────┬─────┬─────┬─────
     │     │     │     │     │     │     │     │     │     │     │
     │     │     │     │     │     │     │     │     │     │     │
   [导航栏]                                                     T=0.1s
   [用户骨架]  [订单骨架]  [推荐骨架]                               T=0.1s
     │     │     │     │     │     │     │     │     │     │     │
   [用户信息  │     │     │     │     │     │     │     │     │  T=0.5s
   👤 张三]    │     │     │     │     │     │     │     │     │
     │     │     │     │     │     │     │     │     │     │     │
   [用户信息] [订单列表  │     │     │     │     │     │     │  T=0.8s
              📦 订单1]  │     │     │     │     │     │     │
     │     │     │     │     │     │     │     │     │     │     │
   [用户信息] [订单列表] [推荐内容  │     │     │     │     │  T=1.2s
                         🎯 推荐A]  │     │     │     │     │
     │     │     │     │     │     │     │     │     │     │     │
   ───── 页面完整渲染完毕 ─────                                     T=1.2s
\`\`\`

### 4.4 Streaming 的优势

| 维度 | 传统 SSR | Streaming SSR |
|------|----------|---------------|
| **TTFB** | 慢（需等所有数据就绪） | 快（第一时间发送非 Suspense 内容） |
| **FCP** | 中等 | 快（尽早看到部分内容） |
| **LCP** | 慢（最慢数据决定） | 快（各自独立，逐个呈现） |
| **用户体验** | 白屏 → 完整页面 | 渐进呈现 → 感觉更快 |
| **服务端资源** | 高（一次性计算） | 中等（逐步释放） |

\`\`\`typescript
// Next.js 中 Streaming 的配置
// 默认在 App Router 中已启用

// next.config.ts — 可选的 Streaming 相关配置
const nextConfig = {
  // Streaming 默认开启（无需额外配置）
  // 以下是一些可能相关的性能选项
  experimental: {
    // ... 大部分 streaming 相关选项已在 v16 默认
  },
};

module.exports = nextConfig;
\`\`\`

> **面试加分**：Streaming 的实现依赖于 React 18 的 \`renderToPipeableStream\`（Node.js）或 \`renderToReadableStream\`（Edge），替代了传统的 \`renderToString\`。这是 React 团队同时推进 RSC 和并发模式的结果。

---

## 五、服务端渲染策略

### 5.1 三种渲染策略

Next.js App Router 提供了三种服务端渲染策略，从性能优先到实时性优先排列：

| 策略 | 数据获取时机 | 缓存行为 | 适合场景 |
|------|-------------|---------|---------|
| **静态渲染（Static）** | 构建时（或 ISR 时） | 全缓存 | 内容型、营销页面 |
| **动态渲染（Dynamic）** | 每次请求时 | 不缓存 | 个性化、实时数据 |
| **Streaming** | 分段渲染发送 | 配合 Suspense | 复杂页面、多数据源 |

**这三种策略可以在同一个应用中混合使用**，甚至在同一个页面的不同组件中：

\`\`\`tsx
// 同一个页面中混合多种策略
export default async function Page() {
  return (
    <div>
      {/* 静态部分：构建时生成 */}
      <StaticHeader />
      
      {/* 动态部分：每次请求渲染 */}
      <Suspense fallback={<Loading />}>
        <UserSpecificContent />
      </Suspense>
      
      {/* Streaming 部分：独立流式发送 */}
      <Suspense fallback={<SlowLoading />}>
        <SlowApiComponent />
      </Suspense>
    </div>
  );
}
\`\`\`

### 5.2 静态渲染（Static Rendering）

**静态渲染是 App Router 的默认行为**。没有使用动态 API 的路由段，在构建时自动渲染为静态内容。

\`\`\`typescript
// 触发静态渲染的条件（全部满足）：
// 1. 没有使用 cookies() / headers() 等动态函数
// 2. 没有使用 searchParams 等动态数据
// 3. fetch 请求没有明确使用 cache: 'no-store'
// 4. 路由段没有声明 dynamic = 'force-dynamic'

// 静态渲染示例：
export default async function AboutPage() {
  // fetch 默认使用 force-cache（构建时请求一次）
  const team = await fetch('https://api.example.com/team').then(res => res.json());

  return (
    <div>
      <h1>关于我们</h1>
      {team.members.map(m => <MemberCard key={m.id} member={m} />)}
    </div>
  );
}
// 构建输出：● /about（静态）
\`\`\`

**静态渲染的构建输出标识：**

\`\`\`
● /about                    → SSG（手动或自动静态生成）
○ /about                    → 自动静态（无动态 API）
λ /about                    → 动态渲染（有动态 API 或 force-dynamic）
\`\`\`

### 5.3 动态渲染（Dynamic Rendering）

**动态渲染在每个请求时执行**，返回最新数据。

\`\`\`typescript
// 触发动态渲染的方式：

// 方式 1：使用动态 API
export default async function Page() {
  const cookieStore = await cookies();      // → 动态
  // 或
  const headersList = await headers();       // → 动态
  // 或
  const { searchParams } = await params;     // → 动态（在动态路由中使用 params）
  
  return <div>动态内容</div>;
}

// 方式 2：fetch 使用 no-store
export default async function Page() {
  const data = await fetch('https://api.example.com/data', {
    cache: 'no-store',                        // → 动态
  });
  return <div>...</div>;
}

// 方式 3：fetch 使用 next: { revalidate: 0 }
export default async function Page() {
  const data = await fetch('https://api.example.com/data', {
    next: { revalidate: 0 },                  // → 动态（等同于 no-store）
  });
  return <div>...</div>;
}

// 方式 4：路由段配置
export const dynamic = 'force-dynamic';
// 或
export const revalidate = 0;

// 方式 5：使用 unstable_noStore
import { unstable_noStore as noStore } from 'next/cache';

export default async function Page() {
  noStore();                                   // → 退出静态缓存
  const data = await fetch('https://api.example.com/data');
  return <div>...</div>;
}
\`\`\`

**动态渲染的"动态传播"：**

\`\`\`typescript
// 关键理解：任何一个动态 API 的使用，会使其上游所有组件变成动态渲染
// 但不会影响兄弟组件

// app/layout.tsx — 默认静态
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html><body>{children}</body></html>;
}

// app/page.tsx — 动态（因为有 dynamic = 'force-dynamic'）
export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const data = await getLatestData(); // 每次请求都拉取最新数据
  return <div>{data}</div>;
}

// 根 layout 仍然是静态的！
// 只有 page.tsx 及其子树是动态渲染
// ↓ 动态向子树方向传播，不向父级传播
\`\`\`

### 5.4 Partial Prerendering（PPR）—— 部分预渲染

PPR 是 Next.js 正在实验的功能，**允许在一个页面上同时存在静态内容和动态内容**，将静态部分在构建时预渲染，动态部分在请求时实时渲染。

\`\`\`tsx
// PPR（实验性）—— 同一个页面的静态 + 动态组合

// next.config.ts
const nextConfig = {
  experimental: {
    ppr: true, // 启用 PPR
  },
};

// app/product-page/page.tsx
export default async function ProductPage() {
  return (
    <div>
      {/* 静态外壳：在构建时预渲染 */}
      <header>
        <nav>主导航</nav>
      </header>
      
      {/* Suspense 边界内的动态内容：请求时渲染 */}
      <Suspense fallback={<ProductSkeleton />}>
        <ProductGrid />  {/* 动态 */}
      </Suspense>
      
      {/* 静态页脚 */}
      <footer>
        © 2024 公司信息
      </footer>
    </div>
  );
}
\`\`\`

\`\`\`typescript
// PPR 的工作原理：
// 1. 构建时：渲染所有非 Suspense 包裹的内容（静态外壳）
// 2. 请求时：Streaming 渲染 Suspense 内的动态内容
// 3. 最终呈现：静态外壳 + 动态内容流式填充

// 可以理解为 PPR = SSG（静态外壳）+ Streaming（动态填充）
\`\`\`

> **面试加分**：PPR（部分预渲染）是 Next.js 渲染策略的最终形态——它消除了"全静态"或"全动态"的二元选择，让开发者可以精确控制页面的哪些部分预渲染、哪些部分实时更新。目前（v16）仍是实验性功能，但代表了前端渲染的未来方向。

---

## 六、组件渲染原理

### 6.1 App Router 的整体渲染流程

\`\`\`
浏览器请求 /
    │
    ▼
┌─────────────────────────────────────────────────────────────────┐
│ ① 服务端接收请求                                                   │
│    ├── 中间件（middleware.ts）拦截处理                               │
│    └── 匹配路由（app/page.tsx）                                    │
└─────────────────────────────────────────────────────────────────┘
    │
    ▼
┌─────────────────────────────────────────────────────────────────┐
│ ② RSC 阶段（React Server Components）                            │
│    ├── 渲染根 layout.tsx（同步部分）                               │
│    ├── 遇到 Suspense 边界 → 先发 fallback                          │
│    ├── 执行 async 组件 → 等待异步数据                                │
│    ├── 数据就绪 → 恢复渲染该 Suspense 内组件                        │
│    ├── 遇到 'use client' 边界 → 标记为客户端组件占位                 │
│    └── 输出 RSC Payload（组件树 + 数据 + 客户端组件标记）             │
└─────────────────────────────────────────────────────────────────┘
    │
    ▼
┌─────────────────────────────────────────────────────────────────┐
│ ③ SSR 阶段（Server-Side Rendering）                              │
│    ├── 读取 RSC Payload                                         │
│    ├── 将服务端组件渲染为 HTML 字符串                              │
│    ├── 客户端组件位置插入占位符                                    │
│    └── 输出完整 HTML（或流式 HTML）                               │
└─────────────────────────────────────────────────────────────────┘
    │
    ▼
┌─────────────────────────────────────────────────────────────────┐
│ ④ 客户端阶段                                                    │
│    ├── 浏览器接收 HTML → 立即显示（FCP/FMP）                      │
│    ├── 下载客户端组件所需的 JS                                    │
│    ├── Hydration（水合）→ 客户端组件恢复交互                       │
│    ├── 接收 RSC Payload → 将 React 树与服务端输出对齐              │
│    └── 页面可交互（TTI）                                         │
└─────────────────────────────────────────────────────────────────┘
\`\`\`

### 6.2 客户端组件的水合（Hydration）

**水合**是客户端在初次渲染后，让静态 HTML 恢复为可交互 React 组件树的过程。

\`\`\`typescript
// 传统 SSR 水合流程：
// 1. 服务端返回完整 HTML（包含所有 UI）
// 2. React 在客户端加载
// 3. React 遍历 DOM 树，为每个节点附加事件监听器
// 4. 客户端组件树与 DOM 树对齐
// 5. 页面变得可交互

// 问题：所有组件都需要水合，即使它们没有任何交互
// 这就是 RSC 要解决的问题之一

// App Router 中的水合优化：
// 服务端组件 → 不需要水合（零 JS）
// 客户端组件 → 需要水合（加载 JS + 附加事件）
\`\`\`

**水合的性能影响：**

\`\`\`
              ┌─────────────┐
HTML 就绪 ───►│  FCP/FMP    │
              └──────┬──────┘
                     │
          下载 JS Bundle
                     │
              ┌──────▼──────┐
水合开始 ────►│  水合过程    │
              └──────┬──────┘
                     │
              ┌──────▼──────┐
水合完成 ────►│    TTI      │ ← 页面可交互
              └─────────────┘

// 水合越快，TTI 越早
// 减少客户端组件 = 减少水合负担 = 更快 TTI
\`\`\`

### 6.3 导航时的渲染（客户端导航）

App Router 的**客户端导航**与传统的 SPA 导航不同——它结合了服务端和客户端的能力：

\`\`\`
用户点击 <Link href="/blog/hello">
    │
    ▼
┌──────────────────────────────────────────────┐
│ ① 客户端判断                                  │
│    ├── RSC Payload 是否已预获取（Link 预取）    │
│    └── 是否需要请求服务端                       │
└──────────────────────────────────────────────┘
    │
    ▼
┌──────────────────────────────────────────────┐
│ ② 请求新的 RSC Payload                        │
│    ├── 向服务端发送请求（获取新的组件树描述）    │
│    └── 服务端重新运行目标页面的服务端组件        │
└──────────────────────────────────────────────┘
    │
    ▼
┌──────────────────────────────────────────────┐
│ ③ 客户端更新                                  │
│    ├── 新的 RSC Payload 到达                   │
│    ├── React 用新 Payload 更新组件树           │
│    ├── 客户端组件状态保持（如 layout 中的 state）│
│    └── DOM 高效更新（不需要重新水合）           │
└──────────────────────────────────────────────┘
\`\`\`

\`\`\`typescript
// 客户端导航的关键理解：
// - 导航时不会返回完整 HTML！而是返回 RSC Payload
// - 客户端用 RSC Payload 增量更新 React 树
// - 布局（layout）保持挂载，状态不会丢失
// - 客户端组件不会重新水合（除非它们的数据变了）

// 这种机制的优势：
// 1. ⚡ 导航快（只传输数据变化，不传完整 HTML）
// 2. 💾 客户端状态保持（导航栏的展开状态不会丢）
// 3. 🔄 服务端数据始终最新（RSC Payload 包含最新数据）
\`\`\`

### 6.4 渲染性能度量

| 指标 | 全称 | Next.js 中的表现 |
|------|------|-----------------|
| **TTFB** | Time To First Byte | 静态渲染几乎为 0（CDN），动态渲染取决于服务端 |
| **FCP** | First Contentful Paint | Streaming 模式可快速显示部分内容 |
| **LCP** | Largest Contentful Paint | 取决于最慢的数据源，Suspense 可优化 |
| **TTI** | Time To Interactive | 受客户端组件数量和 JS Bundle 大小影响 |
| **INP** | Interaction to Next Paint | 客户端组件的水合时机和事件处理 |

> **面试加分**：理解渲染管线（RSC → SSR → 客户端水合）比死记渲染策略更重要。面试中能画出这个管线图，说明对 Next.js 渲染有掌握深度。

---

## 七、最佳实践

### 7.1 组件选型决策

\`\`\`typescript
// 面对一个组件，问自己三个问题：

// Q1: 是否需要交互？（onClick, useState, useEffect）
//   ├── 是 → 客户端组件
//   └── 否 → 服务端组件

// Q2: 是否需要浏览器 API？（window, document, localStorage）
//   ├── 是 → 客户端组件
//   └── 否 → 服务端组件

// Q3: 是否需要特定 React Hooks？（useContext, useReducer 等）
//   ├── 是 → 客户端组件
//   └── 否 → 服务端组件

// 如果三个都是"否"→ 默认服务端组件 ✅
\`\`\`

### 7.2 数据获取策略

\`\`\`typescript
// 策略 1：尽可能在服务端获取数据
// ✅ 直接在服务端组件中 fetch/await
// ✅ 使用 next: { revalidate } 控制缓存
// ✅ 使用 next: { tags } 配合 revalidateTag 按需更新

// 策略 2：根据实时性要求选择渲染策略
// ┌─────────────┬──────────────┬──────────────────┐
// │ 数据特点     │ 推荐策略      │ 示例              │
// ├─────────────┼──────────────┼──────────────────┤
// │ 极少变化     │ SSG          │ 公司介绍、法律页面 │
// │ 定期变化     │ ISR          │ 博客、商品目录     │
// │ 用户相关     │ SSR / 动态    │ 个人资料、订单     │
// │ 高度实时     │ 客户端获取    │ 股票行情、聊天     │
// └─────────────┴──────────────┴──────────────────┘

// 策略 3：并行请求，串行渲染
export default async function Page() {
  // 并行发起请求（同时开始）
  const [user, posts, notifications] = await Promise.all([
    fetch('/api/user').then(r => r.json()),
    fetch('/api/posts').then(r => r.json()),
    fetch('/api/notifications').then(r => r.json()),
  ]);
  
  return <Dashboard user={user} posts={posts} notifications={notifications} />;
}
\`\`\`

### 7.3 合理使用 Suspense

\`\`\`typescript
// ✅ 推荐：精细控制 Suspense 粒度
export default function Page() {
  return (
    <div>
      <header>固定的导航标题</header>
      
      {/* 慢数据 1 */}
      <Suspense fallback={<SkeletonA />}>
        <SlowComponentA />
      </Suspense>
      
      {/* 慢数据 2 — 不相互阻塞 */}
      <Suspense fallback={<SkeletonB />}>
        <SlowComponentB />
      </Suspense>
    </div>
  );
}

// ❌ 避免：所有数据放在一个 async 组件中
export default async function Page() {
  // 方案 A 不好：必须等三个都完成才能显示任何内容
  const a = await slowA(); // 2s
  const b = await slowB(); // 1s
  const c = await slowC(); // 3s
  // 总计等待：2 + 1 + 3 = 6s
  return <div>{a}{b}{c}</div>;
}
\`\`\`

### 7.4 'use client' 最小化原则

\`\`\`typescript
// ✅ 推荐：交互逻辑抽离到最小的客户端组件

// app/products/page.tsx — 服务端组件（负责数据和布局）
export default async function ProductsPage() {
  const products = await getProducts();
  return (
    <div>
      <h1>所有商品</h1>
      <ProductGrid>
        {products.map(p => (
          <ProductCard key={p.id} product={p}>
            <AddToCartButton productId={p.id} /> {/* ← 只有这个是客户端组件 */}
          </ProductCard>
        ))}
      </ProductGrid>
    </div>
  );
}

// components/AddToCartButton.tsx
'use client';
export function AddToCartButton({ productId }: { productId: string }) {
  const [added, setAdded] = useState(false);
  return (
    <button onClick={() => setAdded(true)} disabled={added}>
      {added ? '已加入' : '加入购物车'}
    </button>
  );
}

// ❌ 不推荐：整个页面变成客户端组件
// 'use client'; ← 为了一个小小的按钮就把整个页面客户端化
// export default function ProductsPage() { ... }
\`\`\`

### 7.5 缓存策略选择

\`\`\`typescript
// 按"数据变化频率"选择缓存策略：

// 1. 几乎不变 → 默认静态
export default async function Page() {
  const data = await fetch(url); // 默认 force-cache
  return <div>{data}</div>;
}

// 2. 定期更新 → ISR（revalidate）
export default async function Page() {
  const data = await fetch(url, {
    next: { revalidate: 3600 }, // 每小时更新一次
  });
  return <div>{data}</div>;
}

// 3. 每次请求都最新 → no-store
export default async function Page() {
  const data = await fetch(url, {
    cache: 'no-store',
  });
  return <div>{data}</div>;
}

// 4. 按需更新 → ISR + revalidateTag
export default async function Page() {
  const data = await fetch(url, {
    next: { tags: ['my-data'] },
  });
  return <div>{data}</div>;
}
// 在 Server Action 中：revalidateTag('my-data')
\`\`\`

### 7.6 避免的反模式

\`\`\`typescript
// ❌ 反模式 1：服务端组件中导入客户端 Hook
// app/page.tsx
// import { useRouter } from 'next/navigation'; // ❌ 服务端组件不能使用
// export default function Page() {
//   const router = useRouter(); // 会报错
//   return <div>...</div>;
// }

// ✅ 正确：将需要客户端 Hook 的逻辑抽到客户端组件中

// ❌ 反模式 2：客户端组件做服务端该做的事
// 'use client';
// import { useEffect, useState } from 'react';
// export default function Page() {
//   const [data, setData] = useState(null);
//   useEffect(() => {
//     fetch('/api/data').then(r => r.json()).then(setData);
//   }, []);
//   // 这就是 CSR——失去了 RSC 的所有好处
// }

// ✅ 正确：用服务端组件获取数据

// ❌ 反模式 3：不必要的 'use client' 传播
// 一个父组件标记了 'use client'，所有子组件都变成客户端

// ✅ 正确：只在叶子上用 'use client'

// ❌ 反模式 4：忽略 Suspense 的流式传输能力
// export default async function Page() {
//   const [slow, fast] = await Promise.all([slowData(), fastData()]);
//   // 页面要等两个都完成
//   return <div>{slow}{fast}</div>;
// }

// ✅ 正确：用 Suspense 让快数据先展示
\`\`\`

---

## 八、面试要点

### 8.1 高频问题层级

| 层级 | 问题 | 期望 |
|------|------|------|
| 入门 | CSR/SSR/SSG/ISR 的区别？服务端组件和客户端组件的区别？Suspense 的作用？ | 基本概念清晰 |
| 中等 | RSC Payload 是什么？Streaming 如何实现？loading.tsx 的工作原理？ | 理解渲染机制 |
| 进阶 | SSR 和 RSC 的协同关系？客户端导航时的渲染流程？缓存策略如何选择？ | 掌握渲染管线 |
| 深入 | PPR 的原理和意义？水合的性能影响？RSC 序列化限制的原因？ | 底层机制理解 |

### 8.2 合格 vs 优秀

**合格回答：**
- 能说出 CSR/SSR/SSG/ISR 的基本区别
- 知道服务端组件默认，客户端组件需要 \`'use client'\`
- 了解 Suspense 可以显示加载状态
- 知道静态渲染和动态渲染的概念
- 会用 \`revalidate\` 做 ISR

**优秀回答：**
- 能清晰说明 RSC Payload 与 HTML 的区别，以及 RSC 与 SSR 的协同关系
- 理解 Streaming 的"边渲染边发送"机制以及 Suspense 边界的粒度控制
- 能解释客户端导航时，传输的是 RSC Payload（而非 HTML）的增量更新机制
- 知道动态渲染的"动态传播"方向（向子树，不向父级）
- 理解水合的性能代价，以及为什么 RSC 能减少水合负担
- 能结合业务场景选择渲染策略（SSG vs ISR vs SSR vs CSR）
- 理解 PPR 作为未来方向，以及它解决了什么问题

### 8.3 常见追问

1. **SSR 和 RSC 有什么区别？** SSR 是服务端渲染 HTML 的技术；RSC 是服务端运行组件输出 RSC Payload 的范式。两者协同工作：RSC 输出组件树结构，SSR 将其转为 HTML 用于首屏展示。

2. **为什么 App Router 默认是静态渲染？** 因为 Next.js 假设尽可能多的内容应该是静态的（可缓存的），只有明确使用动态 API 时才退回到动态渲染。这种"默认静态，按需动态"的设计哲学最大化性能。

3. **loading.tsx 和 Suspense 的关系是什么？** loading.tsx 是 App Router 对 React Suspense 的路由级封装。它在当前层级自动用 Suspense 包裹 page.tsx，以 loading.tsx 作为 fallback。

4. **Streaming SSR 和传统 SSR 相比有什么优势？** 传统 SSR 需要等待所有数据就绪才返回完整 HTML；Streaming SSR 允许"谁先就绪谁先发送"，浏览器可以逐步渲染页面，降低感知延迟。

5. **一个页面中既有静态内容又有动态内容怎么办？** 可以用 Suspense 包裹动态部分，静态部分在构建时生成，动态部分流式传输。或者启用 PPR（实验性），精确控制哪些部分是静态外壳。

6. **如何判断一个组件应该是服务端还是客户端？** 是否需要交互、浏览器 API、React Hooks？如果都不需要，就是服务端组件。核心原则是"尽可能服务端，必要时客户端"。

7. **ISR 中 revalidate=60 是什么意思？** 表示页面最多缓存 60 秒。60 秒内的请求返回缓存，60 秒后的第一个请求触发后台重新生成，用户可能看到旧数据（stale-while-revalidate），下次请求得到新内容。

8. **客户端导航时，服务端组件会重新执行吗？** 会的。导航到新路由时，服务端会重新执行该路由的服务端组件，生成新的 RSC Payload，客户端用新 Payload 更新组件树。

9. **RSC 和 SSR 都需要服务端运行组件，有什么不同？** SSR 为了生成 HTML（用于首屏展示和 SEO）；RSC 为了生成组件树描述（用于客户端恢复 React 树）。两者是不同层面的技术：SSR 是渲染策略，RSC 是组件范式。

10. **什么是水合，为什么它重要？** 水合是客户端让静态 HTML 恢复交互能力的过程。水合越重，TTI 越晚。RSC 的零 JS 客户端体积本质上是"减少需要水合的组件数量"。

---

## 九、扩展延伸

### 相关话题

- **[Next.js App Router 完全指南：路由篇](nextjs-app-router.md)** — 本系列第 1 篇，涵盖路由体系、特殊文件、平行路由等
- **Next.js 数据获取与缓存篇** — 本系列第 3 篇（待更新），深入数据获取、Server Actions、缓存策略
- **[React 源码核心（Fiber、并发模式）](../React/react-core-source.md)** — 理解 React 18 的并发渲染是理解 Suspense 和 Streaming 的基础
- **[shadcn/ui 使用指南](../React/shadcn-ui-guide.md)** — Next.js + shadcn/ui 的工程实践

### 延伸思考

- **RSC 与 SEO**：RSC Payload 本身对爬虫不可见，但配合 SSR 可以生成完整 HTML 供爬虫使用。Google 已经从 2024 年开始支持 JavaScript 渲染的页面索引，但确保服务端渲染完整 HTML 仍是更可靠的 SEO 策略。

- **ISR 的适用边界**：ISR 适用于内容更新不那么频繁的场景（几分钟到几小时）。如果数据需要秒级实时性（如库存、价格频繁变动），ISR 的 stale-while-revalidate 模型可能不够——这时应该用 SSR 或客户端实时获取。

- **Streaming 与 Web 标准**：Streaming 的核心是 HTTP 的 Transfer-Encoding: chunked 或 Fetch API 的 ReadableStream。Next.js 的 Streaming SSR 在底层使用 React 的 \`renderToPipeableStream\`（Node.js）或 \`renderToReadableStream\`（Edge Runtime）。

- **渲染策略的选择权衡**：没有"银弹"渲染策略。选择时需要考虑：数据实时性要求、流量规模、服务端成本、开发复杂度、SEO 需求。一个实际项目通常是多种策略的组合。

- **水合的演进方向**：React 团队正在研究"选择性水合"（Selective Hydration）和"部分水合"（Partial Hydration），进一步减少水合性能开销。RSC + Streaming + 选择性水合是 React 19/20 的重要方向。

- **与其它框架的对比**：Astro 的岛屿架构（Islands Architecture）和 RSC 有相似的理念——减少客户端 JS。不同在于 Astro 默认零 JS，只有明确标记的交互组件才有 JS；RSC 通过服务端/客户端组件的分界实现类似效果。Qwik 的"可恢复性"（Resumability）则更进一步，完全不需要水合。
`;export{n as default};
