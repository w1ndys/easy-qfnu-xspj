# React 前端重构路线图

- [x] react-login — 用户可在新的 React 登录页完成验证码登录、失败重试和会话自动恢复，并在成功后进入阶段性占位页 — depends on none — spec: [2026-12-20-react-login](../2026-12-20-react-login/requirements.md)
- [x] react-evaluation-list — 用户可在新的 React 课程列表页查看课程、教师和状态并刷新列表 — depends on react-login — spec: [2026-12-20-react-evaluation-list](../2026-12-20-react-evaluation-list/requirements.md)
- [x] auth-session — 登录成功后由后端保存教务会话并向 React 前端签发认证密钥，后续受保护接口统一改用 Bearer 认证 — depends on react-login — spec: [2026-12-20-auth-session](../2026-12-20-auth-session/requirements.md)
- [x] react-evaluation-detail — 用户可从课程列表进入新的 React 详情页，查看指标、逐项选择并应用分数预设 — depends on auth-session — spec: [2026-12-20-react-evaluation-detail](../2026-12-20-react-evaluation-detail/requirements.md)
- [x] mobile-evaluation-experience — 评教详情页以拇指区底部主操作、底部确认抽屉和系统返回为主 — depends on react-evaluation-detail — spec: [2026-12-20-mobile-evaluation-experience](../2026-12-20-mobile-evaluation-experience/requirements.md)
- [x] demo-account — 用户无需真实教务账号即可进入隔离的演示会话，体验课程、详情、预设和提交 — depends on auth-session — spec: [2026-12-20-demo-account](../2026-12-20-demo-account/requirements.md)
- [x] react-evaluation-submit — 用户可在新的 React 详情页确认摘要、提交评教并在返回列表后看到最新状态 — depends on mobile-evaluation-experience — spec: [2026-12-20-react-evaluation-submit](../2026-12-20-react-evaluation-submit/requirements.md)
- [x] mobile-course-list — 课程列表以手势刷新、精简顶部导航和移动端触控习惯为主 — depends on mobile-evaluation-experience — spec: [2026-12-20-mobile-course-list](../2026-12-20-mobile-course-list/requirements.md)
- [x] mobile-login — 登录页以移动键盘、安全区、触控尺寸和输入体验为主 — depends on mobile-evaluation-experience — spec: [2026-12-20-mobile-login](../2026-12-20-mobile-login/requirements.md)
