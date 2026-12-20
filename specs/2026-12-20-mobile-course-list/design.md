# 移动端课程列表与下拉刷新

Feature Name: mobile-course-list
Spec Directory: 2026-12-20-mobile-course-list
Updated: 2026-12-20

## Description

本设计实现 [移动端课程列表需求](requirements.md)，在保持现有课程列表 API、状态规则和错误恢复不变的前提下：

- 使用 `antd-mobile` 已有的声明式 `PullToRefresh` 提供下拉刷新手势。
- 保留标题行右侧“刷新”作为键盘和无障碍兜底。
- 精简顶部栏目标签，保留品牌、可选“演示模式”、标题和低调退出登录。
- 复用全局移动端触控尺寸、字号、安全区和按压反馈变量。

不增加手势库、底部导航或新的业务入口。

## Architecture

```text
EvaluationListPage
├── PullToRefresh
│   └── shell
│       ├── brandBar
│       │   ├── brandIdentity：曲奇评教助手 + 可选“演示模式”
│       │   └── 退出登录
│       ├── titleRow
│       │   ├── h1：评教课程
│       │   └── 显式“刷新”
│       ├── refresh feedback / inline error
│       └── courseList / loading / empty / error states
```

`PullToRefresh` 包裹整个页面 shell，使用户在页面顶部任意位置向下拉动都能触发刷新。页面仍由窗口纵向滚动；现有列表数据、认证和路由逻辑不变。

## Shared Refresh Pipeline

`loadCourses()` 调整为返回 `Promise<boolean>`：

- `true`：请求成功，列表已替换或进入空状态。
- `false`：无 token、会话过期或请求失败，未产生成功结果。

两种刷新入口统一调用它：

```text
显式刷新按钮 -> loadCourses()
下拉刷新 onRefresh -> handlePullRefresh()
                       -> await loadCourses()
                       -> 记录本次下拉结果
```

共同规则：

- 使用现有 `requestInFlight` 与 `requestGeneration` 防止重复请求和迟到响应。
- 成功时以完整响应替换课程。
- 失败时保留已有课程并显示页面内错误。
- 401 清除 token/演示标志并携带过期提示跳转登录页。
- 请求结束前，显式刷新按钮和下拉刷新都禁用。

### Pull Result Text

`PullToRefresh` 需要 Promise 完成来结束刷新状态，但业务错误已在页面内处理，因此 `onRefresh` 不抛出异常。页面使用引用记录本次下拉结果：

```text
pullResultRef = "success" | "failure"
```

自定义 `renderText(status)`：

| 状态 | 文案 |
|---|---|
| `pulling` | 下拉刷新课程 |
| `canRelease` | 释放立即刷新 |
| `refreshing` | 正在刷新课程... |
| `complete` + success | 刷新完成 |
| `complete` + failure | 刷新失败，请查看页面提示 |

`completeDelay` 使用约 `400ms`，之后收起刷新头。失败详情继续由页面内 `role="alert"` 错误与“重试”展示，不只依赖短暂文案。

### Gesture Conditions

- `disabled={loading || loggingOut}`，请求和退出期间不响应手势。
- 列表不在页面顶部时由 `PullToRefresh` 的滚动父级检测保持正常滚动。
- 只使用纵向手势，不实现自定义横向手势。
- 下拉刷新仅调用课程列表请求，不触发详情或提交接口。

## Header Simplification

移除 `<p className={styles.kicker}>课程列表</p>`，标题区只保留：

```text
评教课程                         刷新
```

顶部品牌行保持：

```text
曲奇评教助手 | 演示模式           退出登录
```

没有返回按钮、底部 Tab、侧边菜单或额外按钮。真实会话不显示“演示模式”。

`brandBar` 保持单行；品牌身份允许收缩但文字不换行，退出登录保持固定。360 像素下所有内容必须落在视口内。

## Mobile Styling

复用 `frontend/src/styles/global.css`：

```text
--touch-target-min: 44px
--touch-target-primary: 48px
--mobile-text-body: 16px
--mobile-text-action: 15px
--safe-bottom: max(12px, env(safe-area-inset-bottom))
```

调整：

- `.shell` 顶部适配 `env(safe-area-inset-top)`，底部使用 `var(--safe-bottom)`。
- 退出登录、显式刷新、重试按钮最小高度 `var(--touch-target-min)`。
- 课程链接整行最小高度至少 `64px`，保持全行可点击。
- 课程名称 `16px`，教师信息 `14px`，状态标签 `13px`。
- 按钮与课程链接增加 `touch-action: manipulation`。
- 课程链接继续使用 `:active` 背景反馈，不依赖 hover。
- 状态标签保持 `white-space: nowrap`，长课程名和教师名 `overflow-wrap: anywhere`。
- 错误提示和重试在 360 像素下允许错误文本换行，重试按钮不压缩文字。

## State and Accessibility

- 主容器保留 `aria-busy={loading}`。
- 初始加载与空列表刷新继续显示可访问的 `role="status"` 状态。
- 有旧列表时刷新显示隐藏的 `role="status"` 文本，避免只靠视觉刷新头。
- 失败继续使用 `role="alert"`。
- 显式“刷新”按钮保留 `aria-label`，显示进行中状态并禁用。
- `PullToRefresh` 不是唯一操作方式；键盘用户可聚焦显式刷新或重试。
- 课程链接仍输出完整课程、教师和状态可访问名称。
- `prefers-reduced-motion` 下不新增自定义动画；下拉刷新头动画由现有组件与系统配置处理。

## Demo Mode and Authentication

- 演示模式标识继续读取现有 `isDemoMode()`，位置移到新的 `brandIdentity` 内部。
- 退出登录继续调用现有 `logout()`，最终清理 token、演示标志并回登录页。
- 401 处理继续清理 token、演示标志并携带路由提示回登录页。
- 不新增列表相关的浏览器存储。

## Test Strategy

### Refresh Pipeline

- 显式刷新仍覆盖成功替换、空结果、失败保留旧列表、初始失败、重复点击和 401。
- 下拉刷新与显式刷新共用 `loadCourses()`；下拉成功替换列表，失败保留列表并显示错误。
- 请求进行中即使再次触发下拉或显式刷新，也只发送一个列表请求。
- 下拉结果文案在成功和失败时分别显示对应完成文案。
- 会话过期时下拉刷新不显示“刷新完成”，而是跳转登录页。

### PullToRefresh Integration

- 页面渲染实际 `PullToRefresh` 容器并传入 `onRefresh`、禁用状态和自定义文案。
- 可通过组件触发 `onRefresh` 的测试验证共享请求流程；真实触摸下拉在浏览器中人工验证。
- 测试环境不以模拟样式布局代替移动端视觉验收。

### Header and States

- 页面不再渲染“课程列表”小标签。
- 顶部保留“曲奇评教助手”、演示模式条件和“退出登录”。
- 标题行保留“评教课程”和显式“刷新”。
- 演示模式、真实会话、退出和 401 回归保持通过。
- 课程顺序、空状态、未知状态和课程链接行为保持通过。

### Manual Acceptance

1. 在 `360 × 800` 打开课程列表，滚动到页面顶部并向下拉动。
2. 下拉超过阈值后松手，应显示“正在刷新课程...”并只发出一个列表请求。
3. 刷新成功后列表整体替换；空响应显示“暂无评教课程”。
4. 拦截列表接口后再次下拉，应保留旧列表、显示页面内错误和“重试”，下拉头最终显示失败文案。
5. 列表向下滚动后拖动页面，应保持正常滚动，不误触发刷新。
6. 用键盘聚焦标题行“刷新”并触发，应与下拉刷新行为一致。
7. 检查顶部只有品牌/演示模式/退出登录与“评教课程/刷新”两层，无“课程列表”小字、底部导航或横向滚动。

## Decisions and Rationale

- **使用已有声明式 PullToRefresh**：项目已依赖 `antd-mobile`，不需要新增手势库或复制滚动与回弹逻辑。
- **保留显式刷新**：下拉手势无法被键盘和部分辅助技术可靠使用，文字按钮是必要兜底。
- **刷新结果通过 `Promise<boolean>` 共享**：避免下拉与按钮各维护一套加载、错误和 401 逻辑。
- **失败不抛出到 PullToRefresh**：错误由页面内持久提示承载，刷新头只提供短反馈，避免未处理的 Promise 拒绝。
- **移除栏目标签而非主标题**：减少一层小号文字，同时保留清晰的页面语义。
- **不新增底部导航**：课程列表是当前唯一主流程，顶部轻量操作已足够。

## References

- [课程列表移动端需求](requirements.md)
- [当前课程列表](../../frontend/src/features/evaluations/EvaluationListPage.tsx)
- [当前列表样式](../../frontend/src/features/evaluations/EvaluationListPage.module.css)
- [全局移动端变量](../../frontend/src/styles/global.css)
- [详情移动端设计](../2026-12-20-mobile-evaluation-experience/design.md)
- [antd-mobile PullToRefresh 类型](../../frontend/node_modules/antd-mobile/es/components/pull-to-refresh/pull-to-refresh.d.ts)
