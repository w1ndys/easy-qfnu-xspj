# React 登录页与阶段性占位页

> 状态：本设计中的 `session_id` / `qfnu_session_id` 链路已由 [认证重构设计](../2026-12-20-auth-session/design.md) 替代；登录页视觉、表单和验证码交互设计仍有效。

Feature Name: react-login
Spec Directory: 2026-12-20-react-login
Updated: 2026-12-20

## Description

本设计实现 [登录切片需求](requirements.md)，将登录页面替换为 React + TypeScript + antd-mobile，并保留现有 FastAPI 会话与登录接口。

交付边界：

- 新增 `/login` 登录页和 `/evaluations` 阶段性占位页。
- 保留现有接口路径、请求字段、响应字段和 `qfnu_session_id` 本地键。
- 旧版 Vue 登录页不提供视觉基线；新页面使用全新的布局、配色、字号和文案。
- 不实现课程列表、评教详情、分数预设、评教提交和后端改动。
- 不执行线上部署；旧版仍在 ThinkPad 运行，直到完整重构经过验收并另行授权发布。

## Visual Direction

登录页采用简洁的单列移动端布局：浅灰背景、白色输入框、深色文字和单一深色主操作。页面不使用渐变、装饰图形、卡片阴影或 Vant 风格的大圆角信息卡，验证码图片区域不叠加任何文字按钮。

### 页面结构

```text
移动端可视区域
┌────────────────────────────┐
│ 曲奇评教助手                 │
│ 本服务由微信公众号【曲奇味卷卷】 │
│ 提供技术支持                 │
│                            │
│ 账号                        │
│ 密码                        │
│ 验证码             点击图片刷新│
│ [ 输入框       ] [ 验证码图片 ]│
│ [错误提示，仅在需要时显示]      │
│ [       登录并获取课程       ]│
│          重新创建会话         │
│                            │
│ ────────────────────────── │
│ 教务系统结果核对说明           │
└────────────────────────────┘
```

- 手机端左右保留 24 px 安全边距，内容最大宽度 420 px，桌面端水平居中并增加顶部留白。
- 顶部只显示“曲奇评教助手”和一行微信公众号技术支持说明，不设置登录页大标题、说明副标题、图标块、英文栏目标签或状态徽章。
- 表单直接铺在页面背景上，不使用外围卡片、阴影或嵌套容器；字段纵向排列，验证码输入和图片位于同一行。
- “点击图片刷新”放在验证码标签右侧的普通辅助文本中，验证码图片上不叠加文字、角标或按钮。
- 登录按钮使用深色主操作；重新创建会话使用低强调文字按钮；页面底部只保留一次教务系统结果核对说明。
- 临时占位页沿用同一背景和品牌栏，居中显示成功状态、说明文字和“返回登录”操作，不展示课程骨架或示例卡片。

### 视觉令牌

| 用途 | 建议值 | 说明 |
|---|---|---|
| 页面背景 | `#FAFAFA` | 均匀浅灰背景，不使用渐变 |
| 输入表面 | `#FFFFFF` | 输入框与验证码区域保持白底 |
| 主要文字 | `#18181B` | 标题、标签和主要操作 |
| 次要文字 | `#71717A` | 说明、提示和辅助信息 |
| 主色 | `#18181B` | 主按钮与深色焦点状态，保持单色倾向 |
| 中性浅底 | `#F4F4F5` | 少量状态或占位底色 |
| 成功色 | `#15803D` | 仅用于成功状态 |
| 错误色 | `#DC2626` | 仅用于校验和请求错误 |
| 边框 | `#E4E4E7` | 输入框和分隔线，输入框边框可用 `#D4D4D8` |

字体使用系统字体栈；标题约 26 px、700 字重，正文 14–16 px，辅助文案 12–14 px。输入框和按钮高度约 48 px，圆角约 10 px；聚焦状态使用深色 1 px 外扩描边，不使用彩色光晕。颜色、间距和圆角集中在 `frontend/src/styles/global.css` 的 CSS 自定义属性中，页面通过 CSS Modules 引用，便于后续微调。

## Architecture

首个切片直接切换前端入口为 React 单页应用，避免同时维护 Vue 和 React 两套运行时。旧 Vue 文件随入口替换从当前工作区删除，Git 历史继续保留功能参考。

```mermaid
flowchart LR
    Browser["浏览器"] --> App["App / Router"]
    App --> Login["LoginPage"]
    App --> Placeholder["EvaluationPlaceholderPage"]
    Login --> Flow["useLoginFlow"]
    Flow --> Sessions["api/sessions"]
    Sessions --> Http["api/http"]
    Http -->|"/api/sessions*"| FastAPI["FastAPI 现有接口"]
```

### 模块边界

| 路径 | 职责 |
|---|---|
| `frontend/src/app/App.tsx` | 配置 antd-mobile 主题和全局外壳 |
| `frontend/src/app/router.tsx` | 定义 `/`、`/login`、`/evaluations` 路由 |
| `frontend/src/api/http.ts` | 统一 fetch、JSON 解析、`ApiError` 和网络错误转换 |
| `frontend/src/api/sessions.ts` | 会话标识读写、创建会话、获取验证码、登录 |
| `frontend/src/features/login/useLoginFlow.ts` | 登录页字段、异步操作、验证码恢复和错误状态 |
| `frontend/src/features/login/LoginPage.tsx` | 登录表单入口、视觉结构、路由成功跳转 |
| `frontend/src/features/login/LoginPage.module.css` | 登录页局部样式 |
| `frontend/src/features/evaluations/EvaluationPlaceholderPage.tsx` | 登录成功后的阶段性占位结果 |
| `frontend/src/features/evaluations/EvaluationPlaceholderPage.module.css` | 占位页局部样式 |
| `frontend/src/styles/global.css` | 设计令牌、字体、背景和基础 reset |

`useLoginFlow` 不依赖路由。`LoginPage` 在提交返回成功后负责跳转到 `/evaluations`，这样登录状态机可以由组件测试直接验证。

### 路由

- `/` 重定向到 `/login`。
- `/login` 渲染 React 登录页。
- `/evaluations` 只有在本次页面会话内完成登录并携带成功导航状态时渲染占位页。
- 没有成功导航状态直接访问 `/evaluations` 时跳回 `/login`，避免在尚未调用后端校验时把已有会话误显示为“登录成功”。
- 未知路径回到 `/login`。

开发环境继续由 Vite 把 `/api` 代理到 `http://127.0.0.1:8000`。生产构建仍输出到 `frontend/dist`，由现有 FastAPI 的 SPA fallback 提供 HTML。

### 技术栈与构建

- 运行时：React、React DOM、React Router、antd-mobile。
- 构建：Vite + `@vitejs/plugin-react` + TypeScript strict。
- 测试：Vitest、jsdom、Testing Library、`@testing-library/user-event`、`@testing-library/jest-dom`。
- 样式：全局 CSS 自定义属性 + CSS Modules，不引入新的 CSS 框架。
- 删除 Vue、Vue Router、Vant、`@vitejs/plugin-vue` 和 `vue-tsc` 依赖。
- 生成 `frontend/package-lock.json`；`npm run build` 执行 TypeScript 检查后再运行 Vite 构建。

此切片不引入 Redux、Zustand、表单状态库或请求缓存库。登录页状态在当前页面内即可闭环。

## Components and Interfaces

### HTTP 层

`api/http.ts` 提供 `request<T>(url, options)`：

- 合并非敏感请求头后调用 `fetch`，成功时解析为调用方声明的 `T`。
- 每次请求默认 30 秒超时，超时后中止请求并转换为中文超时错误。
- HTTP 非 2xx 时优先读取 `{ detail: string }` 作为用户可见错误，否则使用通用中文错误。
- 网络异常转换为中文网络错误；成功响应无法解析 JSON 时视为响应格式错误。
- 抛出 `ApiError extends Error`，包含 `status: number | null`。`status` 为 `null` 表示请求在拿到 HTTP 响应前失败。

### 会话 API 与本地存储

`api/sessions.ts` 只暴露本切片需要的能力：

| 函数 | 请求 | 返回 |
|---|---|---|
| `createSession()` | `POST /api/sessions` | `session_id` |
| `fetchCaptcha(sessionId)` | `GET /api/sessions/{sessionId}/captcha` | `image_base64`，值为 JPEG data URI |
| `login(sessionId, payload)` | `POST /api/sessions/{sessionId}/login` | `{ ok, message }` |
| `getSessionId()` / `setSessionId()` / `clearSessionId()` | 无网络请求 | 操作 `localStorage["qfnu_session_id"]` |

`isSessionExpiredError(error)` 只把 `ApiError` 且状态为 401 或 404 判定为会话失效。账号、密码和验证码不进入任何持久化 API。

### 登录流程状态

`useLoginFlow` 对外提供以下状态和行为：

- 字段：`account`、`password`、`captcha`、`captchaImage`。
- 异步状态：`preparing`（初始化会话与验证码）、`refreshing`（刷新验证码或重建会话）、`submitting`。
- 反馈：`errorMessage`、`fieldErrors`。
- 操作：初始化、刷新当前会话验证码、重新创建会话、提交登录。

页面只根据这些状态渲染加载、禁用、错误和成功反馈，不直接拼装 API 请求。

### 登录页

`LoginPage` 负责：

- 使用语义化标题、表单、显式标签和 `aria-live` 错误区域组织页面。
- 账号和密码使用 antd-mobile `Input`，密码设置遮罩；验证码图片区域具备按钮语义和“刷新验证码”名称。
- 初始化或刷新未完成时禁用提交；提交中禁用字段、刷新和重建会话操作。
- 表单提交成功后调用 `navigate("/evaluations", { replace: true, state: { loginSucceeded: true } })`。
- 登录按钮文案为“登录并获取课程”，次操作为“重新创建会话”。

页面展示的提示文案纳入设计验收：

- 标题：`登录教务账号`
- 副标题：`输入教务账号、密码和验证码，开始课程评价`
- 底部说明：`本工具直接连接学校教务系统。提交评教前请核对评分，最终结果以教务系统为准。`
- 移除旧版“临时版本”“页面不美观”“会自动休眠”等与服务现状不符的描述。

### 阶段性占位页

`EvaluationPlaceholderPage` 只展示登录结果：

- 主标题：`登录成功`
- 说明：`课程列表将在下一阶段接入，本阶段用于验收登录和会话恢复流程。`
- 操作：`返回登录`，跳转 `/login`。

占位页不发起课程请求，不渲染课程、教师或状态字段。

## Data Flow and State Handling

### 初始化

1. `LoginPage` 挂载后调用 `useLoginFlow.initialize()`。
2. 浏览器已有 `qfnu_session_id` 时先使用现有会话获取验证码；没有时创建会话后获取验证码。
3. 如果验证码请求返回 401 或 404，清除本地标识、创建新会话并再次获取验证码，单次用户操作最多自动恢复一次。
4. 成功时显示验证码并进入可登录状态；失败时停止加载并显示可重试的中文错误，表单不进入可提交状态。

### 刷新与重建

- 刷新验证码使用当前会话；当前会话失效时执行上述单次恢复。
- 重新创建会话无条件清除旧标识、创建新会话并获取验证码。
- 两种操作都只清空验证码输入，保留账号和密码；操作期间阻止重复刷新请求。
- 刷新或重建失败时，账号和密码保持不变，验证码输入保持为空，并显示错误及重试入口。

### 提交

1. 页面先检查账号、密码和验证码；缺失字段显示对应中文错误，不发送登录请求。
2. 字段完整时设置提交中状态，调用登录接口；同一时刻只允许一个登录请求。
3. 只有 HTTP 成功且响应 `ok === true` 时才视为登录成功，保留会话并进入占位页。
4. 后端返回 400 时保留账号和密码，显示后端中文错误，清空验证码并获取同会话的新验证码。
5. 后端返回 401 或 404 时清除失效会话、创建新会话并获取验证码，保留账号和密码，提示用户重新输入验证码。
6. 网络错误或 5xx 响应时保持未登录状态和表单内容，显示错误并允许原样重试。

```mermaid
stateDiagram-v2
    [*] --> Preparing
    Preparing --> Ready: 验证码可用
    Preparing --> LoadError: 会话或验证码失败
    LoadError --> Preparing: 重试
    Ready --> Refreshing: 刷新/重建会话
    Refreshing --> Ready: 新验证码可用
    Refreshing --> LoadError: 刷新失败
    Ready --> Submitting: 字段完整
    Submitting --> EvaluationsPlaceholder: 登录成功
    Submitting --> Ready: 400 后刷新验证码或网络失败
    Submitting --> Preparing: 会话失效后恢复
```

### 并发与竞态

- 每种异步操作通过当前操作状态和请求序列号阻止重入；旧请求完成时不得覆盖较新的验证码或错误状态。
- 会话失效恢复使用显式的“本次操作不再次恢复”边界，避免 401/404 导致无限创建会话。
- 组件卸载或已被新操作取代的响应只更新请求结果，不再写入页面状态。

## Correctness Properties

- 已有且有效的会话优先复用；只有缺失或明确失效时才创建新会话。
- 一次刷新、重建或提交操作最多触发一次自动会话恢复。
- 刷新、重建和登录被拒绝后，账号与密码值保持不变。
- 验证码输入在主动刷新、重新创建会话和登录被拒绝后为空；网络失败后保留，供用户重试。
- 浏览器持久化数据只有 `qfnu_session_id`；页面不记录账号、密码、验证码或完整请求体。
- 登录成功必须同时满足 HTTP 响应成功和响应体 `ok === true`。
- 只有本次页面内的登录成功导航可以打开占位页；直接访问占位路由回到登录页。
- 提交、刷新和重建请求在各自进行中时不会重复发出。
- 占位页不展示虚构的课程或教师数据。

## Error Handling

| 场景 | 页面反馈 | 必须保持的状态 |
|---|---|---|
| 必填项缺失 | 对应字段显示中文错误并聚焦首个缺失项 | 不发送登录请求，已填写内容不变 |
| 会话创建或验证码获取失败 | 页面显示错误说明和“重试加载” | 不进入可提交状态 |
| 刷新或重建会话失败 | 验证码区域显示失败与重试入口 | 账号、密码保留；验证码输入为空 |
| 登录返回 400 | 错误区域显示后端 `detail`；重新获取验证码 | 账号、密码保留；验证码清空 |
| 登录返回 401/404 | 提示会话已失效并自动重建；显示新验证码 | 账号、密码保留；旧会话标识清除 |
| 登录网络异常、超时或 5xx | 显示中文失败提示并允许重试 | 保持 `/login`、表单和验证码，不显示成功状态 |
| 无成功导航状态直接访问 `/evaluations` | 重定向 `/login` | 不显示虚假的登录成功状态 |

错误反馈使用页面内持久提示而不是自动消失的 Toast；字段错误与提交错误通过 `aria-live="polite"` 暴露给辅助技术。

## Test Strategy

### 自动化检查

- `npm run typecheck`：TypeScript strict 检查通过。
- `npm run test -- --run`：Vitest 全部通过。
- `npm run build`：生产构建输出到 `frontend/dist`。
- `pytest`：确认现有后端 API 与静态托管测试未回归。

### 关键测试

| 范围 | 输入与动作 | 预期 |
|---|---|---|
| 首次初始化 | 无本地会话打开 `/login` | 创建一次会话、获取并展示 data URI 验证码 |
| 会话复用 | 本地已有会话且验证码 200 | 不创建新会话，直接展示验证码 |
| 会话自动恢复 | 验证码请求先返回 404，再返回 200 | 清除旧标识、创建一次新会话、展示新验证码 |
| 防止恢复循环 | 新会话验证码仍失败 | 停止重试并显示错误 |
| 刷新验证码 | 已填账号、密码、验证码后刷新 | 账号密码保留、验证码清空、验证码图片更新 |
| 重新创建会话 | 已填账号密码后重建 | 创建新会话、验证码清空、账号密码保留 |
| 重复操作 | 加载或提交未完成时再次触发 | 只发出一个对应请求 |
| 必填校验 | 账号、密码或验证码为空提交 | 显示缺失项，不调用登录接口 |
| 登录成功 | 完整字段且接口返回 `ok: true` | 进入 `/evaluations` 占位页，显示登录成功且无课程数据 |
| 登录拒绝 | 接口返回 400 | 展示后端中文错误、清空并刷新验证码、保留账号密码 |
| 会话失效 | 登录返回 404 或 401 | 新会话与新验证码可见，账号密码保留 |
| 网络失败 | 请求拒绝或返回 5xx | 停留登录页、显示错误、不显示成功状态 |
| 直接访问占位页 | 无成功导航状态打开 `/evaluations` | 重定向 `/login` |
| 敏感数据 | 完成初始化、刷新、失败和登录 | 除 `qfnu_session_id` 外不写入本地存储，不打印敏感输入 |

自动化测试使用 mock 数据和模拟响应，不访问真实教务系统，不使用真实账号密码。

### 人工验收

1. 本地启动后端与 Vite 开发服务器，在 390 × 844 和 360 × 800 视口打开 `/login`，确认验证码加载、页面无横向滚动、主次操作清晰。
2. 刷新验证码、重新创建会话、缺失字段提交，逐项核对上表预期。
3. 输入错误的验证码和真实账号密码，确认中文错误出现、验证码刷新、账号密码保留。
4. 输入正确验证码完成一次登录，确认进入占位页且只显示登录成功说明与返回登录操作。
5. 使用浏览器存储检查确认只存在会话标识，无关敏感输入。
6. 在自动恢复测试或人工替换失效 `qfnu_session_id` 后刷新页面，确认验证码自动恢复。

真实教务账号的正确登录和学校接口返回依赖用户本人现场验收，Agent 不持有或记录真实凭据。

## Decisions and Rationale

- **直接替换前端入口**：避免双框架和双构建产物，也符合从零重写视觉的目标；旧的课程页在后续切片按新设计补齐。
- **保留现有路由路径**：现有 FastAPI SPA fallback 和浏览器入口继续兼容，减少接口与部署变化。
- **会话 ID 留、校验凭据不留**：后端已经用服务端会话保存登录态，浏览器只保存会话标识即可恢复流程。
- **错误使用页内反馈**：登录失败需要用户读取并重试，常驻错误比短暂 Toast 更可靠，也便于辅助技术读取。
- **占位页要求成功导航状态**：现有后端没有单独的“当前登录状态”接口，避免仅凭本地存在会话 ID 就误报登录成功。
- **不提前建设公共状态层**：当前只有一个页面的局部状态，后续切片再按真实需要拆复用逻辑。

## References

- [登录切片需求](requirements.md)
- [React 前端重构路线图](../2026-12-20-react-frontend-rewrite/roadmap.md)
- [FastAPI 会话与登录接口](../../backend/main.py#L58-L80)
- [API 请求和响应 schema](../../backend/schemas.py#L5-L27)
- [验证码响应格式与登录错误文案](../../backend/services/jw_client.py#L45-L76)
- [现有 P1/P2/P3 产品化约束](../../docs/superpowers/specs/2026-06-30-p1-p2-p3-standard-refactor-design.md#L83-L132)
- [Web 使用流程与开发方式](../../README.md#L56-L95)
