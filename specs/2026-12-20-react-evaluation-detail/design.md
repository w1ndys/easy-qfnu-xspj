# React 评教详情与分数预设

Feature Name: react-evaluation-detail
Spec Directory: 2026-12-20-react-evaluation-detail
Updated: 2026-12-20

## Description

本设计实现 [评教详情需求](requirements.md)，在现有课程列表与 Bearer 认证链路之后增加 `/evaluations/{course_id}` 详情页。用户可以从课程列表进入任意状态的课程，查看后端返回的指标和选项，手动调整选择，并通过后端生成 `100`、`98`、`90`、`89`、`80`、`70`、`60`、`50`、`40`、`30`、`20`、`10` 分预设组合。

本切片只覆盖查看、选择和应用预设。详情页不呈现提交操作，也不调用提交接口。现有后端详情与预设接口已经满足本切片的数据需求，不修改评分算法、教务协议或认证协议。

本规格同时替代课程列表规格中“课程条目不可点击”的阶段限制：列表条目现在作为详情页入口，其余课程展示、刷新和错误行为保持不变。

## Architecture

```mermaid
flowchart LR
    List["EvaluationListPage"] -->|"Link /evaluations/{course_id}"| Detail["EvaluationDetailPage"]
    Detail -->|"Bearer GET /api/evaluations/{course_id}"| DetailAPI["FastAPI 详情接口"]
    Detail -->|"Bearer POST /api/evaluations/{course_id}/preset"| PresetAPI["FastAPI 预设接口"]
    DetailAPI --> Session["AuthSessionStore"]
    PresetAPI --> Session
    Session --> Jw["JwClient 与核心评分模块"]
```

职责边界：

- `EvaluationListPage` 负责生成详情导航入口，不预加载详情。
- `EvaluationDetailPage` 负责单门课程的加载状态、当前选择、当前总分、预设交互和页面内错误。
- `frontend/src/api/evaluations.ts` 负责详情与预设的 HTTP 契约和 Bearer 请求。
- 后端继续负责课程有效性、详情解析、评分预设生成和教务会话错误映射。
- 当前选择只存在于详情页内存，不进入 `localStorage`、`sessionStorage` 或全局状态库。

## Routing and Navigation

新增路由 `/evaluations/:courseId`，由 `EvaluationDetailPage` 渲染。`courseId` 沿用课程列表返回的稳定索引字符串，前端只在构造 URL 时进行路径编码，不在页面内重新计算课程标识。

课程列表中的每个 `<li>` 内放置一个覆盖整行的 `<Link>`，目标为 `/evaluations/${encodeURIComponent(course.id)}`。链接的可访问名称同时包含课程名称、授课教师和状态；状态仍以独立文本显示。课程条目内不嵌套其他按钮或链接。

详情页顶部提供“返回课程列表”链接到 `/evaluations`。浏览器前进、后退和页面刷新由 React Router 与后端 SPA 回退共同支持。

## Frontend API

`frontend/src/api/evaluations.ts` 增加与后端响应一致的类型：

```text
EvaluationOption { option_id, label, score }
EvaluationIndicator { id, title, options[] }
EvaluationDetail {
  id, course_name, teacher_name,
  indicators[], selections{}, total_score
}
EvaluationPresetResponse { selections{}, total_score }
```

新增两个函数，均通过 `authorizedRequest` 自动携带 Bearer token：

| 函数 | 请求 |
|---|---|
| `getEvaluationDetail(courseId)` | `GET /api/evaluations/{encodeURIComponent(courseId)}` |
| `applyEvaluationPreset(courseId, targetScore)` | `POST /api/evaluations/{courseId}/preset`，请求体 `{ target_score }` |

接口 401 由 `authorizedRequest` 清除 token；页面仍按统一认证失效流程跳转登录页。404 只作为普通接口错误，不判定为登录失效。

## Page Model and State

`EvaluationDetailPage` 保持单页局部状态，不增加全局 store：

| 状态 | 用途 |
|---|---|
| `detail` | 当前课程详情及指标选项 |
| `selections` | 当前每个指标的选中项 |
| `totalScore` | 当前展示的总分 |
| `loading` | 初始详情请求是否进行中 |
| `loadError` | 初始详情请求错误 |
| `presetTarget` | 正在应用的预设目标；空闲时为 `null` |
| `presetError` | 最近一次预设失败信息 |
| `presetResult` | 最近一次预设成功反馈 |

页面使用请求代次标记隔离已卸载或已被新课程替换的旧响应。详情请求通过 `loading` 与引用标记阻止重复发送；预设请求通过 `presetTarget` 与引用标记阻止重复预设和请求期间的选项变更。预设确认框本身使用独立引用标记，避免连续点击打开多个确认框。

### Selection Normalization and Total

详情加载成功时，按后端指标和选项校验 `detail.selections`：

- 选中项存在于对应指标选项时，保留该 `option_id`。
- 选中项缺失或不属于该指标时，该指标保持未选择。
- 未被后端选择的指标不自动补选，避免前端虚构教务状态。
- 初始总分按规范化后的选择重新求和，确保展示的选择与总分一致。

用户手动改变选项时，只更新对应指标的选择，并用指标选项分值之和计算新的 `totalScore`，不发送网络请求。

预设成功时，以响应中的 `selections` 整体替换当前选择，并以响应中的 `total_score` 作为当前总分；这是唯一不经过前端重新求和的成功路径。之后用户再次手动选择时恢复本地求和。

页面内使用三个小函数处理纯计算，不建立通用评分框架：

- `normalizeSelections(detail, selections)`：生成可显示的当前选择。
- `calculateTotal(indicators, selections)`：求当前选择的两位小数总分。
- `formatScore(score)`：去掉无意义末尾零，例如 `10.00 → 10`、`8.50 → 8.5`、`8.25 → 8.25`。

## Page Experience

### Layout

页面继续复用浅灰背景、白色表面、深色文字、单一强调色和系统无衬线字体，不引入渐变、阴影或层层堆叠的卡片。内容宽度与列表页一致，最大 `420px`，左右 `24px` 内边距。

结构从上到下为：

```text
曲奇评教助手                    返回课程列表

评教详情
课程名称
授课教师：教师名称

当前总分                       20

[100 分] [98 分] [90 分] [89 分]
[80 分]  [70 分] [60 分] [50 分]
[40 分]  [30 分] [20 分] [10 分]
预设结果或错误提示

1  师德师风
   (•) 优   10 分
   ( ) 良    8 分

2  教学准备
   (•) 优   10 分
   ( ) 中    7 分
```

- 课程标题区突出课程名称，教师使用次级文字。
- 总分使用清晰的大号数字，单位“分”与标签同级显示。
- 预设使用四列等宽的轻量描边按钮网格，按目标分数从高到低排布；360 像素下仍可完整显示全部目标分数。
- 每个指标是一个 `<fieldset>`，指标标题作为 `<legend>`；选项使用原生单选输入和 `<label>` 行。
- 每个选项行左侧为单选控件与名称，右侧固定显示分值；长名称在左侧换行，分值不换行。
- 指标之间与选项之间只使用细分隔线，不把每个指标包装成独立浮层卡片。

### Interaction States

| 状态 | 页面表现 |
|---|---|
| 无 token | 跳转 `/login`，不显示详情主体，也不请求详情 |
| 详情加载中 | 显示加载指示和“正在加载评教详情...”，`main` 标记 `aria-busy` |
| 详情加载失败 | 显示页面内中文错误和“重试”，不显示空指标列表 |
| 详情加载成功 | 显示课程、总分、预设和全部指标 |
| 预设确认中 | `100` 分确认框覆盖页面，底层操作由模态框隔离 |
| 预设请求中 | 显示“正在应用 X 分预设...”，禁用预设按钮和选项控件，保留当前选择和总分可见 |
| 预设成功 | 更新选择与总分，在预设行下方显示成功反馈 |
| 预设失败 | 保留详情、选择和总分，在预设行下方显示 `role="alert"` 错误 |

成功反馈使用 `aria-live="polite"`：

- 实际总分等于目标时显示“已应用 X 分预设”。
- 实际总分与目标不同时显示“目标 X 分，实际 Y 分”。

手动改变选项时清除上一次预设成功反馈和预设错误，因为当前选择已经不再对应旧预设结果。

## Preset Interaction

用户点击预设后的完整路径：

1. 页面检查详情已加载且当前没有预设交互。
2. 目标为 `100` 时，页面通过页面内受控确认层显示满分风险提醒。取消或按 `Escape` 后保持所有状态不变且不请求接口。
3. 确认后记录目标分数，发送 `POST /api/evaluations/{courseId}/preset`。
4. 成功时整体替换选择和总分，并展示命中值的实际反馈。
5. 失败且不是 401 时保留失败前状态，显示后端中文错误；预设按钮恢复可用，点击同一或其他预设即可重试。

`100` 分确认框内容保持直接简短：

```text
标题：应用 100 分预设？
正文：满分组合可能不符合教务系统的提交限制，后续提交可能失败。确定继续应用吗？
操作：取消 / 继续
```

页面只说明已知风险；“本阶段不会提交评教”可由页面当前不含提交操作自然表达，不在确认框中增加额外按钮。

## Error Handling

详情页沿用现有 `ApiError` 中文消息和认证错误判定：

| 场景 | 状态变化 |
|---|---|
| 详情或预设返回 401 | 清除 token，跳转 `/login` 并携带登录过期提示 |
| 详情返回 400/404/503、超时、网络或响应格式错误 | 保留 token，显示页面内错误与重试 |
| 预设返回 400/404/503、超时、网络或响应格式错误 | 保留 token、详情、选择和总分，显示页面内预设错误 |
| `100` 分确认被取消 | 不发送请求，不改变现有状态 |
| 页面卸载后旧响应返回 | 忽略响应，不再更新页面状态 |

401 是唯一触发自动退出登录的错误。后端返回的“课程不存在”等 400/404 业务错误继续留在详情页，用户可返回课程列表。

## Styling Boundaries

- 复用 `frontend/src/styles/global.css` 已有颜色和字体变量。
- 新增 `EvaluationDetailPage.module.css`，不新增全局样式或第三方 UI 依赖。
- 链接、预设按钮、重试按钮和单选行都提供 `:focus-visible` 样式。
- 满足最小触控高度，禁用状态使用文字与属性双重表达。
- 长课程名、教师名、指标名和选项名使用 `min-width: 0` 与 `overflow-wrap: anywhere`，避免挤压总分和分值。

## Test Strategy

### API 封装

- 详情请求使用编码后的课程路径和 Bearer token。
- 预设请求发送 `POST`、`{ target_score }` JSON 和 Bearer token。
- 401 继续由共享请求层清除 token。

### 课程列表回归

- 每个课程条目对应唯一详情链接，链接路径编码课程标识。
- “未评”“已评”“已提交”和未知状态都生成相同详情入口。
- 原课程名称、教师、状态、刷新、错误保留与空状态测试继续通过。

### 详情页

- 无 token 跳转登录页且零详情请求。
- 初始加载显示加载状态；重复触发只发送一个请求。
- 按后端顺序显示指标、选项和分值，并按后端选择预选。
- 无效或缺失选择显示为未选，不补选且总分只累计有效选择。
- 手动切换选项立即更新选择和总分，不发送网络请求。
- 分值格式化去除无意义末尾零，并保留最多两位小数。
- 全部预设均调用对应目标分数；`100` 分取消时不请求、不改变状态，确认后才请求。
- 预设请求中禁用重复操作与选项变更；成功后整体替换选择并显示实际总分。
- 预设目标与实际不同时显示“目标 X 分，实际 Y 分”。
- 预设失败保留选择、总分和详情并显示错误；重试成功后可恢复。
- 详情初始失败显示错误与重试；401 清除 token 并携带过期提示跳登录页；404 不触发登录失效。
- 预设 401 同样清除 token 并跳转登录页。
- 返回课程列表链接正确导航；页面不写入 `localStorage`，不输出敏感请求内容。

### 后端回归

本切片不修改后端；现有认证、详情、预设、评分和解析测试继续作为回归门禁。若实现过程中发现真实接口与上述契约不一致，先回到设计阶段确认，不在前端规避或虚构业务规则。

### 人工验收

1. 登录后进入课程列表，点击不同状态课程，确认进入对应详情并可返回列表。
2. 核对指标、选项、初始选择和总分与后端响应一致；切换选项观察总分即时变化。
3. 在 `360 × 800` 视口检查无横向滚动、长文本换行、单选和按钮可操作。
4. 分别应用 `98`、`90`、`89`、`80`、`70`、`60`、`50`、`40`、`30`、`20`、`10` 分预设；应用 `100` 分预设时先取消再确认。
5. 当预设实际总分不同于目标时，确认页面同时显示目标与实际。
6. 拦截预设请求或切到离线后应用预设，确认原选择和总分保留；恢复后重试成功。
7. 使用失效 token 进入详情或应用预设，确认回到登录页并显示“登录已过期，请重新登录”。

## Decisions and Rationale

- **整行使用链接而非点击事件**：获得浏览器语义、键盘操作、右键复制链接和新标签页能力，且不需要在行内嵌套可点击控件。
- **页面持有选择和总分**：该状态只属于当前详情页，使用局部状态即可，避免为后续提交提前建立全局模型。
- **手动计算总分、预设信任后端**：手动变更只需对已展示的分值求和；预设组合由既有服务端评分规则生成，前端不复制组合算法。
- **使用原生单选控件**：互斥选项具有明确语义，便于屏幕阅读器和键盘操作，也避免为视觉重做一套复杂组件。
- **使用页面内受控确认层**：不依赖 `antd-mobile` 的命令式渲染接口，避免 React 19 下确认 Promise 不结算导致防重状态无法释放。
- **以细线和留白组织内容**：符合用户要求的简洁方向，减少卡片、阴影与颜色噪音，让指标和分值本身成为视觉重点。
- **继续区分 401 与 404**：认证过期必须重新登录，课程不存在或上游业务错误不能误清 token。

## References

- [评教详情需求](requirements.md)
- [课程列表页实现](../../frontend/src/features/evaluations/EvaluationListPage.tsx#L20)
- [前端受保护请求](../../frontend/src/api/http.ts#L88)
- [当前评测 API 封装](../../frontend/src/api/evaluations.ts#L10)
- [当前路由](../../frontend/src/app/router.tsx#L5)
- [后端详情接口](../../backend/main.py#L212)
- [后端预设接口](../../backend/main.py#L225)
- [JwClient 详情与预设](../../backend/services/jw_client.py#L138)
- [评分与预设算法](../../core/evaluation_scoring.py#L4)
- [认证失效判定](../../frontend/src/api/auth.ts#L25)
