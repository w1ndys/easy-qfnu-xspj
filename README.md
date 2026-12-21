# QFNU-Auto-XSPJ

曲阜师范大学、强智教务 2017 ，自动化一键学生评价、学生评教

## 特色功能

- 🌐 不依赖浏览器，使用 requests 库模拟登录，支持 Windows、Linux、Mac 多系统，就算是一块主板也能用哦！
- ⚡ 无需渲染页面，速度快的起飞，20 门评教 20 秒搞定！
- 📝 支持自动提交文字评价，默认是 A，可以手动修改
- 🎯 自动计算 90 分以上课程，可选指定课程提交
- 📊 高分课程默认 98.98 分，其余课程默认 89.99 分
- 🔑 输入账号密码即可使用，无需手动操作
- 📝 自带日志记录，方便查看运行情况
- 🔍 **支持突破教务限制覆盖提交，可以挽救不小心给老师打低分但无法修改的情况哦！**

## 环境依赖

- Python 3.10-3.12
- 不能超过 3.12，作者只在 3.12 下测试过，其他版本未测试

## 使用方法

### 环境配置

1. 创建虚拟环境

```bash
python -m venv venv
```

2. 激活虚拟环境

在 Windows 下

```cmd
venv\Scripts\activate.bat
```

在 Linux 下

```bash
source venv/bin/activate
```

3. 安装依赖

```bash
pip install -r requirements.txt
```

4. 配置环境变量

```bash
cp .env.example .env
```

5. 运行脚本

```bash
python main.py
```

## Web 使用模式

项目新增前后端分离的移动端 Web 模式：

- 图文教程：[曲奇评教助手使用教程](docs/tutorials/qfnu-xspj-usage-guide.md)
- 后端：FastAPI，使用短期待登录会话完成验证码与登录，登录后保存教务系统会话并签发 Bearer 认证密钥
- 前端：React + TypeScript + antd-mobile，移动端优先
- 认证：认证密钥只保存在当前标签页的 `sessionStorage`，后续课程与评教接口通过 `Authorization: Bearer <token>` 访问
- 验证码：后端获取验证码图片并返回给前端展示，由用户手动输入

旧的 `/api/sessions...` 接口已下线，活动 Web 入口统一使用 `/api/auth/login-sessions`、`/api/auth/login`、`/api/auth/logout` 和 `/api/evaluations...`。

### 开发模式

项目提供 Taskfile 统一开发命令：

```bash
task dev
```

`task dev` 会先清理后端 `8000` 与前端 `5173` 的本地 LISTEN 进程，然后先启动后端，再启动前端。前端开发服务器会把 `/api` 请求代理到 `http://127.0.0.1:8000`。

如果没有安装 go-task，也可以分别运行：

```bash
uv run uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload
cd frontend
npm run dev
```

### Docker / Traefik 生产部署

复制环境变量示例：

```bash
cp .env.example .env
```

默认域名为：

```dotenv
APP_DOMAIN=pj.easy-qfnu.top
```

生产部署遵循 Traefik 统一规范：Web 容器加入外部网络 `traefik-public` 和内部网络 `easy-qfnu-xspj-net`，不使用宿主机 `ports` 暴露端口。请先确保服务器已存在外部网络：

```bash
docker network create traefik-public
```

本地启动生产 compose：

```bash
task docker:build
task up
```

远程部署：

```bash
task deploy HOST=1.2.3.4 PORT=22 USER=root DIR=/srv/app
```

默认部署参数：`HOST=n100 PORT=22 USER=w1ndys DIR=/opt/easy-qfnu-xspj`。

### Web 操作流程

1. 打开前端页面，后端创建待登录会话并获取验证码图片。
2. 用户输入教务账号、密码和验证码。
3. 登录成功后，后端保留教务系统会话并向当前标签页签发认证密钥。
4. 前端使用 Bearer 认证加载待评课程和授课教师列表。
5. 后续评教流程继续复用同一认证会话访问课程详情、分数预设和提交接口。
