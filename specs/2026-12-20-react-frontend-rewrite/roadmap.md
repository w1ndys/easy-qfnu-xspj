# React 前端重构路线图

- [x] react-login — 用户可在新的 React 登录页完成验证码登录、失败重试和会话自动恢复，并在成功后进入阶段性占位页 — depends on none — spec: [2026-12-20-react-login](../2026-12-20-react-login/requirements.md)
- [ ] react-evaluation-list — 用户可在新的 React 课程列表页查看课程与状态并进入详情 — depends on react-login
- [ ] react-evaluation-detail — 用户可在新的 React 详情页查看指标、逐项选择并应用分数预设 — depends on react-evaluation-list
- [ ] react-evaluation-submit — 用户可在新的 React 详情页确认摘要、提交评教并在返回列表后看到最新状态 — depends on react-evaluation-detail
