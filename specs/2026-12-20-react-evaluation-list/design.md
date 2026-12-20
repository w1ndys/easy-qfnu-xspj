# React 课程列表页

> 状态：本设计中的课程列表布局与交互仍有效；认证请求已由 [认证重构设计](../2026-12-20-auth-session/design.md) 改为 Bearer token，原 `session_id` 路径与 404 会话失效判定已下线。

Feature Name: react-evaluation-list
Spec Directory: 2026-12-20-react-evaluation-list
Updated: 2026-12-20

## Description

本设计实现 [课程列表需求](requirements.md)：用新的 React 课程列表页替换 `/evaluations` 阶段性占位页，加载当前会话的课程、授课教师和评教状态，并支持手动刷新及错误恢复。

交付边界：

- `/evaluations` 自动加载 `GET /api/sessions/{session_id}/evaluations`。
- 复用现有会话标识、HTTP 请求层和错误语义，不修改后端接口。
- 课程条目在本切片只展示信息，不提供点击、跳转或评分控件。
- 删除旧的占位页及其登录成功导航状态依赖。
- 登录页新增由列表会话失效触发的提示衔接，不改变现有登录主流程。
- 不实现评教详情、选项选择、分数预设、提交、筛选、搜索、排序或下拉刷新。

## Visual Direction

课程列表页延续登录页已有的简洁视觉：

- 浅灰背景 `#FAFAFA`、黑色文字 `#18181B`、白色列表表面和单一深色操作。
- 顶部显示“曲奇评教助手”，下方标题“评教课程”，标题行右侧提供文字按钮“刷新”。
- 课程列表直接作为一整块白色表面，不使用独立卡片、阴影、渐变或装饰图形。
- 每条课程左侧显示课程名称和“授课教师：姓名”，右侧显示评教状态；长文本在左侧区域换行，状态不挤压到页面外。
- 状态标签使用中性边框和浅灰底表达已知状态差异；不使用鲜艳色块。
- 加载、空状态和初始错误状态保持页面居中、文字简洁，只提供必要的“重试”操作。

```text
移动端可视区域
┌────────────────────────────┐
│ 曲奇评教助手                 │
│                            │
│ 评教课程                刷新 │
│ ┌────────────────────────┐ │
│ │ 课程名称                │ │
│ │ 授课教师：教师姓名   未评 │ │
│ ├────────────────────────┤ │
│ │ 课程名称                │ │
│ │ 授课教师：教师姓名   已评 │ │
│ └────────────────────────┘ │
└────────────────────────────┘
```

## Architecture

```mermaid
flowchart LR
    Route["/evaluations"] --> Page["EvaluationListPage"]
    Page --> Storage["qfnu_session_id"]
    Page --> Api["api/evaluations.listEvaluations"]
    Api --> Http["api/http.request"]
    Http --> Backend["FastAPI /evaluations"]
    Page -->|"401/404"| Login["/login + session-expired 路由状态"]
```

### 模块边界

| 路径 | 职责 |
|---|---|
| `frontend/src/api/evaluations.ts` | 定义 `EvaluationSummary`，调用现有课程列表接口 |
| `frontend/src/features/evaluations/EvaluationListPage.tsx` | 页面入口、初始加载、刷新、状态渲染和会话失效跳转 |
| `frontend/src/features/evaluations/EvaluationListPage.module.css` | 列表页局部样式 |
| `frontend/src/app/router.tsx` | 将 `/evaluations` 指向新列表页 |
| `frontend/src/features/login/LoginPage.tsx` | 接收登录过期的路由提示并在新登录动作开始时清除 |
| `frontend/src/features/login/LoginPage.module.css` | 增加登录过期提示的简洁样式 |

删除 `frontend/src/features/evaluations/EvaluationPlaceholderPage.tsx` 和对应样式。列表页不再依赖登录成功导航状态，改为以会话标识和后端接口响应作为唯一页面数据来源。

### 路由与登录衔接

- 登录成功后直接导航到 `/evaluations`，不再携带 `loginSucceeded`。
- 进入 `/evaluations` 时先读取 `qfnu_session_id`；没有会话标识时在发起课程请求前跳转 `/login`。
- 列表请求返回 401 或 404 时，清除会话标识并以路由状态
  `{ notice: "session-expired" }` 跳转 `/login`。
- `LoginPage` 从 `location.state.notice` 读取过期提示并显示“登录已过期，请重新登录”。
- 过期提示是短暂的路由状态，不写入 URL 查询参数或浏览器持久化存储。
- 用户开始新的登录提交、刷新验证码或重新创建会话时，`LoginPage` 用 `replace` 导航清除该路由状态，不重新初始化登录会话。

## Components and Interfaces

### 课程列表 API

`api/evaluations.ts` 暴露：

```ts
interface EvaluationSummary {
  id: string;
  course_name: string;
  teacher_name: string;
  status?: string | null;
}

function listEvaluations(sessionId: string): Promise<EvaluationSummary[]>;
```

`listEvaluations` 只封装 `GET /api/sessions/{sessionId}/evaluations`，不转换状态文本，也不包含页面状态。

### 状态规范化

状态显示统一由页面侧的小函数处理：

- `status` 为 `null`、`undefined` 或空白文本时显示“未评”。
- `status` 为非空文本时原样显示，包括“未评”“已评”“已提交”和后续可能出现的新状态。

该规则只影响显示文本，不修改后端返回数据，也不把未知状态强制归类为已知状态。

### 课程列表页

`EvaluationListPage` 维护：

- `courses`：最近一次成功获取的课程数组。
- `loading`：当前是否存在进行中的列表请求。
- `hasLoaded`：是否至少成功完成过一次列表请求。
- `errorMessage`：最近一次非会话失效的页面内错误。
- 请求防重与请求代次引用：阻止重复请求，并忽略卸载后或已被新请求取代的响应。

页面派生状态：

| 条件 | 展示 |
|---|---|
| `loading && !hasLoaded` | 初始加载状态 |
| `errorMessage && courses.length === 0` | 初始/空列表错误状态，带“重试” |
| `courses.length > 0` | 课程列表；若刷新失败则在列表上方同时显示页面内错误和“重试” |
| `hasLoaded && courses.length === 0 && !errorMessage` | “暂无评教课程”空状态，顶部“刷新”仍可用 |

页面顶部刷新操作在请求进行中显示“刷新中...”并禁用；所有请求完成或失败后恢复可用。初始错误状态与刷新失败状态共用同一重试行为。

### 课程条目

每条课程使用语义化列表项展示：

- 课程名称为主要文本。
- 授课教师使用“授课教师：{teacher_name}”。
- 状态位于条目右侧，使用文本和中性标签样式。
- 条目内不包含按钮、链接、箭头或点击事件。

## Data Flow and Error Handling

### 初始加载

1. `EvaluationListPage` 读取 `getSessionId()`。
2. 没有会话标识时导航到 `/login`，不请求列表接口。
3. 有会话标识时进入初始加载状态，调用 `listEvaluations(sessionId)`。
4. 成功时用响应替换 `courses`，记录 `hasLoaded = true`，清空错误。
5. 空数组按成功响应处理，进入“暂无评教课程”状态。

### 刷新

1. 用户点击“刷新”或错误状态下的“重试”。
2. 请求进行中时直接忽略后续触发，不发送第二个请求。
3. 刷新开始时保留当前 `courses`，清空旧错误，并进入加载状态。
4. 成功时整体替换课程数组，以后端顺序和状态文本为准。
5. 非会话错误时保留已有课程并显示页面内错误；如果当前没有课程，则显示错误状态而不是空列表状态。

### 错误语义

| 场景 | 页面行为 | 数据与导航状态 |
|---|---|---|
| 无本地会话标识 | 跳转 `/login` | 不发起列表请求，不显示过期提示 |
| 401 或 404 | 清除本地会话标识，跳转 `/login` 并显示过期提示 | 丢弃当前页面课程数据 |
| 网络异常、超时、非 JSON、400、5xx | 停留 `/evaluations`，显示中文错误和重试入口 | 已有课程保留；没有课程时显示错误状态 |
| 成功返回空数组 | 显示“暂无评教课程” | 不显示错误，不展示虚构数据 |

列表页直接复用 `ApiError`、`isSessionExpiredError` 和 `http.request` 的现有中文错误语义，不重复实现网络或超时判断。

## Accessibility and Mobile Behavior

- 页面使用 `main`、`h1`、`ul`、`li` 等语义结构。
- 刷新与重试按钮具有明确中文名称；“刷新中...”期间设置禁用状态和 `aria-busy`。
- 初始加载和刷新通过 `role="status"` 或等价可访问状态文本说明正在请求课程列表。
- 页面内错误使用 `role="alert"`，同时保留在 DOM 中供辅助技术读取。
- 课程条目没有点击语义，不使用按钮或链接，避免误导用户。
- 页面宽度在 360 px 及以上无横向滚动；课程名称与教师信息可换行，状态列保持完整可见。
- 课程数据只存在 React 内存状态中，不写入 `localStorage`、`sessionStorage` 或控制台日志。

## Correctness Properties

- 没有会话标识时不发送课程列表请求。
- 课程列表和状态只以后端响应为准；成功响应为空时显示空状态，请求失败时不显示空状态。
- 刷新成功会完整替换旧列表；刷新失败且已有列表时不会清空已有课程。
- 同一时刻最多存在一个课程列表请求。
- 401/404 只触发一次清理与跳转；其他错误不会跳转登录页。
- 会话失效提示不持久化到 URL 或浏览器存储，并在下一次登录动作开始时清除。
- 课程条目在本切片没有可点击控件。
- 当前页面不新增浏览器持久化数据。

## Test Strategy

### 自动化检查

- `npm run typecheck`：TypeScript strict 检查通过。
- `npm run test -- --run`：Vitest 全部通过。
- `npm run build`：生产构建输出到 `frontend/dist`。
- `pytest`：后端 API 与静态托管测试保持通过。

### 关键测试

| 范围 | 输入与动作 | 预期 |
|---|---|---|
| API 封装 | 使用会话标识调用 `listEvaluations` | 请求 `/api/sessions/{id}/evaluations` 并返回摘要数组 |
| 无会话 | 无本地会话打开 `/evaluations` | 跳转 `/login`，不请求列表 |
| 正常列表 | 返回多门课程 | 按顺序展示全部课程、教师和状态 |
| 状态规范化 | `null`、空字符串、已知和未知状态 | 空值显示“未评”，非空值原样显示 |
| 空列表 | 返回 `[]` | 显示“暂无评教课程”，不显示错误 |
| 初始加载 | 请求未完成 | 显示加载状态，刷新不可重复触发 |
| 刷新成功 | 点击刷新返回新顺序和新状态 | 列表整体替换，旧数据不残留 |
| 刷新失败且已有列表 | 第二次请求返回网络错误或 5xx | 保留旧列表，显示页面内错误和重试 |
| 初始或空列表刷新失败 | 没有可显示课程时请求失败 | 显示错误状态而非“暂无评教课程” |
| 刷新后为空 | 第二次请求返回 `[]` | 显示空状态 |
| 请求防重 | 加载或刷新未完成时重复触发 | 只发送一个请求 |
| 会话失效 | 初始或刷新返回 401/404 | 清除会话、跳转登录页并显示过期提示 |
| 提示清除 | 在带过期提示的登录页刷新验证码、重建会话或提交登录 | 提示清除，登录流程继续 |
| 课程不可点击 | 渲染课程列表 | 条目内没有按钮、链接或跳转控件 |
| 登录回归 | 登录成功后进入 `/evaluations` | 不再依赖 `loginSucceeded` 导航状态，列表直接按会话加载 |

自动化测试通过 mock 课程接口返回匿名课程数据，不访问真实教务系统。

### 人工验收

1. 使用真实账号登录后，确认自动进入 `/evaluations` 并加载当前课程、教师和状态。
2. 在 360×800 和 390×844 视口检查课程名称可换行、状态完整显示、页面无横向溢出。
3. 点击“刷新”，确认按钮显示“刷新中...”且期间不能重复触发；完成后列表与教务系统一致。
4. 在已经显示列表后让接口请求失败，确认旧列表保留并显示错误与重试入口。
5. 将 `qfnu_session_id` 改为无效值后刷新列表，确认返回登录页并显示“登录已过期，请重新登录”。
6. 在登录页点击刷新验证码或提交登录，确认过期提示消失且登录正常继续。

## Decisions and Rationale

- **由后端响应决定页面是否可访问**：移除 `loginSucceeded` 临时状态后，刷新 `/evaluations` 和直接进入页面都按真实会话处理，避免页面状态与后端脱节。
- **使用短暂路由状态传递过期提示**：提示不需要持久化，也不应出现在 URL 中；路由状态足以完成一次跳转提示。
- **刷新失败保留旧列表**：用户已经看到的数据仍有参考价值，保留列表并显示错误比整页替换为空更安全。
- **课程条目暂不可点击**：列表和详情分开验收，本切片不提供虚假入口或详情占位页。
- **页面状态留在页面内**：当前只有一个列表页，不需要新增全局状态库或请求缓存层。

## References

- [课程列表需求](requirements.md)
- [React 前端重构路线图](../2026-12-20-react-frontend-rewrite/roadmap.md)
- [课程列表 API](../../backend/main.py#L83-L90)
- [课程摘要 schema](../../backend/schemas.py#L23-L29)
- [评教状态生成规则](../../core/evaluation_parser.py#L75-L91)
- [现有 HTTP 层](../../frontend/src/api/http.ts#L1-L94)
- [现有会话 API](../../frontend/src/api/sessions.ts#L1-L60)
- [现有登录页](../../frontend/src/features/login/LoginPage.tsx#L1-L260)
