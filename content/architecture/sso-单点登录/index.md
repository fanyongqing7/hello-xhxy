### SSO 单点登录

**Q：什么是单点登录，解决什么问题？**
A：SSO（Single Sign On）让用户一次登录后访问多个相互信任的子系统，无需重复认证；配套的 SLO（Single Logout）实现一处登出全网失效。它解决的是企业内部多系统账号割裂、用户体验差、账号管理成本高的问题，核心是把认证职责集中到一个信任中心（CAS Server / OAuth2 授权服务器 / IdP），各子系统只负责校验票据与建立本地会话。
**追问：** SSO 中的"信任"具体靠什么技术手段建立？
**追问解答：** 应用把认证交给身份提供方 IdP，双方通过注册的 client_id、重定向 URI、签名密钥/证书或客户端密钥建立信任；回调时验证 state、nonce、issuer、audience、有效期及签名。SSO 不等于共享 Cookie 域，跨域登录需安全重定向和后端换 token。

**Q：CAS 协议的登录流程是怎样的？**
A：①用户访问系统 A，未登录 → 302 重定向到 CAS Server 并带上 `service` 参数；②CAS Server 发现无 Session → 展示登录页，认证成功后生成一次性 Ticket 并 302 回 `service?ticket=ST-xxx`；③系统 A 服务端用 Ticket 向 CAS Server 的后端接口（`/serviceValidate`）验证，CAS 注销该 Ticket 并返回用户信息；④系统 A 建立本地会话；⑤访问系统 B 时，CAS Server 已有会话，直接发新 Ticket，用户无感知。
**追问：** 为什么 Ticket 必须一次性且由服务端后端校验？
**追问解答：** 若登录 Ticket 可重复使用，泄露后可被重放换取多次会话；一次性消费和短 TTL 降低风险。后端与认证服务通过受信通道核验 Ticket、客户端/redirect 绑定，再建立本地会话；若只让浏览器告诉应用“验证成功”，攻击者可伪造结果。

**Q：同域和跨域 SSO 怎么实现？**
A：同域（如 `a.example.com`、`b.example.com`）可把 Cookie 的 `Domain` 设为 `.example.com`，共享登录态 Cookie，实现最简单但要求同属一个父域。跨域（不同主域）Cookie 无法共享，必须走重定向 + 票据方案（CAS/OAuth2/OIDC），并把票据校验放在服务端后端调用，前端只做跳转；要注意 `redirect_uri` 白名单校验以防开放重定向漏洞。
**追问：** 跨域 SSO 中如何防止 `redirect_uri` 被篡改？
**追问解答：** 身份提供方只接受预注册且精确匹配的重定向 URI，不允许任意子域/通配符；授权请求用 state 绑定浏览器会话、防 CSRF，授权码还配 PKCE 和短 TTL。回调后不把 token 附到任意外部 URL；开放重定向会使 code/token 流向攻击者。

**Q：SSO 和 OAuth2 是一回事吗？**
A：不是。OAuth2 是**授权**委托协议，解决"让第三方在用户授权下访问用户在某平台的资源"，核心是 `access_token`；SSO 是**认证**场景，解决"一次登录访问多系统"。实践中把 OAuth2 的授权码模式用于 SSO（拿 userinfo 作为身份），但纯 OAuth2 不提供标准身份信息与登出，因此出现了 OIDC：在 OAuth2 之上增加 `id_token`（JWT）与 `/userinfo` 端点，才是用于认证的标准方案。
**追问：** 授权码模式中为什么要有 `code` 这一步，直接用 token 不行吗？
**追问解答：** 前端重定向 URL 暴露在历史、日志、Referer 等位置；短期一次性的 code 回到客户端后，还需后端/客户端持有 PKCE verifier 等凭据去 token 端点兑换，降低 token 直接泄露与重放风险。现代公开客户端也应使用 PKCE，不能以“无 client secret”省略保护。

