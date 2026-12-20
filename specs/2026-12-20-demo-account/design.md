# 内置演示账号与隔离演示会话

Feature Name: demo-account
Spec Directory: 2026-12-20-demo-account
Updated: 2026-12-20

## Description

本设计实现 [演示账号需求](requirements.md)：在不修改真实教务登录和业务接口协议的前提下，增加一键演示入口、内存 Demo 教务客户端和“演示模式”标识。

演示登录直接创建普通 Bearer 认证会话，但认证会话绑定 `DemoJwClient`。所有受保护接口继续使用现有的详情、预设和提交路由，由 Demo 客户端在内存中返回固定课程并维护提交状态，不访问真实教务系统。

## Architecture

```mermaid
flowchart LR
    Login["登录页“使用演示账号”"] -->|"POST /api/auth/demo-login"| DemoAPI["FastAPI 演示登录接口"]
    DemoAPI -->|"新建 DemoJwClient"| Auth["AuthSessionStore"]
    Auth -->|"Bearer token"| Protected["现有 /api/evaluations... 接口"]
    Protected --> Demo["DemoJwClient 内存实现"]
    Demo --> List["3 门演示课程"]
    Demo --> Detail["5 个指标与预设"]
    Demo --> Submit["会话内“已提交”状态"]
```

职责边界：

- 后端 `DemoJwClient` 实现现有教务客户端所需方法；不调用真实 `JwClient` 网络方法。
- 认证存储继续使用 `AuthSessionStore`、2 小时滑动 TTL 和每会话锁。
- 前端只新增演示登录入口和模式标识，不建立第二套请求或鉴权协议。
- 演示提交状态只存在于当前 `DemoJwClient` 实例，不持久化。

## Backend Demo Client

新增 `backend/demo_client.py`：

```text
DemoJwClient
  fetch_captcha()
  login(account, password, captcha)
  check_login_status()
  list_evaluations()
  get_evaluation_detail(course_id)
  build_preset(course_id, target_score)
  submit_evaluation(course_id, selections)
```

实现约束：

- 继承 `JwClient` 仅为保持客户端接口一致；覆盖所有本功能可能调用的方法。
- `fetch_captcha()` 返回固定 SVG data URI，`login()` 不在演示入口路径使用，两者均不发起网络请求。
- `session` 可继续使用父类创建的空 `requests.Session`，关闭时不访问网络。
- 所有课程、详情和预设使用 `core.evaluation_models` 数据结构。
- 预设复用 `core.evaluation_scoring.build_preset`。
- 提交复用 `core.evaluation_payload.build_submit_payload` 完成指标与选项校验。

### Demo Courses

固定 3 门课程，按以下顺序返回：

| ID | 演示课程 | 演示教师 | 初始状态 |
|---|---|---|---|
| `demo-0` | 演示课程 · 高等数学 | 演示教师 · 张老师 | 未评 |
| `demo-1` | 演示课程 · 大学英语 | 演示教师 · 李老师 | 已评 |
| `demo-2` | 演示课程 · 程序设计 | 演示教师 · 王老师 | 已提交 |

每个演示会话保存一份独立的 `course_statuses` 映射。`list_evaluations()` 每次都根据当前映射创建摘要，因此提交后能返回新状态。

### Demo Detail

每门课程使用相同的 5 个模拟指标，每个指标 20 分：

```text
1. 师德师风
2. 教学准备
3. 教学内容
4. 教学方法
5. 教学效果
```

每个指标提供 5 个选项：

| 选项 | 分值 |
|---|---|
| 优秀 | 20 |
| 良好 | 16 |
| 中等 | 14 |
| 及格 | 12 |
| 不及格 | 8 |

最低总分正好为 `40`，最高为 `100`，可用于验证现有全部整十档与 `98`、`89` 预设以及目标/实际分数不一致反馈。

详情默认选择第一个选项，总分由公共 `calculate_total` 计算。演示详情不包含任何真实课程、教师、学号或教务参数。

### Demo Submission

`submit_evaluation(course_id, selections)`：

1. 读取当前演示详情。
2. 调用 `build_submit_payload(detail, selections)` 校验全部指标和选项。
3. 校验失败时抛出既有 `JwClientError` 语义，状态不变。
4. 校验成功后把当前会话的课程状态设为“已提交”，返回“保存成功”。

不构造真实教务请求，不调用 `requests.Session.post`。

## Demo Login API

新增无请求体接口：

```text
POST /api/auth/demo-login
```

处理流程：

1. 创建新的 `DemoJwClient`。
2. 用当前 UTC 时间创建 `ClientSession`。
3. 调用 `auth_session_store.create(session)` 生成普通 Bearer token。
4. 返回：

```json
{
  "token": "...",
  "expires_at": "...",
  "is_demo": true
}
```

`AuthTokenResponse` 增加 `is_demo: bool = False`：

- 真实登录返回 `is_demo: false`。
- 演示登录返回 `is_demo: true`。
- 该字段只用于前端显示描述，不参与后端授权；后端仍只根据 Bearer token 查找会话。

演示登录不创建 `PendingLoginStore` 会话，不请求验证码，不调用真实 `JwClient` 方法。

## Auth Session Lifecycle

- 每次调用演示登录创建一个全新 `DemoJwClient` 和 token。
- 同一会话内刷新页面或继续访问详情使用同一个 token 和内存状态。
- 两个不同演示 token 的提交状态互不影响。
- 退出登录删除认证会话；`close_client_session` 关闭客户端对象。
- token 2 小时未活动后由现有认证 store 清理。
- 后端重启后内存会话全部消失，新的演示登录恢复初始课程状态。

## Frontend Authentication Storage

`frontend/src/api/authToken.ts` 增加不参与鉴权的演示标志：

```text
qfnu_demo_mode
```

规则：

- 设置为 `"1"` 表示当前标签页为演示会话。
- `sessionStorage["qfnu_auth_token"]` 仍是唯一认证凭据。
- `setAuthToken` 只处理 token；登录响应处理统一写入或清除演示标志。
- `clearAuthToken()` 同时删除 token 和 `qfnu_demo_mode`，因此退出、401 和会话失效都会清除演示标识。
- 真实 `login()` 收到 `is_demo: false` 时删除遗留演示标志。
- 演示模式判断不能替代 token 检查；没有 token 时仍按未登录处理。

## Frontend API

`frontend/src/api/auth.ts`：

```text
AuthTokenResponse {
  token
  expires_at
  is_demo?: boolean
}

startDemoLogin()
  -> POST /api/auth/demo-login
  -> setAuthToken(response.token)
  -> setDemoMode(true)
```

`login(payload)` 在真实登录成功后调用 `setDemoMode(data.is_demo === true)`，确保切换真实账号时清除旧演示标志。

## Login Page Entry

`LoginPage` 增加独立状态：

| 状态 | 用途 |
|---|---|
| `demoSubmitting` | 演示登录请求是否进行中 |
| `demoError` | 演示登录失败信息 |

在真实登录主按钮下方、“重新创建会话”上方增加次级入口：

```text
使用演示账号
无需教务账号，可体验完整评教流程
```

行为：

- 使用文本按钮或轻描边次级按钮，视觉权重低于真实登录主按钮。
- 仅由 `demoSubmitting` 禁用，不受真实验证码加载、失败或重新创建会话状态影响。
- 点击后清除登录过期路由提示，显示“正在进入演示模式...”。
- 成功写入 token 与演示标志并导航 `/evaluations`。
- 失败恢复按钮并显示中文 `role="alert"` 错误，账号、密码和验证码输入保持不变。
- 不改变真实登录表单、验证码和错误恢复逻辑。

## Demo Mode Indicator

课程列表页和评教详情页的品牌区域增加一个简单文字标识：

```text
曲奇评教助手  演示模式
```

- 使用次级文字颜色，不使用大色块或横幅。
- 仅在 `isDemoMode()` 为真时渲染。
- 列表页仍保留退出登录；详情页仍只显示品牌与标识，不增加导航。
- 真实会话不渲染该标识。
- 退出或 401 清除 token 时同时移除标识。

## Error Handling

| 场景 | 行为 |
|---|---|
| 演示登录 API 不可用或网络失败 | 登录页显示中文错误，停留登录页，允许重试 |
| 演示会话 token 失效 | 按现有 401 流程清除 token、演示标志并回登录页 |
| 演示详情 ID 无效 | 返回既有 400“课程不存在” |
| 演示提交缺少选择或选项无效 | 返回与真实接口一致的 400 中文错误，状态不变 |
| 多次点击演示入口 | 只发送一次演示登录请求 |
| 用户退出演示 | 删除服务端会话，同时清除本地 token 和演示标志 |

## Test Strategy

### Backend

- `DemoJwClient` 返回固定 3 门课程和 5 个指标；不调用真实网络方法。
- 预设输出与 `core.evaluation_scoring` 一致。
- 提交校验失败状态不变；成功后当前会话状态变为“已提交”。
- 演示登录返回 `is_demo: true` 和普通 token；无 cookie、账号或密码。
- 完整接口流程：demo-login → list → detail → preset → submit → list 显示已提交 → logout 后 401。
- 两个演示会话状态隔离。
- 真实登录响应仍为 `is_demo: false`。

### Frontend

- `startDemoLogin` 写入 token 与演示标志；真实登录清除演示标志。
- logout 和 authorizedRequest 401 同时清除演示标志。
- 登录页演示入口在真实验证码加载/失败时仍可操作；忙碌禁止重复；成功导航；失败保留输入。
- 列表页和详情页仅在演示标志存在时显示“演示模式”。
- 真实登录不显示演示标识。
- 原有真实登录、验证码、详情、预设、提交摘要测试全部保持通过。

### Manual Acceptance

1. 打开登录页，不输入任何真实账号信息，点击“使用演示账号”。
2. 应进入 `/evaluations` 并看到“演示模式”及 3 门演示课程。
3. 进入不同状态演示课程，验证详情、预设与手动选择。
4. 对一门演示课程完成提交，返回列表后应显示“已提交”。
5. 退出后重新进入演示模式，状态应恢复为初始数据。
6. 真实登录后不应出现“演示模式”，并可正常获取真实验证码。

## Decisions and Rationale

- **一键演示入口**：避免验证码和真实凭据，同时不污染真实登录表单。
- **复用 AuthSessionStore 与 Bearer API**：演示模式只替换后端教务客户端，不复制认证和业务接口。
- **每次登录创建独立 Demo 客户端**：多个验收会话互不影响，退出或重启自然清理。
- **演示标志与鉴权分离**：`is_demo` 只控制文案；token 仍是唯一认证依据，篡改标志不能越权。
- **固定匿名数据**：明确标注演示课程与教师，避免被误认为真实教务信息。

## References

- [演示账号需求](requirements.md)
- [认证会话 API](../../backend/main.py)
- [会话存储](../../backend/session_store.py)
- [核心评教模型](../../core/evaluation_models.py)
- [核心评分算法](../../core/evaluation_scoring.py)
- [提交 payload 校验](../../core/evaluation_payload.py)
- [前端认证 API](../../frontend/src/api/auth.ts)
- [前端 token 存储](../../frontend/src/api/authToken.ts)
- [登录页](../../frontend/src/features/login/LoginPage.tsx)
