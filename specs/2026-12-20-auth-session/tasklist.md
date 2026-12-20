# 需求实施计划

- [x] 1. 登录前可创建、刷新和恢复短期待登录会话（需求 1.1–1.6）
  - [x] 1.1 在 `backend/session_store.py` 增加 `PendingLoginStore` 和会话对象：`login_id` 映射到带独立锁的 `JwClient`，空闲 10 分钟过期，清理时关闭教务会话；保留旧 `SessionStore` 供当前前端继续使用。
  - [x] 1.2 增加待登录 API：`POST /api/auth/login-sessions` 创建待登录会话并返回 `login_id` 与验证码图片；`GET /api/auth/login-sessions/{login_id}/captcha` 使用同一教务会话刷新验证码。
  - [x] 1.3 实现过期、缺失或被替换的 `login_id` 返回 404“登录会话不存在或已过期”；创建会话时验证码获取失败则清理刚创建的待登录会话，不泄露上游 URL 或 cookie。
  - [x] 1.4 补充 `PendingLoginStore` 与待登录 API 的自动化测试：创建、刷新、404、过期清理、关闭会话、同一会话锁串行性和上游错误映射。
  - [x] 1.5 运行 `uv run pytest -q`。
  - 验收时，在本地后端 `/docs` 调用 `POST /api/auth/login-sessions` 应得到 `login_id` 和 `image_base64`；再用同一 `login_id` 调用验证码接口应得到新验证码；不存在的 `login_id` 返回 404。当前 `/login` 和 `/api/sessions` 仍可正常使用。

- [x] 2. 教务登录成功后签发认证 token，并可使用 Bearer 访问受保护接口（需求 2.1–2.6、3.1–3.4、4.3–4.4、4.6）
  - [x] 2.1 增加 `AuthSessionStore`：认证会话同样带独立锁，2 小时滑动过期；生成至少 256 位随机 token，只为 token 的 SHA-256 校验值建立内存映射，清理时关闭教务会话。
  - [x] 2.2 实现 `POST /api/auth/login`：校验 `login_id`，调用教务登录，成功后把同一个教务会话从待登录 store 移入认证 store，删除待登录映射并返回 `{token, expires_at}`；登录 400 保留待登录会话，失效 `login_id` 返回 404。
  - [x] 2.3 实现 `POST /api/auth/logout`：有效 Bearer token 对应认证会话被删除并立即失效；缺失或失效 token 返回 401。
  - [x] 2.4 将受保护业务接口迁移为 `GET /api/evaluations`、`GET /api/evaluations/{course_id}`、`POST /api/evaluations/{course_id}/preset`、`POST /api/evaluations/{course_id}/submit`，只从 Bearer token 解析教务会话，使用同一会话锁串行执行；旧 `/api/sessions` 路由暂时保留到第 5 项。
  - [x] 2.5 补充认证存储与 API 自动化测试：token 明文不入库、每次登录 token 不同、登录转移会话、2 小时滑动过期、同 token 串行/不同 token 可并行、缺失或错误 token 401 且零上游请求、有效 token 调用正确业务方法、logout 立即使 token 失效。
  - [x] 2.6 运行 `uv run pytest -q`。
  - 验收时，在 `/docs` 或自动化测试中完成“创建待登录会话 → 登录 → 获得 token”：响应不含 cookie、账号或密码；携带 `Authorization: Bearer <token>` 调用 `/api/evaluations` 返回课程列表，无 token 或错误 token 返回 401；调用 logout 后同一 token 再次请求返回 401。现有 `/api/sessions` 迁移前仍保持可用。

- [x] 3. 教务会话失效与教务系统暂时不可用被正确区分为 401 和 503（需求 4.5、5.1–5.6）
  - [x] 3.1 为受保护接口建立统一错误处理：`JwSessionExpiredError` 删除对应认证会话并返回 401“登录已过期，请重新登录”；`JwUpstreamError` 返回 503“教务系统暂时不可用，请稍后重试”并保留 token；业务错误返回 400；未知错误返回不含原始 URL、cookie、token 的通用 500。
  - [x] 3.2 确认认证链路中的教务只读 GET 继续使用已实现的 `Referer`、`Upgrade-Insecure-Requests`、最多 2 次重试和登录状态探测；评教提交写请求不自动重试。
  - [x] 3.3 补充自动化测试：教务会话失效返回 401 且 token 被删除、后续请求仍为 401；上游 503 保留 token 且重试后成功；错误响应不包含上游 URL、cookie 或 token；读重试与写不重试保持通过。
  - [x] 3.4 运行 `uv run pytest -q`。
  - 验收时，新增自动化用例应完整证明：教务会话失效时旧 token 立即失效并得到 401；教务系统临时错误只得到 503 且 token 仍能继续使用；响应正文没有上游 URL、cookie 或认证密钥。若不便手工制造上游故障，以这些自动化用例和接口响应断言作为本项验收。

- [x] 4. React 前端切换到待登录会话、Bearer 认证和 token 生命周期（需求 1.1–1.6、2.1–2.3、4.1–4.5）
  - [x] 4.1 新增 `frontend/src/api/authToken.ts` 与 `auth.ts`：token 只读写 `sessionStorage["qfnu_auth_token"]`；实现创建待登录会话、刷新验证码、登录、退出登录和 401 判定；移除对旧 `session_id` 的读取与写入。
  - [x] 4.2 在 `frontend/src/api/http.ts` 增加 `authorizedRequest`：无 token 时直接抛出 401 且不发请求，有 token 时附加 `Authorization: Bearer`，收到 401 时清除 sessionStorage token；保持现有超时和错误映射。
  - [x] 4.3 改写 `useLoginFlow`：初始化和重建会话调用待登录 API，`login_id` 仅保存当前页面内存；刷新验证码使用当前 `login_id`；失效 `login_id` 自动重建一次；登录 400/404/503 和提交保护行为保持既有 UX；登录成功写入 token 后导航课程列表。
  - [x] 4.4 改写 `api/evaluations.ts` 使用 `authorizedRequest` 且不再接收 `sessionId`；`EvaluationListPage` 改为基于 token 加载数据，401 清除 token 并带过期提示回 `/login`，404 不判定为认证失效，保留已验收的刷新、空状态、错误保留和重试。
  - [x] 4.5 在课程列表页顶部增加简洁的“退出登录”文字操作：调用后端注销，无论请求成功与否都清除本地 token 并回到 `/login`。
  - [x] 4.6 更新前端测试：待登录流程、会话创建/刷新/重建、登录成功写 sessionStorage、登录失败 3 类分支、过期提示清除、无 token 不请求列表、Bearer 请求头、401/404 区分、列表刷新回归、退出登录和 token 清除。
  - [x] 4.7 运行 `npm run typecheck`、`npm run test -- --run` 和 `npm run build`。
  - 验收时，重新登录后浏览器 `sessionStorage` 出现 `qfnu_auth_token`，`localStorage` 不再出现新的会话认证数据；进入 `/evaluations` 的请求带 `Authorization: Bearer` 且 URL 不含 `session_id`，课程列表和刷新仍正常。点击“退出登录”应回到 `/login` 且 token 被清除；重新刷新业务接口应得到 401。新开独立标签页直接访问 `/evaluations` 应要求重新登录。

- [x] 5. 下线旧 `session_id` 链路并完成认证重构端到端回归（需求 3.5、4.6 及迁移范围）
  - [x] 5.1 删除旧 `/api/sessions...` 路由和旧 `SessionStore` 等不再使用的后端代码，确认新认证接口覆盖所有业务入口。
  - [x] 5.2 删除前端 `api/sessions.ts` 和所有活动代码中的 `qfnu_session_id` 引用，更新前后端回归测试、`README.md` 和必要规格记录。
  - [x] 5.3 检查旧 `/api/sessions` 路径返回 404，且代码、日志与响应中不存在明文 token、cookie 或密码泄露。
  - [x] 5.4 运行 `uv run pytest -q`、`npm run typecheck`、`npm run test -- --run` 和 `npm run build`。
  - 验收时执行一轮完整人工流程：打开登录页 → 登录 → 课程列表 → 刷新 → 刷新页面保持 token → 退出登录；并重启后端后再次刷新列表，确认跳到登录页并显示“登录已过期，请重新登录”。旧 `/api/sessions` 地址应返回 404，且不再作为任何前端入口使用。
