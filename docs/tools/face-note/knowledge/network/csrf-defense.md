# CSRF 攻击与防御：SameSite、Token 与双重校验

CSRF（Cross-Site Request Forgery，跨站请求伪造）常和 XSS 一起被问到。两者的核心区别是：XSS 利用站点对脚本的信任执行攻击者代码，CSRF 利用浏览器对已登录 Cookie 的自动携带，诱导用户在不知情的情况下发出请求。

## 一、攻击成立的条件

1. 用户已登录目标站点，浏览器保存了有效 Cookie。
2. 攻击者能构造一个会访问目标站点的请求。
3. 目标站点仅凭 Cookie 判断身份，没有额外校验。

典型攻击页面：

```html
<!-- 攻击者站点 -->
<img src="https://bank.example.com/transfer?to=attacker&amount=10000" />
<form id="f" action="https://bank.example.com/transfer" method="POST">
  <input name="to" value="attacker" />
  <input name="amount" value="10000" />
</form>
<script>document.getElementById('f').submit();</script>
```

浏览器会自动带上 `bank.example.com` 的 Cookie，服务端无法区分这是用户主动操作还是被诱导。

## 二、常见变体

| 类型 | 说明 | 防护重点 |
| --- | --- | --- |
| GET 型 | 把敏感操作放在 GET 参数里 | 敏感操作禁止使用 GET |
| POST 型 | 自动提交隐藏表单 | CSRF Token、SameSite |
| JSON CSRF | 旧浏览器可通过表单提交 `text/plain` 伪造 JSON | 校验 Content-Type、Token |
| 登录 CSRF | 诱导用户以攻击者账号登录，后续操作被记录 | 登录流程也校验 Origin/Token |
| 点击劫持 | 用 iframe 覆盖诱导点击 | `X-Frame-Options`、CSP `frame-ancestors` |

点击劫持和 CSRF 不是同一类问题，但经常一起考：前者是「骗你点」，后者是「借你的身份发请求」。

## 三、防御手段

### 3.1 SameSite Cookie

```http
Set-Cookie: session=abc123; HttpOnly; Secure; SameSite=Lax
```

- `Strict`：跨站请求完全不携带，最安全，但从外部链接进入时会丢失登录态。
- `Lax`：默认值，跨站顶级导航的 GET 携带，POST 不携带，能挡住大部分 CSRF。
- `None`：跨站携带，必须配合 `Secure`，用于第三方嵌入场景。

SameSite 是低成本的第一道防线，但不能替代 Token：老浏览器、特殊场景、子域攻击仍需额外校验。

### 3.2 CSRF Token

服务端生成随机 Token，写入页面或 Cookie，提交时放在请求头或表单字段：

```html
<meta name="csrf-token" content="随机值" />
```

```js
fetch('/api/transfer', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]').content
  },
  body: JSON.stringify(payload)
});
```

服务端校验 Token 与当前会话是否匹配。Token 不要放在 URL 里，避免日志和 Referer 泄漏。

### 3.3 双重 Cookie 校验

服务端把 Token 同时写入 Cookie 和页面可读位置，请求时把 Cookie 值放进自定义头，服务端比较两者：

```js
// 读取非 HttpOnly 的 csrf Cookie，写入请求头
const token = document.cookie.match(/(?:^|;\s*)csrf=([^;]+)/)?.[1];
fetch('/api/action', { method: 'POST', headers: { 'X-CSRF-Token': token } });
```

攻击者可以诱导浏览器带 Cookie，但无法读取跨站 Cookie 内容，也就无法设置自定义头。注意：如果站点存在 XSS，这个方案会失效。

### 3.4 Origin / Referer 校验

对写操作校验请求来源：

```js
const origin = req.headers.origin || req.headers.referer;
if (!origin || !allowedOrigins.some((o) => origin.startsWith(o))) {
  return res.status(403).end();
}
```

`Origin` 在跨站 POST 中通常存在，`Referer` 可能被隐私策略裁剪。只作为辅助校验，不要单独依赖。

### 3.5 自定义请求头与 Content-Type

要求写接口必须是 `application/json` 并携带自定义头。简单表单无法设置自定义头，能挡住最朴素的 CSRF；但不要把它当成唯一防线。

### 3.6 敏感操作二次确认

转账、改密、删除账号等高风险操作增加验证码、密码或二次确认。安全性与体验之间按业务风险取舍。

## 四、前后端落地清单

前端：

- 所有写请求带 `X-CSRF-Token` 或双重 Cookie 头。
- 不在 GET 请求里做写操作。
- 富文本输出做转义，防止 XSS 绕过 CSRF 防护。
- 登录、改密、绑卡等流程同样校验来源。

后端：

- Cookie 设置 `HttpOnly`、`Secure`、`SameSite=Lax/Strict`。
- 校验 Token 与 Session 绑定，Token 定期轮换。
- 校验 `Origin`/`Referer`，白名单精确匹配。
- 写接口限制 `Content-Type`，拒绝 `text/plain` 伪装 JSON。
- 关键操作加验证码、风控与审计日志。

## 五、和 CORS 的关系

CORS 是浏览器的跨域读取限制，不是 CSRF 防御。简单请求即使读不到响应，请求也可能已经到达服务端并产生副作用。因此：

- 不要用「配置了 CORS 白名单」代替 CSRF 防护。
- 携带凭证的跨域请求需要服务端明确允许 `Access-Control-Allow-Credentials`，同时更要校验来源和 Token。

## 六、面试答题模板

1. 先定义：攻击者借用户已登录的 Cookie，伪造用户不知情的请求。
2. 再讲条件：有登录态、请求可被构造、服务端只认 Cookie。
3. 防御按层次说：SameSite → CSRF Token/双重 Cookie → Origin 校验 → 敏感操作二次确认。
4. 补充边界：XSS 会让 Token 方案失效；CORS 不是 CSRF 防御；GET 不应做写操作。
5. 最后落到工程：统一请求封装自动加 Token，服务端中间件统一校验，异常统一上报。
