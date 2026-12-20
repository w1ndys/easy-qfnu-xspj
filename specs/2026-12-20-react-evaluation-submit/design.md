# React 评教确认与提交

Feature Name: react-evaluation-submit
Spec Directory: 2026-12-20-react-evaluation-submit
Updated: 2026-12-20

## Description

本设计实现 [评教提交需求](requirements.md)，在现有评教详情、手动选择和分数预设之后加入最终确认与提交路径。用户核对课程、教师、当前总分和每个指标的选择后，可以确认提交当前课程；成功后返回课程列表并重新获取教务系统最新状态。

本切片只扩展前端调用现有的 `POST /api/evaluations/{course_id}/submit`。不修改后端 payload、评分、认证、重试策略或教务解析。

## Architecture

```mermaid
flowchart LR
    Detail["EvaluationDetailPage"] -->|"点击提交评教"| Summary["确认提交摘要层"]
    Summary -->|"确认"| SubmitAPI["Bearer POST /api/evaluations/{course_id}/submit"]
    SubmitAPI --> Session["AuthSessionStore"]
    Session --> Jw["JwClient.submit_evaluation"]
    Jw --> QFNU["教务系统"]
    Summary -->|"ok: true"| List["/evaluations 重新挂载"]
    List -->|"GET /api/evaluations"| ListAPI["课程列表接口"]
```

职责边界：

- `EvaluationDetailPage` 持有当前选择、当前总分、提交摘要和提交状态。
- 共享确认组件负责模态语义、取消/确认按钮、键盘处理和忙碌状态。
- `frontend/src/api/evaluations.ts` 负责向当前课程提交接口发送选择字典。
- 课程列表页继续负责重新加载和展示教务系统返回的列表；本切片不向列表传递本地“已提交”状态。
- 提交结果只来自教务系统响应，不写入浏览器持久化存储。

## Frontend API

`frontend/src/api/evaluations.ts` 增加：

```text
EvaluationSubmitResponse {
  ok: boolean
  message: string
}
```

新增函数：

```text
submitEvaluation(courseId, selections)
  -> POST /api/evaluations/{encodeURIComponent(courseId)}/submit
  -> body: { selections }
```

函数继续通过 `authorizedRequest` 自动附加 Bearer token。该写请求只有一次明确调用；请求层和页面都不自动重试提交。

## Reusable Confirmation Layer

现有详情页已有一个页面内 `100` 分确认层。本切片将它提取为当前评价功能内的小型确认组件 `EvaluationConfirmDialog`，并由以下两处复用：

| 使用位置 | 标题 | 内容 | 操作 |
|---|---|---|---|
| `100` 分预设 | “应用 100 分预设？” | 满分风险说明 | 取消 / 继续 |
| 评教提交 | “确认提交” | 完整提交摘要和可能的错误 | 取消 / 确认提交；失败后为“重试提交” |

组件职责：

- 渲染遮罩、`role="dialog"`、`aria-modal="true"`、标题和说明关联。
- 打开时焦点进入“取消”按钮；后台控件全部禁用。
- 空闲时允许“取消”和 `Escape` 关闭；忙碌时忽略 `Escape` 并禁用两个按钮。
- 忙碌时显示传入的“正在提交评教...”状态。
- 接收并显示页面内 `role="alert"` 错误。
- 不渲染任何业务决策；是否允许提交、是否重试和错误文案仍由详情页决定。

该组件继续使用浅色遮罩、白色表面、细边框和当前颜色变量，不引入 `antd-mobile` 的命令式渲染接口，避免 React 19 下 Promise 不结算造成状态锁。

## Detail Page State

`EvaluationDetailPage` 在现有状态上增加：

| 状态 | 用途 |
|---|---|
| `submitDialogOpen` | 提交摘要层是否打开 |
| `submitting` | 提交请求是否进行中 |
| `submitError` | 摘要层内的提交失败信息 |
| `submitValidationError` | 未完成全部指标时，提交入口附近的提示 |
| `submissionInFlight` 引用 | 在状态更新前同步阻止重复提交 |

现有 `requestGeneration` 继续用于忽略卸载或课程变化后的旧响应。`presetInteractionInFlight` 和新 `submissionInFlight` 互斥检查，确保预设请求与提交请求不能并行。

页面定义统一的 `backgroundLocked`：

```text
backgroundLocked =
  confirming100 || submitDialogOpen || submitting || presetTarget !== null
```

`backgroundLocked` 为真时：

- 全部预设按钮和评价选项禁用。
- “提交评教”按钮禁用。
- “返回课程列表”不渲染为可操作链接。
- 预设和手动选择入口拒绝执行。

## Submission Summary

页面内使用一个纯函数生成摘要：

```text
buildSubmissionSummary(indicators, selections)
  -> { complete: boolean, items: SelectionSummaryItem[] }
```

每个摘要项包含：

```text
indicator_id, indicator_title, option_label, score
```

生成规则：

- 按后端指标顺序遍历全部指标。
- 每个指标从当前 `selections` 查找对应有效选项。
- 任一指标缺少有效选项时，`complete` 为 `false`。
- 摘要总分使用页面当前展示的 `totalScore`，与详情页总分保持一致。

### Entry Interaction

评教详情成功后，指标列表下方显示一条分隔区域和全宽主按钮“提交评教”。

点击“提交评教”：

1. 页面检查详情已加载且当前没有预设、确认或提交请求。
2. 未完成全部指标时，在提交区域显示“请先完成全部评价指标”，不打开摘要层，不发请求。
3. 摘要完整时，清除旧校验提示并打开“确认提交”摘要层。

### Dialog Content

摘要层从上到下显示：

```text
确认提交

课程：课程名称
教师：教师名称
总分：98 分

1. 师德师风    优秀    10 分
2. 教学准备    优秀    10 分
...

[取消] [确认提交]
```

- 标题固定为“确认提交”。
- 课程名、教师名和总分位于摘要顶部。
- 全部指标使用有序列表，每项显示“序号 + 指标名称”、选中选项名称和分值。
- 长内容区域独立滚动；摘要头和操作区保持可见。
- 摘要层最大高度不超过视口的约 `80%`，宽度与页面卡片宽度一致且不超过 `360px`。
- 提交失败时，错误显示在操作按钮上方，摘要内容仍保留且可滚动。

## Submit Lifecycle

用户在摘要层点击“确认提交”或失败后的“重试提交”时执行以下路径：

1. 检查当前不在提交中；否则直接忽略。
2. 设置同步引用锁和 `submitting = true`，清除上次 `submitError`。
3. 保持摘要层打开，显示“正在提交评教...”，禁用取消和确认按钮。
4. 调用 `submitEvaluation(courseId, selections)`。
5. 忽略卸载或课程变化后返回的旧响应。
6. 根据结果处理：

| 结果 | 页面动作 |
|---|---|
| HTTP 200 且 `ok: true` | 清除提交锁，`navigate("/evaluations", { replace: true })` |
| HTTP 200 且 `ok: false` | 保持摘要层和当前状态，显示 `message`；确认按钮变为“重试提交” |
| HTTP 400/404/503、超时、网络或格式错误 | 保持详情、选择、总分和摘要，显示 `ApiError` 中文消息 |
| HTTP 401 | 清除 token，跳转 `/login` 并携带登录过期提示 |

提交完成后只有当前代次仍有效时才释放状态锁。请求中不启动自动重试、自动重发或其他提交入口。

## Return to List

提交成功只执行一次路由替换，不附带本地提交状态：

```text
replace /evaluations/{course_id} -> /evaluations
```

详情页卸载后，路由挂载新的 `EvaluationListPage`；其现有挂载逻辑立即调用 `listEvaluations()` 获取教务系统最新列表。页面不显示额外的“提交成功”提示，不修改本地缓存，也不直接将某门课程标成“已提交”。

若列表请求失败，继续使用现有列表错误状态、重试和认证失效处理。

## Error Handling

| 场景 | 必须保持的状态 |
|---|---|
| 未完成全部指标 | 不打开摘要层；保持当前详情、选择和总分 |
| 摘要层取消或按 `Escape` | 不发提交请求；保持当前详情、选择和总分 |
| 提交忙碌时再次点击 | 只存在一个提交请求；摘要层保持打开 |
| 提交返回 `ok: false` | 保留摘要、详情、选择和总分；显示后端消息 |
| 提交返回非 401 HTTP/网络错误 | 保留 token、摘要、详情、选择和总分；显示错误 |
| 提交返回 401 | 清除 token 并回到登录页；不保留摘要层 |
| 提交成功但列表加载失败 | 列表显示自身错误与重试，不把失败伪装成空列表 |

## Styling and Accessibility

- 提交区域位于全部指标之后，使用顶部细分隔线，不新增浮动工具栏或阴影。
- “提交评教”使用全宽深色主按钮；提交中显示进行中文字并禁用。
- 摘要层继续使用页面已有的确认层视觉，不新增第三方组件或全局样式。
- 摘要列表长文本自动换行，分值固定不换行；360 像素下不出现横向滚动。
- 确认、取消和重试按钮均有明确中文可访问名称及 `:focus-visible` 样式。
- 摘要层打开后，背景中的链接、按钮、单选项全部不可操作。

## Test Strategy

### API 与共享确认层

- 提交 API 使用编码后的课程 ID、Bearer token 和 `POST { selections }` 请求体。
- 确认层支持标题关联、取消、`Escape`、忙碌时禁止关闭和错误展示。
- 原 `100` 分确认层切换到共享组件后，取消、确认和后续预设回归保持通过。

### 详情页提交

- 详情加载成功且选择完整时显示“提交评教”。
- 任一指标缺少有效选择时显示“请先完成全部评价指标”，不打开摘要、不发请求。
- 摘要按后端指标顺序显示课程、教师、总分、选项名称和分值。
- 取消摘要或按 `Escape` 不发请求，选择和总分不变。
- 确认提交时发送当前 `selections`；请求期间显示进度，禁用所有后台操作并阻止重复提交。
- `ok: true` 后导航到 `/evaluations`，不附带本地提交状态。
- `ok: false` 保留摘要并显示后端消息，按钮可重试；重试成功后正常返回列表。
- 400、404、503、超时和网络错误保留详情、选择和总分并显示中文错误。
- 提交 401 清除 token 并携带登录过期提示跳转。
- 卸载后迟到的提交响应被忽略。
- 提交过程不写入 `localStorage`，不向控制台输出账号、token 或完整提交内容。

### 列表刷新

- 从提交成功跳转列表时，列表组件挂载并重新调用 `listEvaluations()`。
- 新响应中的课程状态替换旧显示，不沿用提交前的内存状态。
- 列表刷新失败继续显示现有错误和重试。

### 人工验收

1. 进入未评课程，调整选择后点击“提交评教”，核对摘要内容与当前页面一致。
2. 取消摘要，确认选择和总分不变且没有提交请求。
3. 再次打开摘要并确认，观察“正在提交评教...”和禁用状态；成功后回到列表并看到重新加载后的状态。
4. 使用浏览器离线或拦截提交接口制造失败，确认摘要、选择和总分保留；恢复后重试。
5. 可安全使用教务系统拒绝的场景验证 `ok: false` 文案和重试；不要用真实课程反复提交作为界面测试。
6. 使用失效 token 点击确认提交，确认回到登录页并显示过期提示。
7. 在 `360 × 800` 查看长摘要，确认内部滚动、按钮可见且无横向滚动。

## Decisions and Rationale

- **提取当前评价模块的确认组件**：预设和提交都需要模态确认、Escape、忙碌禁用和错误展示；共享一个局部组件比复制两套遮罩逻辑更易维护。
- **提交入口放在指标之后**：用户自然完成全部指标选择后再提交，不需要额外浮动栏遮挡内容。
- **提交成功不携带本地状态**：列表状态只能来自教务系统；重新挂载列表并请求接口比本地修改状态更可靠。
- **失败后保持摘要层打开**：提交请求失败后用户无需重新打开摘要，可以直接核对并明确重试。
- **写请求只由用户显式重试**：提交可能有副作用，超时或 5xx 的结果不确定，自动重试可能重复写入。

## References

- [评教提交需求](requirements.md)
- [当前评教详情页](../../frontend/src/features/evaluations/EvaluationDetailPage.tsx#L60)
- [当前确认层样式](../../frontend/src/features/evaluations/EvaluationDetailPage.module.css#L280)
- [当前评教 API 封装](../../frontend/src/api/evaluations.ts#L48)
- [当前课程列表页](../../frontend/src/features/evaluations/EvaluationListPage.tsx#L20)
- [当前路由](../../frontend/src/app/router.tsx#L5)
- [后端提交接口](../../backend/main.py#L242)
- [JwClient 提交实现](../../backend/services/jw_client.py#L160)
