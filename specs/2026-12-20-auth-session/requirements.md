# Requirements Document

## Introduction

本功能重构 React 前端与 FastAPI 后端之间的认证边界。当前前端在登录前创建一个 `session_id`，把它保存在浏览器并放在 API 路径中；本功能改为：登录准备阶段使用短期 `login_id`，登录成功后由后端继续保存教务系统 cookie，向已登录前端签发随机认证密钥，后续受保护接口统一使用 `Authorization: Bearer <token>`。

本功能保持当前同域部署方式，不拆分域名、不增加 CORS。认证会话只保存在后端内存中，后端重启后用户需要重新登录。本功能先完成认证与后端受保护接口迁移，再恢复课程列表、详情和提交的前端实现。

## Glossary

- **待登录会话**：登录完成前由后端创建的临时上下文，持有当前教务会话的 cookie，并通过 `login_id` 关联验证码与登录请求。
- **登录标识**：后端为待登录会话签发的短期随机标识，仅用于登录准备、刷新验证码、重建会话和提交登录。
- **认证密钥**：教务登录成功后由后端签发给前端的随机不透明 token，用于后续受保护接口认证。
- **认证会话**：后端从认证密钥到用户教务会话（含教务 cookie 与 `requests.Session`）的服务端映射。
- **受保护接口**：课程列表、评教详情、分数预设、评教提交等需要已登录教务会话的 API。
- **上游**：曲阜师范大学强智教务系统。

## Requirements

### Requirement 1

**User Story:** AS 准备登录教务系统的学生, I want 登录前只使用临时登录上下文获取验证码和提交登录, so that 教务 cookie 始终由后端管理。

#### Acceptance Criteria

1. WHEN 用户打开登录页, THE 后端 SHALL 创建待登录会话、获取验证码并向当前页面返回短期 `login_id` 和验证码图片。
2. WHEN 用户刷新验证码, THE 前端 SHALL 携带当前 `login_id` 请求新验证码，THE 后端 SHALL 使用对应待登录会话的教务 cookie 获取新图片。
3. WHEN 用户重新创建登录会话, THE 前端 SHALL 放弃旧 `login_id` 并请求新的待登录会话与验证码。
4. WHEN 用户提交登录, THE 前端 SHALL 只在请求体中提交 `login_id`、账号、密码和验证码，THE 后端 SHALL 使用对应待登录会话向教务系统完成登录。
5. IF `login_id` 不存在、被替换或已过期, THE 后端 SHALL 拒绝本次验证码或登录请求，THE 登录页 SHALL 创建一个新的待登录会话和验证码，且不签发认证密钥。
6. WHILE 用户停留在登录流程中, THE 前端 SHALL 只把 `login_id` 保存在当前页面内存中，教务 cookie 只由后端保存。

### Requirement 2

**User Story:** AS 已成功登录的学生, I want 后端保存教务 cookie 并向前端签发认证密钥, so that 后续请求无需接触我的教务凭据。

#### Acceptance Criteria

1. WHEN 教务系统确认登录成功, THE 后端 SHALL 把该用户教务会话的 cookie 和请求会话保留在后端，并向当前前端签发一个新的认证密钥。
2. WHEN 后端签发认证密钥, THE 响应 SHALL 只包含认证密钥和过期时间，不包含教务 cookie、账号或密码。
3. THE 后端 SHALL 使用至少 256 位随机数生成认证密钥；每次成功登录 SHALL 生成与已有密钥不同的密钥。
4. WHEN 登录失败, THE 后端 SHALL 继续按现有登录错误语义返回结果，不创建认证会话，也不签发认证密钥。
5. WHEN 认证密钥签发完成, THE 后端 SHALL 使对应待登录会话失效，后续验证码刷新或重建只能创建新的待登录会话。
6. THE 后端 SHALL 只保存认证密钥的派生校验值，不把明文认证密钥写入日志或持久化文件。

### Requirement 3

**User Story:** AS 已登录学生, I want 使用认证密钥访问课程、详情、预设和提交接口, so that 后端可以可靠地代表我操作教务系统。

#### Acceptance Criteria

1. WHEN 前端调用课程列表、评教详情、分数预设或评教提交接口, THE 前端 SHALL 在 `Authorization: Bearer <token>` 中发送认证密钥，不再在 URL 中发送 `session_id`。
2. WHEN 后端收到携带有效认证密钥的受保护请求, THE 后端 SHALL 找到对应认证会话并使用其中的教务 cookie 请求上游。
3. IF 受保护请求没有认证密钥、密钥格式错误、密钥不存在或已过期, THE 后端 SHALL 返回 HTTP 401 和中文提示“登录已过期，请重新登录”，且 SHALL 保持零次上游请求。
4. WHILE 多个受保护请求使用同一认证密钥, THE 后端 SHALL 串行访问该认证会话的教务请求对象，避免并发请求破坏同一用户的教务会话状态。
5. WHEN 课程列表、详情、预设和提交接口迁移完成后, THE 后端 SHALL 继续提供原有业务响应结构，但从认证会话读取教务上下文，并在现有 `session_id` 路径上停止提供服务。

### Requirement 4

**User Story:** AS 使用评教服务的学生, I want 认证密钥按明确规则保存、过期和退出, so that 别人无法长期冒用我的登录状态。

#### Acceptance Criteria

1. WHEN 登录成功, THE 前端 SHALL 将认证密钥写入当前标签页的 `sessionStorage`；刷新页面时 TTL 内继续使用，关闭当前标签页后再次进入需要重新登录。
2. THE 前端 SHALL 在每次受保护请求中附带当前认证密钥，且 SHALL 不将认证密钥写入 `localStorage`、URL、控制台日志或页面错误文本。
3. WHEN 用户在 2 小时内通过受保护接口访问服务, THE 后端 SHALL 更新该认证会话的最后活跃时间并继续延长有效期。
4. WHEN 用户显式退出登录, THE 后端 SHALL 删除该认证会话及其教务 cookie，THE 前端 SHALL 清除 `sessionStorage` 中的认证密钥并回到登录页。
5. WHEN 受保护接口返回 HTTP 401, THE 前端 SHALL 清除认证密钥、停止继续发送受保护请求，并回到登录页显示“登录已过期，请重新登录”。
6. WHEN 后端进程重启, THE 后端内存中的认证会话 SHALL 全部失效；旧认证密钥再次使用时 SHALL 返回 HTTP 401，用户重新登录后可获得新密钥。

### Requirement 5

**User Story:** AS 登录中的学生, I want 区分教务系统临时异常和登录状态失效, so that 我无需因偶发上游 404 重复登录。

#### Acceptance Criteria

1. WHEN 课程列表或详情所需的教务只读 GET 请求返回 404、超时或瞬时连接失败, THE 后端 SHALL 在有限次数内自动重试，重试次数最多不超过 2 次。
2. WHEN 重试后仍然失败, THE 后端 SHALL 检查当前教务会话是否仍然有效。
3. IF 教务会话已失效, THE 后端 SHALL 删除该认证会话并返回 HTTP 401 中文提示“登录已过期，请重新登录”，THE 前端 SHALL 清除认证密钥并回到登录页显示该提示。
4. IF 教务会话仍然有效, THE 后端 SHALL 保留认证会话和认证密钥，并返回 HTTP 502 或 503 及中文提示“教务系统暂时不可用，请稍后重试”；THE 前端 SHALL 提示错误并允许重试当前操作，且 SHALL 不要求重新登录。
5. THE 自动重试 SHALL 只应用于只读 GET 操作；评教提交等写操作 SHALL 保持单次尝试，失败后返回明确错误并保留认证密钥，避免重复提交。
6. THE 后端返回给前端的错误 SHALL 使用明确中文说明，不暴露原始教务 URL、cookie 或认证密钥。

## 范围边界

- 本功能保持同域部署，FastAPI 继续提供 API 与构建后的前端静态文件。
- 认证会话与教务 cookie 只保存在后端内存，不新增 Redis、数据库或磁盘持久化。
- 不采用 JWT；认证密钥由后端状态吊销和续期。
- 本功能先完成后端认证协议、前端登录接入和受保护 API 迁移；暂停中的 React 课程列表 UI 在认证功能验收后恢复，并继续使用新的 Bearer API。
- 旧 React 登录规格中 `session_id` 的传输与存储方式由本规格替代；验证码、登录失败重试和表单体验保持不变。

<!-- source: conversation @2026-12-20 -->
