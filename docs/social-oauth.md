# 网站第三方登录与邮箱绑定

登录页和注册页默认显示前三个可用入口。顺序为 QQ、GitHub、Google、Microsoft、LINUX DO、Cloudflare、Discord。超过三个时，点击“更多登录方式”或“更多注册方式”展开。账号安全页展示已启用的服务和当前绑定。停用某个平台后，已绑定用户仍可凭当前密码解除绑定。

## 配置应用

每个平台独立创建服务端 Web 应用。将客户端 ID 和密钥填入 API 服务的私有环境变量，分别使用表中前缀加 `_CLIENT_ID` 和 `_CLIENT_SECRET`。不要把密钥放在前端、仓库或示例文件里。完整变量名见 [环境示例](../.env.example) 和 [Docker 环境示例](../.env.docker.example)。

| 平台及文档 | 变量前缀 | 注册选项与权限 |
| --- | --- | --- |
| [Microsoft 身份平台](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) | `MICROSOFT` | 在 Microsoft Entra 的应用注册中选择 Web，支持个人 Microsoft 账号及任意组织目录。使用应用程序 ID 和客户端密钥的值。请求 `openid profile`，通过 [UserInfo](https://learn.microsoft.com/en-us/entra/identity-platform/userinfo) 读取稳定的 `sub`。 |
| [LINUX DO Connect](https://wiki.linux.do/Community/LinuxDoConnect) | `LINUXDO` | 在 [我的应用接入](https://connect.linux.do/) 申请应用。使用默认用户资料授权，按不可变的 `id` 识别账号。转发邮箱不能替代本站验证。 |
| [Cloudflare OAuth clients](https://developers.cloudflare.com/fundamentals/oauth/create-an-oauth-client/) | `CLOUDFLARE` | 在 Manage Account → OAuth clients 创建客户端。令牌认证选 `client_secret_basic`，只申请 `user-details.read`，从 [User Details](https://developers.cloudflare.com/api/user/methods/get/) 读取用户 ID。默认私有客户端限所属账号成员使用。向公众开放前，填写应用信息、验证网站域名并将客户端转为公开。 |
| [Discord OAuth2](https://docs.discord.com/developers/topics/oauth2) | `DISCORD` | 在 [Developer Portal](https://discord.com/developers/applications) 创建应用并配置 OAuth2 Redirects。只请求 `identify email`，无需 Bot 权限。只有已验证的邮箱会预填到表单。 |

### 回调白名单

在服务商控制台和 API 环境中登记相同的完整 URL。主回调放入 `<前缀>_REDIRECT_URI`，其他已登记的回调用逗号分隔放入 `<前缀>_ADDITIONAL_REDIRECT_URIS`。若某平台只允许一个回调，只配置主回调，清空附加值。要让两站各自完成当前账号绑定，需同时登记对应站点回调。

| 平台 | 国内站 | 海外站 |
| --- | --- | --- |
| Microsoft | `https://yachiyo.hk/api/auth/oauth/microsoft/callback` | `https://tsukuyomi-space.com/api/auth/oauth/microsoft/callback` |
| LINUX DO | `https://yachiyo.hk/api/auth/oauth/linuxdo/callback` | `https://tsukuyomi-space.com/api/auth/oauth/linuxdo/callback` |
| Cloudflare | `https://yachiyo.hk/api/auth/oauth/cloudflare/callback` | `https://tsukuyomi-space.com/api/auth/oauth/cloudflare/callback` |
| Discord | `https://yachiyo.hk/api/auth/oauth/discord/callback` | `https://tsukuyomi-space.com/api/auth/oauth/discord/callback` |

API 进程需要能通过 HTTPS 访问 `login.microsoftonline.com`、`graph.microsoft.com`、`connect.linux.do`、`dash.cloudflare.com`、`api.cloudflare.com` 和 `discord.com` 中对应平台的域名。两站的授权入口和回调应代理到同一账号服务，保留查询参数和 Cookie。应用环境更新后检查 `/api/settings` 中对应的 `microsoftOAuthEnabled`、`linuxdoOAuthEnabled`、`cloudflareOAuthEnabled`、`discordOAuthEnabled` 和回调来源。开关只表示客户端配置齐备，仍需用测试账号验证平台审核状态和网络连通性。

### 受限出口

默认直连。若 API 所在网络无法访问 LINUX DO 或 Discord，可为这两个平台配置独立的受限 SSH 出口。仅允许向 `connect.linux.do` 和 `discord.com` 的 443 端口转发。API 进程负责 TLS 证书校验，仅允许固定的令牌和用户资料接口。Microsoft、Cloudflare 和 Google 的传输配置保持独立。

1. 在 API 服务器生成独立的 Ed25519 密钥对，注释为 `social-oauth`。私钥由 API 用户持有，权限为 0600。用可信渠道核对出口主机的 Ed25519 指纹并保存专用 known_hosts 文件。
2. 通过 `deploy/install-google-oauth-egress.py --service social-oauth --source-ip <API 公网地址> --public-key <公钥文件>` 安装专用账号及强制命令。生产仓库的 `Configure website OAuth relay` 工作流仅允许在 main 手动运行，输入为单行公钥。它核对客户端和出口主机的指纹，拒绝覆盖不一致的已有配置。轮换时先独立核验新指纹。
3. 按 `.env.example` 填写 `SOCIAL_OAUTH_EGRESS_SSH_*`，设 `SOCIAL_OAUTH_EGRESS_MODE=ssh`。凭据和令牌只在 API 服务处理。上线前以 API 服务身份实测四个接口的 TLS 和 HTTP 响应，再启用对应登录入口。

## 账号行为与验证

- 第一次使用未关联的身份时，服务端只发放短期、绑定浏览器和平台的票据。必须通过本站发送的 `oauth_bind` 验证码，第三方返回的邮箱不能单独完成绑定。
- 已注册邮箱沿用原账号、密码及两步验证。新邮箱需要设置初始密码。后续用已关联身份登录仍会执行两步验证。手动绑定要求发起账号具有真实邮箱，整个授权期间保持同一会话身份。
- 四个新增平台均使用服务端授权码交换，并发送 PKCE S256 参数。只使用服务商固定 HTTPS 地址读取身份，授权码、令牌、API 密钥和完整上游响应不会写入账号资料。
- 使用 `node --test tests/social-oauth.test.js tests/qq-oauth-binding.test.js tests/github-oauth.test.js tests/google-oauth.test.js tests/auth-verification.test.js` 检查服务端。运行 `npm run build:web` 后使用 `npx playwright test tests/e2e/social-oauth.spec.js` 检查页面。自动测试采用模拟授权，发布前还需逐平台完成授权、收码、重登、解绑和取消授权。
- 现有平台说明见 [QQ](qq-oauth-binding.md) 和 [Google](google-oauth.md)。

本地托管的登录图标来自 [Microsoft 登录品牌资源](https://learn.microsoft.com/en-us/entra/identity-platform/howto-add-branding-in-apps)、[Dashboard Icons 的 LINUX DO 图标](https://www.dashboardicons.com/icons/linuxdo) 和 [Simple Icons](https://simpleicons.org/) 的 Cloudflare、Discord 图标。
