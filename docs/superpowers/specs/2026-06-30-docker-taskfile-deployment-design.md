# Docker 与 Taskfile 运维部署设计

日期：2026-06-30

## 背景

项目当前已有 FastAPI 后端与 Vue/Vant 前端，但没有 Docker、docker compose 或 Taskfile 运维入口。README 中开发模式需要分别启动后端和前端：

- 后端：`uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload`
- 前端：`cd frontend && npm run dev`

本轮目标是新增 Docker 生产部署文件，并新增 Taskfile 统一开发、构建、部署运维命令。

## 约束与命名

- 项目名：`easy-qfnu-xspj`
- 生产域名：`pj.easy-qfnu.top`
- Traefik 服务标识：`easyqfnuxspj`
- 容器名：`easy-qfnu-xspj`
- 内部网络：`easy-qfnu-xspj-net`
- 外部网络：`traefik-public`
- 生产容器内部端口：`8000`
- 开发后端端口：`8000`
- 开发前端端口：`5173`
- Web 服务容器禁止使用 `ports` 暴露宿主机端口，入口全部交给 Traefik。
- 所有容器设置 `restart: always`。
- 通用变量写入 `.env.example`，真实 `.env` 不提交。
- Taskfile 必须包含 `silent: true`。
- Taskfile 中的 shell 操作只调用 `scripts/*.sh`，不直接堆复杂 shell。

## Docker 生产部署设计

采用单容器生产形态：同一个 FastAPI 容器同时提供 `/api` 和前端静态页面。

### Dockerfile

使用多阶段构建：

1. Node alpine/slim 阶段安装前端依赖并运行 `npm run build`。
2. Python slim 阶段安装后端依赖，复制项目代码和前端 `dist`。
3. 使用 `uvicorn backend.main:app --host 0.0.0.0 --port 8000` 启动服务。

为了支持健康检查，运行镜像需包含 `curl`。

### FastAPI 静态资源

后端新增：

- `/health`：返回健康状态。
- 静态前端挂载：当构建产物存在时，将前端 `dist` 挂载为单页应用入口。

API 路由仍保持 `/api/...`，避免被前端静态路由覆盖。

### docker-compose.yml

生产 compose 必须符合 Traefik 统一规范：

```yaml
services:
  easy-qfnu-xspj:
    image: easy-qfnu-xspj:latest
    build:
      context: .
    container_name: easy-qfnu-xspj
    restart: always
    env_file: .env
    networks:
      - traefik-public
      - easy-qfnu-xspj-net
    labels:
      - "traefik.enable=true"
      - "traefik.http.routers.easyqfnuxspj.rule=Host(`${APP_DOMAIN}`)"
      - "traefik.http.routers.easyqfnuxspj.entrypoints=websecure"
      - "traefik.http.routers.easyqfnuxspj.tls.certresolver=leresolver"
      - "traefik.http.services.easyqfnuxspj.loadbalancer.server.port=8000"
    volumes:
      - ./data:/app/data
    healthcheck:
      test: ["CMD", "curl", "-f", "http://127.0.0.1:8000/health"]
      interval: 30s
      timeout: 10s
      retries: 3

networks:
  traefik-public:
    external: true
  easy-qfnu-xspj-net:
    driver: bridge
```

不配置 `ports`。

### .env.example

提供默认变量：

```dotenv
APP_DOMAIN=pj.easy-qfnu.top
APP_PORT=8000
```

`.env` 已被 `.gitignore` 忽略，不提交真实值。

## Taskfile 与脚本设计

新增 `Taskfile.yml`：

```yaml
version: "3"

silent: true
```

所有任务调用外部脚本。

### 脚本文件

- `scripts/kill-port.sh`
  - 入参：端口号。
  - 使用 `lsof -ti:${PORT} -sTCP:LISTEN` 查找仅监听状态的本地进程。
  - 无监听进程时正常退出。
  - `lsof` 缺失时返回清晰错误。
- `scripts/dev.sh`
  - 先清理后端 `8000` LISTEN 进程。
  - 启动后端：`uv run uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload`。
  - 短暂等待后清理前端 `5173` LISTEN 进程。
  - 启动前端：`npm run dev -- --host 0.0.0.0`。
  - Ctrl+C 时同时清理后端和前端子进程。
- `scripts/build.sh`
  - 运行 Python 测试。
  - 构建前端。
- `scripts/docker-build.sh`
  - 拉取基础镜像。
  - 构建 `easy-qfnu-xspj:latest`。
- `scripts/docker-up.sh`
  - 检查 `.env`，不存在则从 `.env.example` 复制。
  - 检查外部网络 `traefik-public` 存在，不存在则报错。
  - 运行 `docker compose up -d`。
- `scripts/docker-down.sh`
  - 运行 `docker compose down`。
- `scripts/deploy.sh`
  - 实现远程生产部署。

### Task 命令

建议任务：

- `task dev`：同时启动后端和前端开发服务。
- `task build`：测试后端并构建前端。
- `task docker:build`：构建生产镜像。
- `task up`：使用 docker compose 启动生产服务。
- `task down`：停止生产服务。
- `task deploy HOST=1.2.3.4 PORT=22 USER=root DIR=/srv/app`：部署到生产服务器。

## task dev 行为

`task dev` 必须同时启动前后端，并按顺序启动：

1. 清理后端 `8000` 的 LISTEN 进程。
2. 启动后端。
3. 清理前端 `5173` 的 LISTEN 进程。
4. 启动前端。
5. 等待两个进程。
6. Ctrl+C 时退出两个子进程。

端口清理只使用 LISTEN 过滤，不杀远程连接相关进程。

## task deploy 行为

`task deploy` 支持参数：

```bash
task deploy HOST=1.2.3.4 PORT=22 USER=root DIR=/srv/app
```

默认值：

- `HOST=n100`
- `PORT=22`
- `USER=w1ndys`
- `DIR=/opt/easy-qfnu-xspj`

部署流程：

1. 本地拉取基础镜像。
2. 本地构建 `easy-qfnu-xspj:latest`。
3. 本地打包镜像 tar。
4. 打包必要运维配置：`docker-compose.yml`、`.env.example`。
5. 上传到目标服务器目录。
6. 服务器执行 `docker load`。
7. 服务器不存在 `.env` 时从 `.env.example` 复制。
8. 服务器检查 `traefik-public` 外部网络存在；不存在则报错。
9. 服务器执行 `docker compose up -d`。
10. 服务器执行 `docker image prune -f` 删除悬空镜像。

部署脚本不自动创建 `traefik-public`，因为这是预置外部网络。

## 验证策略

实现后至少运行：

- `task --list`
- `bash scripts/kill-port.sh 5173`，无监听进程时正常退出。
- `task docker:build`
- `docker compose config`
- `uv run pytest -v`
- `cd frontend && npm run build`

可选但不默认执行：

- `task dev`，因为会启动长驻进程。
- `task deploy`，因为会访问远程服务器。

## 不纳入本轮

- 不自动创建 Traefik 外部网络。
- 不提交真实 `.env`。
- 不为 Web 容器配置宿主机 `ports`。
- 不新增数据库或消息队列。
- 不实现远程服务器 Docker 安装流程。
