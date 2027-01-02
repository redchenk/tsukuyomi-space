# 月读空间 - API 接口文档

## 基础信息

**基础 URL:** `http://localhost:3000/api`（开发环境）

浏览器登录成功后使用服务端设置的 HttpOnly 会话 Cookie。前端通过 `authFetch` 或 `apiFetch` 发起请求，写操作带上 `X-Requested-With: XMLHttpRequest`。站点和终端接口分别验证对应的会话。

下文中的 Bearer 请求头仅适用于已持有对应作用域令牌的客户端。
```
Authorization: Bearer <token>
Content-Type: application/json
```

---

## 目录

1. [公开接口](#公开接口)
2. [用户认证](#用户认证)
3. [管理员认证](#管理员认证)
   - [发送站内信](#发送站内信)
4. [文章管理](#文章管理)
5. [留言管理](#留言管理)
6. [友链管理](#友链管理)
7. [用户管理](#用户管理)
8. [系统配置](#系统配置)
9. [统计数据](#统计数据)
10. [LLM 聊天](#llm 聊天)
11. [TTS 语音](#tts 语音)

---

## 公开接口

### 健康检查

**请求:**
```http
GET /api/health
```

**响应:**
```json
{
    "status": "ok",
    "message": "Tsukuyomi Space API is running",
    "timestamp": "2026-04-01T10:00:00.000Z"
}
```

### 获取文章列表

**请求:**
```http
GET /api/articles?category=公告&page=1&limit=10
```

**参数:**
| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| category | string | 否 | 分类筛选 |
| page | number | 否 | 页码，默认 1 |
| limit | number | 否 | 每页数量，默认 100 |

**响应:**
```json
{
    "success": true,
    "data": [
        {
            "id": 1,
            "title": "欢迎来到月读空间",
            "excerpt": "跨越八千年时光，与你相遇的虚拟场域",
            "content": "...",
            "category": "公告",
            "tags": ["公告", "欢迎"],
            "author_id": "admin-001",
            "author_username": "admin",
            "publish_date": "2024-01-01",
            "read_time": "3 min",
            "view_count": 128,
            "cover_image": null,
            "created_at": "2024-01-01T00:00:00.000Z"
        }
    ],
    "pagination": {
        "page": 1,
        "limit": 10,
        "total": 50,
        "totalPages": 5
    }
}
```

### 获取单篇文章

**请求:**
```http
GET /api/articles/:id
```

**响应:**
```json
{
    "success": true,
    "data": {
        "id": 1,
        "title": "欢迎来到月读空间",
        "excerpt": "跨越八千年时光，与你相遇的虚拟场域",
        "content": "...",
        "category": "公告",
        "tags": ["公告", "欢迎"],
        "author_id": "admin-001",
        "publish_date": "2024-01-01",
        "read_time": "3 min",
        "view_count": 129,
        "cover_image": null
    }
}
```

### 获取留言列表

**请求:**
```http
GET /api/messages
```

**响应:**
```json
{
    "success": true,
    "data": [
        {
            "id": 1,
            "author": "张三",
            "content": "很喜欢这个网站！",
            "user_id": "user-uuid-123",
            "created_at": "2024-01-01T12:00:00.000Z"
        }
    ]
}
```

---

## 用户认证

### 用户注册

**请求:**
```http
POST /api/auth/register
Content-Type: application/json

{
    "username": "newuser",
    "email": "user@example.com",
    "password": "password123"
}
```

**参数:**
| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| username | string | 是 | 用户名（唯一） |
| email | string | 是 | 邮箱（唯一） |
| password | string | 是 | 密码（至少 6 位） |

**响应:**
```json
{
    "success": true,
    "message": "注册成功",
    "data": {
        "user": {
            "id": "fc350ae2-6aae-4939-aa28-f2ed24960c89",
            "username": "newuser",
            "email": "user@example.com",
            "role": "user"
        }
    }
}
```

### 通行密钥与跨设备登录

以下均使用 `POST /api/auth/`，JSON 请求体，使用当前站点的 Origin。密钥按站点独立注册，登录要求绑定邮箱。登录成功沿用现有会话，返回 428 且 `twoFactorRequired` 为真时需走 `two-factor/complete`。

- 登录后调用 `passkeys/list` 获取本站密钥及二次验证状态。向 `passkeys/enroll/options` 发送当前密码和已开启的二次验证凭据，使用返回的 options 创建可发现凭据，再向 `passkeys/enroll` 提交 flow 和 response。移除时向 `passkeys/remove` 提交 id 和相同类型的验证信息。
- `passkeys/login/options` 和 `passkeys/login` 对应认证的两个步骤。挑战有效期 180 秒，仅原浏览器可用一次。验证用户和站点后才签发会话。
- 网页调用 `device/start` 传 kind 为 qr，仅将公开 id 编入 `tsukuyomi://login/<id>`。已登录 App 用 id 调用 `device/inspect`，显示站点和核对码，用户选择后向 `device/approve` 发送 id、code 和布尔值 allow。
- App 调用 `device/start` 传 kind 为 app，私下保存 secret，展示 code。系统浏览器打开本站 `/login#app-passkey=<id>`，在认证 options 步骤输入 deviceId 和 code。此流程只确认 App 请求，不在浏览器签发会话。
- 发起端携带 id 及本地凭据（网页 Cookie 或 App 的 secret）轮询 `device/status`。approved 后通过 `device/consume` 一次性领取会话，网页先显示用户名让用户确认。放弃时调用 `device/cancel`。请求 180 秒失效。

### 用户登录

已开启二次验证的账号先收到 HTTP 428。使用同一浏览器向 `POST /api/auth/two-factor/complete` 提交 `twoFactorCode`，通过后才建立登录会话。

**请求:**
```http
POST /api/auth/login
Content-Type: application/json

{
    "username": "newuser",
    "password": "password123"
}
```

**响应:**
```json
{
    "success": true,
    "message": "登录成功",
    "data": {
        "user": {
            "id": "fc350ae2-6aae-4939-aa28-f2ed24960c89",
            "username": "newuser",
            "email": "user@example.com",
            "role": "user",
            "avatar": ""
        }
    }
}
```

### 获取当前用户信息

**请求:**
```http
GET /api/auth/me
Authorization: Bearer <token>
```

**响应:**
```json
{
    "success": true,
    "data": {
        "id": "fc350ae2-6aae-4939-aa28-f2ed24960c89",
        "username": "newuser",
        "email": "user@example.com",
        "role": "user",
        "avatar": "",
        "created_at": "2024-01-01T00:00:00.000Z"
    }
}
```

---

## 管理员认证

### 从主站进入终端

浏览器进入 `/terminal` 时调用 `POST /api/auth/terminal-session`，携带站点 Cookie 和同源写请求头。服务端校验当前登录、账号关联与角色，返回 `data.scope`、`id`、`username` 和 `role`。

- `admin` 表示可以使用终端接口。服务端设置与当前站点登录绑定的 HttpOnly、SameSite=Strict 管理 Cookie。
- `moderation` 表示仅可使用内容管理接口。站点角色不会直接授予独立管理接口权限。
- 未登录返回 401，普通用户返回 403。此入口不接受 Bearer 登录。主站和终端分别可调用 `POST /api/auth/logout` 和 `POST /api/admin/logout` 同时退出。

### 管理员登录

**请求:**
```http
POST /api/admin/login
Content-Type: application/json

{
    "username": "admin",
    "password": "<管理员密码>"
}
```

**参数:**
| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| username | string | 是 | 管理员用户名 |
| password | string | 是 | 管理员密码 |
| twoFactorCode | string | 否 | 启用二次验证时必填，可用动态码或恢复码，缺少时返回 428 |

登录成功后服务端设置主站与终端 Cookie。响应示例
```json
{
    "success": true,
    "message": "登录成功",
    "data": {
        "user": { "id": "admin-001", "username": "admin", "role": "admin" },
        "admin": {
            "id": 1,
            "username": "admin",
            "role": "super_admin"
        }
    }
}
```

---

## 发送站内信

终端超级管理员在 `/terminal?panel=site-messages` 使用以下接口。发送站内信无需配置 SMTP。

1. `GET /api/admin/site-messages/recipients?search=&role=all&page=1` 每页返回 8 名可接收的用户。可按昵称、用户名、邮箱或 ID 查找，角色可选 `all`、`user`、`admin`。
2. `POST /api/admin/site-messages/preview` 返回 `data.campaign.id`、预览内容、总人数及前 20 名收件人。标题限 120 字符，正文限 5000 字符，选填链接只能使用站内路径。可跨页勾选，按账号去重。向全部匹配用户发送时使用 `{"mode":"filtered","search":"","role":"all"}` 作为 `audience`，空检索词和全部角色会匹配所有可接收账号。每批上限 10000 人。
3. `POST /api/admin/site-messages/:id/send` 由发起预览的管理员在 10 分钟内确认。只投递已预览的内容和名单，返回 `data.total`。同一预览重复确认不会重复投递。收件账号已停用或删除时整批回滚，需重新预览。

指定用户的预览请求示例

```json
{
    "subject": "本周更新",
    "body": "新文章已发布，欢迎阅读。",
    "actionUrl": "/stage",
    "audience": { "mode": "selected", "userIds": ["user-id"] }
}
```

收件人通过 `GET /api/user/notifications?scope=system` 查看类型为 `site_message` 的通知，可使用现有未读计数和已读接口。

## 文章管理

### 获取文章列表（管理）

**请求:**
```http
GET /api/admin/articles
Authorization: Bearer <token>
```

**响应:**
```json
{
    "success": true,
    "data": [
        {
            "id": 1,
            "title": "欢迎来到月读空间",
            "category": "公告",
            "view_count": 128,
            "created_at": "2024-01-01T00:00:00.000Z"
        }
    ]
}
```

### 获取单篇文章（管理）

**请求:**
```http
GET /api/admin/articles/:id
Authorization: Bearer <token>
```

### 创建文章

**请求:**
```http
POST /api/articles
Authorization: Bearer <token>
Content-Type: application/json

{
    "title": "新文章标题",
    "excerpt": "文章摘要",
    "content": "文章内容...",
    "category": "技术",
    "tags": ["技术", "分享"],
    "read_time": "5 min",
    "cover_image": "data:image/jpeg;base64,..."
}
```

**参数:**
| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| title | string | 是 | 文章标题 |
| excerpt | string | 否 | 文章摘要 |
| content | string | 否 | 文章内容 |
| category | string | 否 | 分类（公告/传说/技术/其他） |
| tags | array | 否 | 标签数组 |
| read_time | string | 否 | 阅读时间 |
| cover_image | string | 否 | 封面图片 Base64 |

**注意:** 
- `公告` 分类仅管理员可发布
- 普通用户发布文章会自动归类为 `其他`

**响应:**
```json
{
    "success": true,
    "message": "投稿が完了しました",
    "data": {
        "id": 4,
        "title": "新文章标题",
        "excerpt": "文章摘要",
        "content": "文章内容...",
        "category": "技术",
        "tags": "[]",
        "author_id": "admin-001",
        "publish_date": "2026-04-01",
        "read_time": "5 min",
        "view_count": 0,
        "cover_image": "data:image/jpeg;base64,...",
        "created_at": "2026-04-01 10:00:00",
        "updated_at": "2026-04-01 10:00:00"
    }
}
```

### 更新文章

**请求:**
```http
PUT /api/articles/:id
Authorization: Bearer <token>
Content-Type: application/json

{
    "title": "更新后的标题",
    "excerpt": "更新后的摘要",
    "content": "更新后的内容...",
    "category": "技术",
    "tags": ["技术", "更新"],
    "read_time": "8 min",
    "cover_image": "data:image/jpeg;base64,..."
}
```

**响应:**
```json
{
    "success": true,
    "message": "文章更新成功",
    "data": {
        "id": 1,
        "title": "更新后的标题",
        "excerpt": "更新后的摘要",
        "content": "更新后的内容...",
        "category": "技术",
        "cover_image": "data:image/jpeg;base64,..."
    }
}
```

### 删除文章

**请求:**
```http
DELETE /api/admin/articles/:id
Authorization: Bearer <token>
```

**响应:**
```json
{
    "success": true,
    "message": "文章已删除"
}
```

---

## 留言管理

### 获取留言列表（管理）

**请求:**
```http
GET /api/admin/messages
Authorization: Bearer <token>
```

**响应:**
```json
{
    "success": true,
    "data": [
        {
            "id": 1,
            "username": "张三",
            "content": "留言内容",
            "status": "pending",
            "created_at": "2024-01-01T12:00:00.000Z"
        }
    ]
}
```

### 通过留言

**请求:**
```http
POST /api/admin/messages/:id/approve
Authorization: Bearer <token>
```

**响应:**
```json
{
    "success": true,
    "message": "留言已通过"
}
```

### 删除留言

**请求:**
```http
DELETE /api/admin/messages/:id
Authorization: Bearer <token>
```

**响应:**
```json
{
    "success": true,
    "message": "留言已删除"
}
```

---

## 友链管理

### 获取友链列表

**请求:**
```http
GET /api/admin/links
Authorization: Bearer <token>
```

**响应:**
```json
{
    "success": true,
    "data": [
        {
            "id": 1,
            "name": "GitHub",
            "url": "https://github.com",
            "status": "active",
            "created_at": "2024-01-01T00:00:00.000Z"
        }
    ]
}
```

### 添加友链

**请求:**
```http
POST /api/admin/links
Authorization: Bearer <token>
Content-Type: application/json

{
    "name": "GitHub",
    "url": "https://github.com"
}
```

**响应:**
```json
{
    "success": true,
    "message": "友链已添加"
}
```

### 删除友链

**请求:**
```http
DELETE /api/admin/links/:id
Authorization: Bearer <token>
```

**响应:**
```json
{
    "success": true,
    "message": "友链已删除"
}
```

---

## 用户管理

### 获取用户列表

Terminal 使用分页接口，沿用现有管理员会话、Origin 和 CSRF 保护，不扩大权限：

```http
GET /api/admin/users?limit=8&page=1&search=旅人
```

`limit` 为 1–100，默认 8；`page` 从 1 开始，超过末页时返回末页。`search` 最多 200 字符，按昵称、登录用户名、邮箱、角色和 ID 匹配字面子串，`%`、`_` 不作为通配符。查询经过参数绑定。分页结果不读取或传输未显示的头像数据，也不返回密码字段：

```json
{
    "success": true,
    "data": {
        "items": [{ "id": "example-user", "username": "traveler", "nickname": "月下旅人", "role": "user" }],
        "pagination": { "page": 1, "limit": 8, "total": 1, "totalPages": 1 }
    }
}
```

不带分页或搜索参数时，保留下方旧数组格式兼容已有调用方；网站界面使用上方分页格式。

**请求:**
```http
GET /api/admin/users
Authorization: Bearer <token>
```

**响应:**
```json
{
    "success": true,
    "data": [
        {
            "id": "admin-001",
            "username": "admin",
            "email": "admin@tsukuyomi.space",
            "role": "admin",
            "created_at": "2024-01-01T00:00:00.000Z"
        },
        {
            "id": "fc350ae2-6aae-4939-aa28-f2ed24960c89",
            "username": "testuser",
            "email": "test@example.com",
            "role": "user",
            "created_at": "2026-04-01T10:00:00.000Z"
        }
    ]
}
```

---

## 系统配置

### 获取系统配置

**请求:**
```http
GET /api/admin/settings
Authorization: Bearer <token>
```

**响应:**
```json
{
    "success": true,
    "data": {
        "siteTitle": "月读空间",
        "siteAnnouncement": "欢迎访问月读空间",
        "sakuraEffect": true,
        "scanlineEffect": true
    }
}
```

### 保存系统配置

**请求:**
```http
POST /api/admin/settings
Authorization: Bearer <token>
Content-Type: application/json

{
    "siteTitle": "月读空间",
    "siteAnnouncement": "欢迎访问月读空间",
    "sakuraEffect": true,
    "scanlineEffect": true
}
```

**响应:**
```json
{
    "success": true,
    "message": "配置已保存"
}
```

---

## 统计数据

### 获取系统统计

**请求:**
```http
GET /api/admin/stats
Authorization: Bearer <token>
```

**响应:**
```json
{
    "success": true,
    "data": {
        "articles": 15,
        "pendingMessages": 3,
        "todayViews": 128,
        "totalViews": 5680
    }
}
```

### 获取网站统计（公开）

**请求:**
```http
GET /api/stats
```

**响应:**
```json
{
    "success": true,
    "data": {
        "articles": 15,
        "users": 5,
        "messages": 20,
        "uptime": 12345.67
    }
}
```

---

## LLM 聊天

### 发送消息

**请求:**
```http
POST /api/chat
Content-Type: application/json

{
    "message": "你好",
    "conversation": [
        {"role": "user", "content": "你好"},
        {"role": "assistant", "content": "你好呀！"}
    ],
    "apiKey": "sk-xxx",
    "apiUrl": "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
    "model": "qwen-turbo"
}
```

**参数:**
| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| message | string | 是 | 用户消息 |
| conversation | array | 否 | 对话历史 |
| apiKey | string | 否 | LLM API Key |
| apiUrl | string | 否 | LLM API 端点，仅允许 Moonshot、DeepSeek、OpenAI、阿里云百炼兼容端点 |
| model | string | 否 | 模型名称 |

**响应:**
```json
{
    "success": true,
    "data": {
        "reply": "你好呀！我是月读空间的虚拟助手～",
        "model": "qwen-turbo"
    }
}
```

**注意:**
- 未配置 `apiKey` 时返回预设回复
- 为避免服务器成为任意请求代理，`apiUrl` 会被限制为已支持的 HTTPS chat completions 端点
- 支持 Moonshot、DeepSeek、OpenAI、阿里云百炼兼容 API

---

## TTS 语音

### 文本转语音

**请求:**
```http
POST /api/tts
Content-Type: application/json

{
    "text": "你好呀！我是月读空间的虚拟助手～",
    "apiKey": "sk-xxx",
    "apiUrl": "https://api.openai.com/v1/audio/speech",
    "voice": "alloy",
    "model": "tts-1"
}
```

**参数:**
| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| text | string | 是 | 要转换的文本 |
| apiKey | string | 否 | TTS API Key |
| apiUrl | string | 否 | TTS API 端点 |
| voice | string | 否 | 语音名称，默认 "alloy" |
| model | string | 否 | 模型名称，默认 "tts-1" |

**响应:**
- 成功：返回 MP3 音频二进制数据 (`Content-Type: audio/mpeg`)
- 失败：返回 JSON 错误信息

```json
{
    "success": false,
    "message": "TTS API 未配置，请设置 TTS_API_KEY 环境变量或在请求中传入 apiKey"
}
```

**使用示例 (前端):**
```javascript
// 获取音频并播放
const response = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
        text: '你好呀！',
        apiKey: 'sk-xxx',
        voice: 'alloy'
    })
});

if (response.ok) {
    const audioBlob = await response.blob();
    const audioUrl = URL.createObjectURL(audioBlob);
    const audio = new Audio(audioUrl);
    audio.play();
}
```

**支持的服务商:**
- OpenAI TTS API
- 阿里云百炼 TTS
- 其他兼容 OpenAI 格式的 TTS 服务

**推荐语音 (OpenAI):**
- `alloy` - 中性温和
- `echo` - 男性沉稳
- `fable` - 女性温暖
- `onyx` - 男性低沉
- `nova` - 女性明亮
- `shimmer` - 女性柔和

---

## 错误响应

### 通用错误格式

```json
{
    "success": false,
    "message": "错误描述"
}
```

### 常见错误码

| HTTP 状态码 | 说明 |
|------------|------|
| 400 | 请求参数错误 |
| 401 | 未授权（未提供 Token 或 Token 无效） |
| 403 | 禁止访问（权限不足） |
| 404 | 资源不存在 |
| 500 | 服务器内部错误 |

---

首次在生产环境创建管理员账号时，通过 `ADMIN_PASSWORD` 配置密码。

**文档版本:** v2.0.0
**最后更新:** 2026-04-01
**技术支持:** redchenk

### 图库点赞与站内信

`GET /api/assets/gallery` 和 `GET /api/assets/gallery/public` 的每张公开图片包含 `like_count`、`viewer_liked`。登录状态从现有会话读取，游客的 `viewer_liked` 始终为 `false`；个性化结果不进入公共缓存。

- `GET /api/assets/gallery/:id`：读取一张公开图库图片，用于 `/gallery?image=<id>` 的通知直达预览。私有附件、非图库内容和已删除图片返回 404。
- `GET /api/assets/gallery-likes?ids=<逗号分隔的ID>`：一次读取最多 24 张公开图片的点赞计数和当前账号状态。供海外界面从原鉴权 API 获取状态，不通过公共翻译服务传递会话。
- `POST /api/assets/gallery/:id/like` 为当前账号点赞，`DELETE` 取消。两者共享每账号 60 次／10 分钟的限额，均返回 `{id, like_count, viewer_liked, changed}`。重复提交相同状态时，`changed` 为 `false`。
- 留言、文章评论和像素画分别通过 `DELETE /api/messages/:id/like` 和 `DELETE /api/pixel-art/:id/like` 取消当前账号的赞。响应包含更新后的 `like_count` 和 `viewer_liked`。重复取消返回当前状态。
- `GET /api/pixel-art/like-states?ids=1,2` 为登录用户返回最多 12 幅作品的点赞计数和个人状态，供公共翻译列表使用。

首次点赞与上传者站内信在同一 SQLite 事务内提交，任何一项失败都会回滚。通知类型为 `like`，链接直达该图片；本人点赞和没有上传者账号的站点归档图片不发信。身份与收件人均由服务端确定，忽略请求中的发帖／收件身份参数。

发布时先在线备份数据库并单独应用增量迁移 `043_create_gallery_likes`，再激活应用与两站前端。迁移仅新增带唯一键、外键和索引的点赞表，无全站数据补建，也不增加依赖。应用回滚保留该兼容表及点赞记录，避免覆盖用户在发布后产生的数据；图库文件、模型及音乐资源不随迁移修改。

### 月读聊天室

网页入口为 `/chatroom`，可通过 `?channel=studio` 等参数直达频道。游客可阅读公开消息，站内账号登录后可发言。频道历史保存于 SQLite；当前单实例 API 进程负责实时分发与在线成员去重。

- `GET /api/chatroom/live?channel=lobby` 支持 WebSocket 与 EventSource。订阅开始时返回最近 40 条消息，此后推送发言、撤回、在线成员及其他频道的活动提示。
- `GET /api/chatroom/:channel/history?before=123` 向前翻页。`POST /api/chatroom/:channel/messages` 接收纯文本 `content`、客户端生成的 UUID `requestId` 和可选的同频道消息编号 `replyTo`。重试应沿用原编号。
- 消息、回复通知和每日首次发言的 5 XP 共同提交。经验按 UTC+8 跨日重置。频道管理中的今日发言人数按真人账号去重。
- 超级管理员在 Terminal 的「官方 AI 服务 → 语言模型」维护模型与密钥。提及八千代或回复她的消息后，站点把当前频道最多七条公开发言交给官方服务。生成费用由站点承担，用户钱包扣款与预留均为零。历史回复在模型停用期间仍可阅读。

生产发布需要配套更新 `tsukuyomi-official-api` 的站内接口 `POST /internal/tsukuyomi/chatroom-reply` 和主站。该接口在原有回环服务端口上验证站点签名，复用两端已部署的 32 字节站间密钥。主站部署锁定依赖和迁移 060，并使用各级反代的 `/api/chatroom/live` 配置。八千代的派发记录保存在官方服务的 `chatroom_dispatch` 表，供核对站点调用。
