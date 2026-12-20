# 服务端教务会话与 Bearer 认证

Feature Name: auth-session
Spec Directory: 2026-12-20-auth-session
Updated: 2026-12-20

## Description

本设计实现 [认证重构需求](requirements.md)，把当前基于登录前 `session_id` 的接口改为两阶段会话：

1. 登录前使用短期待登录会话与 `login_id`，后端持有教务 cookie。
2. 登录成功后后端继续持有教务会话，向 React 前端签发随机 Bearer token。

前端只保存认证 token 并放入 `Authorization` 请求头；课程列表、详情、预设和提交接口改由 token 解析出后端教务会话。生产部署保持同域，FastAPI 继续提供 API 与构建后的静态前端。

## Architecture

```mermaid
flowchart LR
    LoginUI["React 登录页"] -->|"创建/刷新待登录会话"| Pending["PendingLoginStore"]
    Pending -->|"校验验证码与登录"| QFNU["强智教务系统"]
    LoginUI -->|"登录成功返回 token"| Auth["AuthSessionStore"]
    Auth -->|"token hash 查找教务 cookie"| QFNU
    ListUI["React 课程列表"] -->|"Authorization: Bearer"| Protected["受保护 /api/evaluations"]
    Protected --> Auth
```

核心边界：

- 前端永远不接触教务 cookie，也不保存账号密码。
- 教务 cookie 只存在于后端内存中的 `requests.Session`。
- 待登录会话和认证会话是两套由不同生命周期管理的服务端上下文。
- token 不写入 URL、日志或磁盘；后端内存只保存 token 的 SHA-256 校验值。
- 慢速上游请求在每会话锁内执行，避免并发污染同一个 `requests.Session`。

## Backend Session Design

### 会话对象

`backend/session_store.py` 调整为两个存储对象，共用同一个会话数据结构：

```text
ClientSession {
  client: JwClient
  lock: threading.Lock
  last_active_at: datetime
}
```

- `PendingLoginStore` 保存 `login_id → ClientSession`。
- `AuthSessionStore` 保存 `sha256(token) → ClientSession`。
- 两个 store 各自使用一个短的 `threading.RLock` 保护字典、过期清理和映射变更。
- 请求持有 `ClientSession.lock` 进行上游访问，不持有 store 全局锁进行网络请求。
- 清理过期会话时调用 `client.session.close()`，释放教务连接。

### 生命周期与时钟

- 待登录会话：空闲 10 分钟后过期；刷新验证码、登录尝试会更新 `last_active_at`。
- 认证会话：空闲 2 小时后过期；有效受保护请求会更新 `last_active_at` 并延长有效期。
- 时间统一使用带 UTC 时区的 `datetime.now(timezone.utc)`。
- 存储对象通过可注入的 `clock` 和 TTL 支持确定性单元测试；运行时使用真实 UTC 时钟。
- 创建、读取、删除时按需清理过期项，不启动额外后台清理线程。
- 登录成功后从待登录 store 取出同一个 `ClientSession`，放入认证 store；`client` 和 `lock` 不复制。
- 进程重启后两个内存 store 清空，所有旧 token 返回 401。

### Token 生成与查找

- 使用 `secrets.token_urlsafe(32)` 生成至少 256 位随机 token。
- 使用 `hashlib.sha256(token.encode("utf-8")).hexdigest()` 作为认证 store 的键。
- 原始 token 只在登录响应中返回一次；后端不保存明文、不写日志、不返回给后续查询。
- `login_id` 使用 `secrets.token_urlsafe(24)` 生成短期随机标识。

### 并发与清理

- 登录准备、刷新验证码、重新创建会话和登录尝试均持有同一待登录会话的 `ClientSession.lock`。
- 同一 token 的列表、详情、预设、提交请求通过会话锁串行；不同 token 互不阻塞。
- 并发访问同一 token 时，第一个请求完成后后续请求再进入；锁不会跨越网络等待之外的状态清理。
- store 在 `create/get/delete` 入口清理过期项，确保不无限积累。

## API Contract

### 登录阶段接口

| 方法与路径 | 请求 | 响应 |
|---|---|---|
| `POST /api/auth/login-sessions` | 无 | `201 { login_id, image_base64 }` |
| `GET /api/auth/login-sessions/{login_id}/captcha` | 无 | `200 { image_base64 }` |
| `POST /api/auth/login` | `{ login_id, account, password, captcha }` | `200 { token, expires_at }` |
| `POST /api/auth/logout` | `Authorization: Bearer <token>` | `200 { ok, message }` |

登录细节：

- 创建待登录会话时先创建 `JwClient` 并获取验证码；获取失败则删除刚创建的待登录会话并返回相应错误。
- 刷新验证码仍使用当前 `login_id` 对应的待登录会话。
- 登录请求的 `login_id` 缺失、过期或被替换时返回 `404` 和“登录会话不存在或已过期”；前端据此自动创建新的待登录会话与验证码。
- 账号、密码或验证码错误继续返回 `400` 和现有中文错误，待登录会话保留，用户可刷新验证码后重试。
- 登录成功后返回 token 与 UTC ISO-8601 `expires_at`，删除待登录映射并创建认证映射。

### 受保护接口

所有接口只从 Bearer token 解析教务会话，不再接受 URL 中的 `session_id`：

| 方法与路径 | 成功响应 |
|---|---|
| `GET /api/evaluations` | `200 EvaluationSummary[]` |
| `GET /api/evaluations/{course_id}` | `200 EvaluationDetail` |
| `POST /api/evaluations/{course_id}/preset` | `200 PresetResponse` |
| `POST /api/evaluations/{course_id}/submit` | `200 MessageResponse` |

保护规则：

- 从 `Authorization` 头提取 Bearer token；缺失、格式错误、哈希不存在或过期时返回 `401` 和“登录已过期，请重新登录”，不调用上游。
- 取得认证会话后，通过共享的受保护调用辅助函数进入 `session.lock` 执行操作。
- `JwSessionExpiredError` 删除当前认证映射和教务 cookie，并返回 `401`。
- `JwUpstreamError` 返回 `503` 和“教务系统暂时不可用，请稍后重试”，认证映射和 token 保留。
- `JwClientError` 返回 `400` 及原有中文业务错误。
- 其他异常返回 `500` 中文通用错误，不把原始异常、上游 URL、cookie 或 token 返回前端。

### 状态码汇总

| 状态 | 含义 | 前端处理 |
|---|---|---|
| `400` | 验证码、账号密码或评教业务错误 | 展示后端中文消息，保留登录或认证会话 |
| `401` | token 无效/过期，或教务会话失效 | 清除 token，跳转登录页并显示过期提示 |
| `404` | 待登录 `login_id` 不存在/过期，或业务资源不存在 | 登录阶段重建待登录会话；列表阶段不能据此断定 token 失效 |
| `503` | 教务系统上游暂时不可用 | 保留 token 和操作内容，提示稍后重试 |

## Upstream Stability

保留此前稳定性修复，并把它放入新认证链路：

- `JwClient._get_xspj_path` 和 `_get_xspj_list_response` 对只读 GET 补齐 `Referer`、`Upgrade-Insecure-Requests` 请求头。
- `xspj_find.do` / `xspj_list.do` 返回 404、408、5xx、连接异常或超时时最多重试 2 次，间隔 0.8 秒和 1.8 秒；每次重试重新获取批次路径。
- 重试失败、登录提交失败、登录状态探测异常和最终 401/503 分类记录安全诊断日志，包含阶段、尝试次数、异常类型、上游状态码、响应类型及长度受限的脱敏响应摘要；摘要会替换敏感键值、长数字和长随机串，不记录 URL query、cookie、token、账号或密码。
- 只有只读 GET 自动重试，`xspj_save.do` 等写请求不自动重试，避免重复提交。
- 重试耗尽后通过 `_probe_login_status()` 区分教务登录失效和上游暂时不可用；探测请求本身失败按 503 处理，不误删有效的认证会话。

## Frontend Auth Flow

### 存储与请求

新增 `frontend/src/api/authToken.ts`：

- `getAuthToken()` / `setAuthToken()` / `clearAuthToken()`。
- token 只保存在当前标签页的 `sessionStorage["qfnu_auth_token"]`。
- 不读取或写入 `localStorage` 中的认证 token；迁移时不再读取旧 `qfnu_session_id`。

新增 `frontend/src/api/auth.ts`：

- `startLoginSession()`：返回 `{ login_id, image_base64 }`。
- `fetchLoginCaptcha(login_id)`：返回验证码 data URI。
- `login(login_id, credentials)`：成功时调用 `setAuthToken()`，返回 `{ token, expires_at }`。
- `logout()`：携带 Bearer token 请求退出；无论请求成功与否，前端最终清除本地 token。
- `isAuthExpiredError(error)`：仅把 HTTP 401 判定为认证失效。

`frontend/src/api/http.ts` 保留现有 `request<T>()` 超时与错误转换，并新增 `authorizedRequest<T>()`：

- 从 sessionStorage 读取 token；缺失时直接抛出 `ApiError("登录已过期，请重新登录", 401)`，不发出网络请求。
- 为请求附加 `Authorization: Bearer <token>`。
- 收到 401 时清除 sessionStorage token 后重新抛出错误。
- 不改动现有超时、网络异常和超时错误映射。

`frontend/src/api/evaluations.ts` 改为使用 `authorizedRequest`，函数不再接收 `sessionId`：

- `listEvaluations()`
- 后续详情、预设、提交接口沿用同一个认证请求函数。

### 登录页流程

`useLoginFlow` 改为待登录会话状态机：

1. 页面挂载调用 `startLoginSession()`，保存内存中的 `login_id` 和验证码图片；`login_id` 不写入浏览器存储。
2. 刷新验证码使用当前 `login_id`；若待登录会话失效，自动重新创建一次并获取新验证码。
3. 重新创建会话无条件启动新的待登录会话，更新内存中的 `login_id`。
4. 登录提交携带 `login_id`、账号、密码和验证码；成功后由 `api/auth.ts` 写入 sessionStorage token，并导航 `/evaluations`。
5. 登录被 400 拒绝时保留账号密码、显示后端错误、刷新当前待登录会话的验证码；遇到 404 待登录会话失效时自动重新创建一次，保留账号密码并清空验证码。
6. 上游 503、超时、网络和非 JSON 错误保留表单内容并显示可重试错误。

`LoginPage` 继续使用现有的过期提示路由状态：

- `/evaluations` 遇到 401 时清除 token，并以 `{ notice: "session-expired" }` 跳转 `/login`。
- 登录页显示“登录已过期，请重新登录”。
- 用户开始登录提交、刷新验证码或重新创建会话时清除该路由状态，不重新初始化页面。

### 课程列表页

在现有课程列表功能基础上只替换认证来源：

- 进入 `/evaluations` 时检查 sessionStorage token；无 token 直接跳登录页，不请求课程接口。
- 列表请求不带 `session_id` 参数，由 `authorizedRequest` 自动附带 Bearer 头。
- 列表收到 401 时清除 token 并以过期提示路由状态跳 `/login`；404 不判定为认证失效，继续按普通请求错误展示。
- 保留任务 1–3 已验收的加载、刷新、空状态、错误保留旧列表、重试和 401 提示行为。
- 列表页顶部增加简洁的“退出登录”文字操作：调用后端 logout，最终清除 sessionStorage token 并回到 `/login`；退出后不能再用旧 token 访问课程接口。
- 页面不把课程数据写入任何浏览器持久化存储。

## Correctness Properties

- 认证 token 永远不出现在 URL、日志、localStorage 或 API 错误文本中；只在前端 sessionStorage 与 `Authorization` 头中出现。
- QFNU cookie 只存在于后端 `JwClient.session`，登录响应不包含 cookie、账号或密码。
- `login_id` 只用于待登录会话；登录成功后对应映射立即失效。
- 同一 `login_id` 或 token 的教务请求不会并发操作同一个 `JwClient.session`。
- 有效 token 访问受保护接口时，滑动更新 2 小时有效期；超过 2 小时的空闲 token 返回 401。
- 登录错误和上游错误不会签发或错误删除认证 token；只有 logout、token 过期或教务会话确认失效才会使 token 失效。
- 服务重启后所有 token 返回 401；前端清除本地 token 并要求重新登录。
- 登录失败（400）后待登录会话和账号密码保留；待登录会话失效（404）时前端自动重建且不循环。
- 401 与 503 在前端和页面文案上明确区分：401 回登录页，503 保留当前页面可重试。

## Test Strategy

### 后端自动化

- 会话存储：待登录/认证会话创建、读取、删除、过期清理、滑动 TTL、token 哈希存储、会话关闭。
- 并发：同一 token 的两个请求只串行执行；不同 token 可并行。
- 登录 API：创建待登录会话并拿到验证码、刷新验证码、登录成功拿到 token、失败 400 保留待登录会话、失效 `login_id` 404。
- 受保护 API：缺失/错误/过期 Bearer 返回 401 且零上游请求；有效 token 调用对应业务方法。
- 教务会话失效：401、删除认证会话、后续同 token 401；上游 503 时 token 保留并重试可成功。
- 退出：删除认证会话，同一 token 再访问返回 401。
- `JwClient` 现有请求头、重试、401/503 区分和写请求不重试测试继续通过。

### 前端自动化

- token 只写入 sessionStorage，缺失时 `authorizedRequest` 不发网络请求，401 时清除 token。
- 登录流程：首次创建待登录会话、刷新验证码、重建会话、登录成功写 token 并导航。
- 登录失败：400 刷新验证码并保留账号密码，404 重建待登录会话一次，503/网络错误保留输入。
- 登录过期路由状态显示及提交/刷新/重建时清除。
- 列表：Bearer 请求、无 token 不请求列表、401 回登录页、404 不误判为认证失效、刷新与错误保留行为回归。
- 退出登录：调用 logout、清除 token、回登录页，旧 token 不再用于页面请求。

### 人工验收

1. 首次打开 `/login`，确认 Network 中只出现待登录会话创建与验证码请求，浏览器 localStorage 没有新的认证数据；登录成功后 sessionStorage 出现 token。
2. 登录进入课程列表，确认请求头含 `Authorization: Bearer ...`，URL 中没有 `session_id`，页面功能与已验收列表一致。
3. 刷新页面后仍能访问列表；新开独立标签页进入 `/evaluations` 会回到登录页。
4. 点击“退出登录”，确认回到 `/login`、sessionStorage token 被清除；手动重放旧 token 请求受保护 API 返回 401。
5. 模拟后端重启后再次刷新课程列表，应清 token、回登录页并显示“登录已过期，请重新登录”。
6. 模拟教务系统 503，应保留 token 和页面数据，只显示暂时不可用提示，不要求重新登录。

## Migration and Rollout

- 新增 `backend/auth_store.py`（或等价清晰模块）和认证 schema；`backend/main.py` 删除旧 `/api/sessions/{session_id}/...` 路径，只保留新认证路径。
- 前端以 `api/authToken.ts`、`api/auth.ts` 替代 `api/sessions.ts`，同步更新登录、课程列表和测试。
- 课程列表的已验证 UI 行为属于前置功能，本次只替换其认证传输，不重新设计页面。
- 前端与后端必须使用同一镜像一起发布，避免旧前端访问已移除的 `session_id` 路由。
- 旧 `react-login` 规格中关于 `session_id` 的传输和本地保存方式由本功能替代；验证码、登录错误和表单体验仍以旧规格的已确认行为为准。

## Decisions and Rationale

- **不透明随机 token 而非 JWT**：后端仍需保存教务 cookie jar，token 无需承载业务声明；不透明 token 可直接吊销和滑动续期，不引入 JWT 密钥管理。
- **待登录与认证会话分离**：登录前上下文只需要短暂验证码流程，认证上下文需要 2 小时滑动有效期和受保护访问；分开存储便于设定不同 TTL 和清理策略。
- **token 只存 sessionStorage**：满足刷新保留当前标签页会话，同时不跨标签页长期持久化；token 不入 localStorage 或 URL。
- **服务端内存存储**：保持单机简单部署，避免把教务 cookie 写盘；服务重启后果可预期为重新登录。
- **401/503 严格分流**：认证失效必须重新登录，教务上游波动只提示重试，避免把不稳定 API 误报为用户登录失效。
- **只对只读 GET 自动重试**：提交是写操作，自动重试可能造成重复提交，因此只在读路径重试并在失败时保留 token。

## References

- [认证重构需求](requirements.md)
- [React 前端重构路线图](../2026-12-20-react-frontend-rewrite/roadmap.md)
- [当前后端路由与错误映射](../../backend/main.py)
- [当前内存会话存储](../../backend/session_store.py)
- [当前教务客户端与重试逻辑](../../backend/services/jw_client.py)
- [当前 API schema](../../backend/schemas.py)
- [当前前端 HTTP 层](../../frontend/src/api/http.ts)
- [当前前端认证 API](../../frontend/src/api/auth.ts)
- [当前前端认证密钥存取](../../frontend/src/api/authToken.ts)
- [当前登录流程](../../frontend/src/features/login/useLoginFlow.ts)
- [当前登录页](../../frontend/src/features/login/LoginPage.tsx)
- [当前课程列表页](../../frontend/src/features/evaluations/EvaluationListPage.tsx)
- [当前路由状态常量](../../frontend/src/app/routeState.ts)
