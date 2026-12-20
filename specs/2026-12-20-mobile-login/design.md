# 移动端登录键盘与表单体验

Feature Name: mobile-login
Spec Directory: 2026-12-20-mobile-login
Updated: 2026-12-20

## Description

本设计实现 [移动端登录需求](requirements.md)，在不改变真实登录、演示登录、验证码刷新和会话重建业务逻辑的前提下，优化登录页的移动端操作：

- 账号 → 密码 → 验证码使用 Next/Done 键盘顺序。
- 验证码 Done 通过表单原生提交入口触发登录。
- 真实登录、演示登录和重新开始登录共享忙碌互斥。
- 使用动态视口、安全区、移动端触控尺寸和可读字号。
- 将“重新创建会话”改为面向用户的“重新开始登录”。

## Keyboard Flow

登录页已有账号、密码、验证码三个输入 ref 和表单 `onSubmit`。

### Account

```text
Enter / Next
  -> preventDefault
  -> 聚焦密码输入框
```

不提交表单。

### Password

```text
Enter / Next
  -> preventDefault
  -> 聚焦验证码输入框
```

不提交表单。

### Captcha

```text
Enter / Done
  -> preventDefault
  -> 仅在验证码已加载、登录操作不忙碌时调用 form.requestSubmit()
```

行为约束：

- 所有键盘处理先检查 `event.nativeEvent.isComposing`，输入法组合期间不移动焦点或提交。
- 账号和密码只处理真正的 Enter/Next，不通过字符输入触发。
- 验证码未加载、真实验证码正在刷新、真实登录或演示登录进行中时，不调用 `requestSubmit()`。
- `requestSubmit()` 继续走现有表单 `onSubmit` 和字段校验，不复制登录请求逻辑。
- 输入框在提交忙碌时禁用，因此禁用状态下不会接收键盘提交。
- `enterKeyHint` 保持账号/密码为 `next`、验证码为 `done`。
- 输入字号保持 `16px`，避免 iOS 聚焦时自动放大。

## Login Action Exclusivity

页面有两个认证入口和一个会话恢复入口：

| 操作 | 触发 |
|---|---|
| 真实登录 | 表单提交 |
| 演示登录 | “使用演示账号” |
| 重新开始登录 | 原“重新创建会话” |

统一忙碌条件：

```text
authBusy = submitting || demoSubmitting
```

规则：

- `submitting` 期间，演示按钮、输入框、验证码刷新和重新开始登录全部禁用。
- `demoSubmitting` 期间，真实表单提交、输入框、验证码刷新和重新开始登录全部禁用。
- 真实验证码初始加载或加载失败不算 `authBusy`；演示入口仍可独立触发，保持已验收行为。
- 验证码刷新/重新开始登录使用原有 `isBusy` 判断，并纳入 `demoSubmitting`。
- 输入框的 `disabled` 从仅 `submitting` 扩展为 `authBusy`。
- 真实登录主按钮禁用条件为 `!isReady || demoSubmitting`；`Button` 自带 `loading={submitting}`。
- 演示按钮显示 `aria-busy` 和“正在进入演示模式...”。

## Dynamic Viewport and Safe Areas

登录页不使用固定定位，所有内容处于可滚动文档流：

```css
.page {
  min-height: 100vh;
  min-height: 100svh;
  min-height: 100dvh;
}

.shell {
  min-height: 100svh;
  min-height: 100dvh;
  padding:
    max(20px, env(safe-area-inset-top))
    24px
    max(20px, var(--safe-bottom));
}
```

- 使用 `svh` 作为兼容兜底，`dvh` 跟随移动浏览器地址栏和软键盘后的动态视口。
- 页面不设置固定高度或 `overflow: hidden`，保证软键盘弹出时仍可滚动到当前字段。
- `.brandBar` 底部间距从桌面式 `clamp(36px, 8vh, 56px)` 缩小为 `clamp(24px, 5svh, 40px)`。
- `.form` 间距从 `18px` 调整为 `16px`，`.officialNote` 顶部间距缩减。
- 桌面宽屏仍保持最大 `420px` 单列，不新增侧栏。

## Mobile Touch and Typography

复用全局变量：

```text
--touch-target-min: 44px
--touch-target-primary: 48px
--mobile-text-action: 15px
--safe-bottom: max(12px, env(safe-area-inset-bottom))
```

调整：

- 主登录按钮保持 `48px`。
- 演示按钮保持 `48px`，增加 `touch-action: manipulation`。
- 验证码预览保持 `48px` 高，增加按压反馈和 `touch-action: manipulation`。
- 次要“重新开始登录”最小高度 `44px`，使用居中内联布局。
- 错误重试最小高度 `44px`。
- 字段提示、字段错误、验证码状态从 `12px` 提升到 `13px`。
- 错误横幅正文从 `13px` 提升到 `14px`。
- 底部说明文字从 `12px` 提升到 `13px`。
- 主要按钮继续使用现有黑白灰简洁视觉，不增加卡片或阴影。

## Copy Changes

按钮：

```text
重新创建会话 -> 重新开始登录
```

行为保持完全一致：

- 清除当前待登录上下文。
- 请求新的待登录会话和验证码。
- 保留账号和密码。
- 清空验证码。
- 清除登录过期路由提示。

其他用户可见文案保持：

- “使用演示账号”
- “无需教务账号，可体验完整评教流程”
- “登录并获取课程”
- 字段错误与后端中文错误

不向界面暴露 `login_id`、token、cookie 或接口路径。

## Auth Behavior Preservation

以下路径不修改：

- 初始化待登录会话、验证码刷新和自动重建。
- 登录 400/404/503、网络、超时和字段校验。
- 演示登录独立请求、演示标志存储和导航。
- 账号、密码、验证码只保存在页面内存。
- 登录成功写入 token 后导航 `/evaluations`。

键盘逻辑只负责移动焦点或调用原生 `requestSubmit()`，不直接调用 `login()`。

## Test Strategy

### Keyboard

- 账号按 Enter：焦点到密码，登录未调用。
- 密码按 Enter：焦点到验证码，登录未调用。
- 验证码就绪时按 Enter：表单提交，调用一次登录并导航。
- 验证码加载中按 Enter：登录未调用。
- 输入法组合期间不移动焦点、不提交。
- 提交中或演示登录中按 Enter：不产生第二个认证请求。

### Touch and Structure

- 主按钮、演示按钮、验证码、重新开始和重试的可访问名称保持正确。
- 按钮文案改为“重新开始登录”，原行为测试全部更新。
- 演示登录、错误提示、账号密码保留、验证码清空和过期提示清除回归。
- 代码检查确认主要操作使用至少 44/48px 尺寸、安全区变量和动态视口。

### Manual Acceptance

1. 在 `360 × 800` 打开 `/login`，确认无横向滚动。
2. 聚焦账号输入框，按键盘 Next 进入密码，再按 Next 进入验证码。
3. 验证码未加载时按 Done，确认不提交。
4. 验证码就绪且三项完整时按 Done，确认只提交一次并进入列表。
5. 在真机弹出软键盘，确认当前字段可滚动可见、主按钮不被固定层遮挡。
6. 点击“重新开始登录”，确认账号密码保留、验证码清空并加载新验证码。
7. 点击“使用演示账号”，确认仍可独立进入演示会话。
8. 检查错误、提示与底部说明字号明显增大，触控按钮有按压反馈。

## Decisions and Rationale

- **原生 `requestSubmit()` 而非直接调用登录函数**：继续复用表单校验、提交锁和错误处理。
- **显式 Next 焦点顺序**：移动浏览器默认 Enter 行为不一致，主动聚焦下一字段更可预测。
- **检查输入法组合状态**：避免中文或其他 IME 在组合确认时误触焦点移动或提交。
- **统一认证忙碌状态**：真实登录和演示登录互斥，避免并行获取/覆盖 token。
- **动态视口加文档流**：比固定底部按钮更适合软键盘场景，不遮挡输入。
- **仅改文案不改接口**：降低“重新创建会话”的理解成本，同时保留已验收恢复机制。

## References

- [移动端登录需求](requirements.md)
- [当前登录页](../../frontend/src/features/login/LoginPage.tsx)
- [当前登录样式](../../frontend/src/features/login/LoginPage.module.css)
- [登录流程 hook](../../frontend/src/features/login/useLoginFlow.ts)
- [全局移动端变量](../../frontend/src/styles/global.css)
