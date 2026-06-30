# Docker Taskfile Deployment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add Docker/Traefik production deployment files and Taskfile-driven development, build, compose, and remote deploy commands for `easy-qfnu-xspj`.

**Architecture:** Use one production FastAPI container that serves both `/api` and the built Vue SPA, with Traefik routing via docker compose labels and no host `ports`. Keep Taskfile declarative and move all shell behavior into focused `scripts/*.sh` files, including LISTEN-only port cleanup before dev server startup.

**Tech Stack:** FastAPI, Vue/Vite, Docker multi-stage builds, docker compose, Traefik labels, go-task Taskfile v3, Bash, uv, npm.

## Global Constraints

- Project name: `easy-qfnu-xspj`.
- Production domain: `pj.easy-qfnu.top`.
- Traefik service identifier: `easyqfnuxspj`.
- Container name: `easy-qfnu-xspj`.
- Internal network: `easy-qfnu-xspj-net`.
- External network: `traefik-public`.
- Production container internal port: `8000`.
- Development backend port: `8000`.
- Development frontend port: `5173`.
- Web service containers must not use host `ports`; all ingress goes through Traefik.
- All containers must set `restart: always`.
- Common variables go in `.env.example`; real `.env` must not be committed.
- `Taskfile.yml` must include `silent: true`.
- Taskfile shell operations must call `scripts/*.sh` instead of embedding complex shell.
- Port cleanup must use LISTEN filtering with `lsof -ti:${PORT} -sTCP:LISTEN` and must not kill remote connection processes.
- Traefik external network `traefik-public` is pre-provisioned; scripts must report a clear error if it is absent and must not create it.

---

## File Structure

Create:

- `Dockerfile` — multi-stage frontend build + Python runtime image with curl and uvicorn command.
- `.dockerignore` — exclude local caches, virtualenvs, node_modules, build outputs, git metadata, local env files.
- `docker-compose.yml` — Traefik-compliant production compose service.
- `Taskfile.yml` — silent Taskfile v3 entrypoint for dev/build/docker/deploy tasks.
- `scripts/kill-port.sh` — LISTEN-only port process cleanup helper.
- `scripts/dev.sh` — starts backend then frontend with port cleanup and Ctrl+C child cleanup.
- `scripts/build.sh` — runs Python tests and frontend build.
- `scripts/docker-build.sh` — pulls base images and builds `easy-qfnu-xspj:latest`.
- `scripts/docker-up.sh` — checks `.env`, checks Traefik network, runs compose up.
- `scripts/docker-down.sh` — runs compose down.
- `scripts/deploy.sh` — builds, saves, uploads, loads, and starts production service remotely.
- `tests/test_static_app.py` — backend tests for `/health` and SPA fallback/static mount behavior.

Modify:

- `backend/main.py` — add `/health` and optional frontend `dist` mount/fallback.
- `.env.example` — add `APP_DOMAIN=pj.easy-qfnu.top` and `APP_PORT=8000` while preserving existing account variables.
- `.gitignore` — ensure deployment archives/temp artifacts are ignored if scripts create local bundle files.
- `README.md` — document `task dev`, Docker compose, and deploy commands.

---

### Task 1: FastAPI Health and SPA Static Serving

**Files:**
- Modify: `backend/main.py`
- Create: `tests/test_static_app.py`

**Interfaces:**
- Produces: `GET /health -> {"ok": True}`.
- Produces: optional static mount when `frontend/dist/index.html` exists; API routes remain under `/api/...`.
- Consumes: existing FastAPI `app` in `backend/main.py`.

- [ ] **Step 1: Write failing health/static tests**

Create `tests/test_static_app.py`:

```python
from pathlib import Path

from fastapi.testclient import TestClient

from backend.main import app


def test_health_returns_ok():
    client = TestClient(app)

    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"ok": True}


def test_api_routes_still_return_api_errors_not_spa_html():
    client = TestClient(app)

    response = client.get("/api/sessions/missing/evaluations")

    assert response.status_code == 404
    assert response.headers["content-type"].startswith("application/json")
    assert response.json()["detail"] == "会话不存在或已过期"


def test_frontend_dist_path_constant_points_to_expected_location():
    import backend.main as backend_main

    assert backend_main.FRONTEND_DIST == Path(__file__).resolve().parents[1] / "frontend" / "dist"
```

- [ ] **Step 2: Run tests and verify failure**

Run:

```bash
uv run pytest tests/test_static_app.py -v
```

Expected: FAIL because `/health` does not exist and/or `FRONTEND_DIST` is not defined.

- [ ] **Step 3: Implement health endpoint and static mount in `backend/main.py`**

Add imports near the top:

```python
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
```

Add constants after imports:

```python
PROJECT_ROOT = Path(__file__).resolve().parents[1]
FRONTEND_DIST = PROJECT_ROOT / "frontend" / "dist"
```

Add health route after `store = SessionStore()`:

```python
@app.get("/health")
def health() -> dict[str, bool]:
    return {"ok": True}
```

Add static mount and SPA fallback after all `/api` route functions so API routes keep priority:

```python
if FRONTEND_DIST.exists():
    app.mount(
        "/assets",
        StaticFiles(directory=FRONTEND_DIST / "assets"),
        name="frontend-assets",
    )

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_frontend(full_path: str) -> FileResponse:
        target = FRONTEND_DIST / full_path
        if target.is_file():
            return FileResponse(target)
        return FileResponse(FRONTEND_DIST / "index.html")
```

- [ ] **Step 4: Run health/static tests**

Run:

```bash
uv run pytest tests/test_static_app.py tests/test_backend_api.py -v
```

Expected: all tests PASS.

- [ ] **Step 5: Commit**

```bash
git add backend/main.py tests/test_static_app.py && LANG=zh_CN.UTF-8 git commit --author="w1ndys <w1ndys@qq.com>" -m "feat(backend/main.py): 增加健康检查与前端静态挂载" -m "Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 2: Dockerfile, Compose, Env, and Docker Ignore

**Files:**
- Create: `Dockerfile`
- Create: `.dockerignore`
- Create: `docker-compose.yml`
- Modify: `.env.example`
- Modify: `.gitignore`

**Interfaces:**
- Produces: Docker image `easy-qfnu-xspj:latest` serving FastAPI on container port `8000`.
- Produces: Traefik-compliant compose service `easy-qfnu-xspj` with five required labels and no `ports`.
- Consumes: Task 1 `/health` endpoint for healthcheck.

- [ ] **Step 1: Create compose validation test script using Python**

Run this before files exist:

```bash
uv run python - <<'PY'
from pathlib import Path
compose = Path('docker-compose.yml')
assert compose.exists(), 'docker-compose.yml missing'
PY
```

Expected: FAIL with `AssertionError: docker-compose.yml missing`.

- [ ] **Step 2: Create `Dockerfile`**

Write `Dockerfile`:

```dockerfile
FROM node:22-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm install
COPY frontend/ ./
RUN npm run build

FROM python:3.12-slim AS runtime
WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    APP_PORT=8000

RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ ./backend/
COPY core/ ./core/
COPY utils/ ./utils/
COPY main.py ./main.py
COPY --from=frontend-builder /app/frontend/dist ./frontend/dist

EXPOSE 8000

CMD ["sh", "-c", "uvicorn backend.main:app --host 0.0.0.0 --port ${APP_PORT:-8000}"]
```

- [ ] **Step 3: Create `.dockerignore`**

Write `.dockerignore`:

```dockerignore
.git
.claude
.superpowers
.venv
venv
__pycache__
.pytest_cache
.mypy_cache
frontend/node_modules
frontend/dist
frontend/package-lock.json
.env
*.tar
*.tar.gz
*.log
main.exe
main.build
main.dist
```

- [ ] **Step 4: Create `docker-compose.yml`**

Write `docker-compose.yml`:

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

- [ ] **Step 5: Update `.env.example`**

Replace `.env.example` with:

```dotenv
USER_ACCOUNT=
USER_PASSWORD=
APP_DOMAIN=pj.easy-qfnu.top
APP_PORT=8000
```

- [ ] **Step 6: Update `.gitignore` for deploy artifacts**

Append these lines if absent:

```gitignore
# Deployment artifacts
deploy-artifacts/
*.tar
*.tar.gz
```

- [ ] **Step 7: Validate compose content without needing Traefik network**

Run:

```bash
uv run python - <<'PY'
from pathlib import Path
compose = Path('docker-compose.yml').read_text(encoding='utf-8')
required = [
    'container_name: easy-qfnu-xspj',
    'restart: always',
    'env_file: .env',
    'traefik-public:',
    'external: true',
    'easy-qfnu-xspj-net:',
    'driver: bridge',
    '"traefik.enable=true"',
    '"traefik.http.routers.easyqfnuxspj.rule=Host(`${APP_DOMAIN}`)"',
    '"traefik.http.routers.easyqfnuxspj.entrypoints=websecure"',
    '"traefik.http.routers.easyqfnuxspj.tls.certresolver=leresolver"',
    '"traefik.http.services.easyqfnuxspj.loadbalancer.server.port=8000"',
    'http://127.0.0.1:8000/health',
]
for text in required:
    assert text in compose, text
assert 'ports:' not in compose
print('compose content verified')
PY
```

Expected: prints `compose content verified`.

- [ ] **Step 8: Commit**

```bash
git add Dockerfile .dockerignore docker-compose.yml .env.example .gitignore && LANG=zh_CN.UTF-8 git commit --author="w1ndys <w1ndys@qq.com>" -m "feat(docker-compose.yml): 新增Traefik规范Docker部署配置" -m "Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 3: Taskfile and Local Development Scripts

**Files:**
- Create: `Taskfile.yml`
- Create: `scripts/kill-port.sh`
- Create: `scripts/dev.sh`
- Create: `scripts/build.sh`

**Interfaces:**
- Produces: `task dev`, `task build`.
- Produces: `scripts/kill-port.sh PORT` that only kills `lsof -ti:${PORT} -sTCP:LISTEN` results.
- Consumes: backend command `uv run uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload`.
- Consumes: frontend command `npm run dev -- --host 0.0.0.0` from `frontend/`.

- [ ] **Step 1: Verify Taskfile is absent or incomplete**

Run:

```bash
test -f Taskfile.yml && grep -q 'silent: true' Taskfile.yml
```

Expected before implementation: FAIL because `Taskfile.yml` does not exist.

- [ ] **Step 2: Create `Taskfile.yml` with dev/build tasks**

Write `Taskfile.yml`:

```yaml
version: "3"

silent: true

tasks:
  dev:
    desc: 同时启动后端和前端开发服务
    cmds:
      - bash scripts/dev.sh

  build:
    desc: 运行后端测试并构建前端
    cmds:
      - bash scripts/build.sh

  docker:build:
    desc: 构建生产 Docker 镜像
    cmds:
      - bash scripts/docker-build.sh

  up:
    desc: 使用 docker compose 启动生产服务
    cmds:
      - bash scripts/docker-up.sh

  down:
    desc: 停止生产服务
    cmds:
      - bash scripts/docker-down.sh

  deploy:
    desc: 打包镜像并部署到生产服务器
    cmds:
      - bash scripts/deploy.sh
```

- [ ] **Step 3: Create `scripts/kill-port.sh`**

Write `scripts/kill-port.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail

PORT="${1:-}"

if [[ -z "$PORT" ]]; then
  echo "错误: 请提供端口号" >&2
  exit 1
fi

if ! [[ "$PORT" =~ ^[0-9]+$ ]]; then
  echo "错误: 端口号必须是数字: $PORT" >&2
  exit 1
fi

if ! command -v lsof >/dev/null 2>&1; then
  echo "错误: 未找到 lsof，请先安装 lsof 后再清理端口 $PORT" >&2
  exit 1
fi

PIDS="$(lsof -ti:"$PORT" -sTCP:LISTEN || true)"
if [[ -z "$PIDS" ]]; then
  echo "端口 $PORT 没有 LISTEN 进程"
  exit 0
fi

echo "正在结束端口 $PORT 的 LISTEN 进程: $PIDS"
kill $PIDS
```

- [ ] **Step 4: Create `scripts/dev.sh`**

Write `scripts/dev.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_PORT="${BACKEND_PORT:-8000}"
FRONTEND_PORT="${FRONTEND_PORT:-5173}"
BACKEND_PID=""
FRONTEND_PID=""

cleanup() {
  echo "正在停止开发服务..."
  if [[ -n "$FRONTEND_PID" ]] && kill -0 "$FRONTEND_PID" 2>/dev/null; then
    kill "$FRONTEND_PID" 2>/dev/null || true
  fi
  if [[ -n "$BACKEND_PID" ]] && kill -0 "$BACKEND_PID" 2>/dev/null; then
    kill "$BACKEND_PID" 2>/dev/null || true
  fi
}

trap cleanup EXIT INT TERM

cd "$ROOT_DIR"
bash scripts/kill-port.sh "$BACKEND_PORT"
echo "启动后端: http://127.0.0.1:${BACKEND_PORT}"
uv run uvicorn backend.main:app --host 0.0.0.0 --port "$BACKEND_PORT" --reload &
BACKEND_PID="$!"

sleep 2

bash scripts/kill-port.sh "$FRONTEND_PORT"
echo "启动前端: http://127.0.0.1:${FRONTEND_PORT}"
(
  cd frontend
  npm run dev -- --host 0.0.0.0
) &
FRONTEND_PID="$!"

wait "$BACKEND_PID" "$FRONTEND_PID"
```

- [ ] **Step 5: Create `scripts/build.sh`**

Write `scripts/build.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cd "$ROOT_DIR"
echo "运行 Python 测试..."
uv run pytest -v

echo "构建前端..."
(
  cd frontend
  npm run build
)
```

- [ ] **Step 6: Make scripts executable**

Run:

```bash
chmod +x scripts/kill-port.sh scripts/dev.sh scripts/build.sh
```

- [ ] **Step 7: Validate scripts and task listing**

Run:

```bash
bash scripts/kill-port.sh 5173
task --list
```

Expected:
- `kill-port.sh` exits 0 when no process listens on 5173.
- `task --list` includes `dev`, `build`, `docker:build`, `up`, `down`, `deploy`.

If `task` is not installed, run this structural fallback and report that Task CLI is unavailable:

```bash
uv run python - <<'PY'
from pathlib import Path
text = Path('Taskfile.yml').read_text(encoding='utf-8')
for required in ['silent: true', 'dev:', 'build:', 'docker:build:', 'up:', 'down:', 'deploy:']:
    assert required in text, required
print('Taskfile structure verified')
PY
```

- [ ] **Step 8: Commit**

```bash
git add Taskfile.yml scripts/kill-port.sh scripts/dev.sh scripts/build.sh && LANG=zh_CN.UTF-8 git commit --author="w1ndys <w1ndys@qq.com>" -m "feat(Taskfile.yml): 新增开发构建运维任务" -m "Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 4: Docker Operations and Remote Deploy Scripts

**Files:**
- Create: `scripts/docker-build.sh`
- Create: `scripts/docker-up.sh`
- Create: `scripts/docker-down.sh`
- Create: `scripts/deploy.sh`

**Interfaces:**
- Produces: `scripts/docker-build.sh` builds `easy-qfnu-xspj:latest`.
- Produces: `scripts/docker-up.sh` ensures `.env`, validates `traefik-public`, then runs `docker compose up -d`.
- Produces: `scripts/deploy.sh` supports `HOST`, `PORT`, `USER`, `DIR` environment variables with defaults `n100`, `22`, `w1ndys`, `/opt/easy-qfnu-xspj`.
- Consumes: `Dockerfile`, `docker-compose.yml`, `.env.example` from Task 2.

- [ ] **Step 1: Create script validation before implementation**

Run:

```bash
for file in scripts/docker-build.sh scripts/docker-up.sh scripts/docker-down.sh scripts/deploy.sh; do test -f "$file"; done
```

Expected: FAIL because scripts are missing.

- [ ] **Step 2: Create `scripts/docker-build.sh`**

Write `scripts/docker-build.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IMAGE_NAME="${IMAGE_NAME:-easy-qfnu-xspj:latest}"

cd "$ROOT_DIR"
echo "拉取基础镜像..."
docker pull node:22-alpine
docker pull python:3.12-slim

echo "构建镜像 ${IMAGE_NAME}..."
docker build -t "$IMAGE_NAME" .
```

- [ ] **Step 3: Create `scripts/docker-up.sh`**

Write `scripts/docker-up.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cd "$ROOT_DIR"

if [[ ! -f .env ]]; then
  echo "未找到 .env，已从 .env.example 创建"
  cp .env.example .env
fi

if ! docker network inspect traefik-public >/dev/null 2>&1; then
  echo "错误: 外部网络 traefik-public 不存在，请先在服务器创建 Traefik 公共网络" >&2
  exit 1
fi

docker compose up -d
```

- [ ] **Step 4: Create `scripts/docker-down.sh`**

Write `scripts/docker-down.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cd "$ROOT_DIR"
docker compose down
```

- [ ] **Step 5: Create `scripts/deploy.sh`**

Write `scripts/deploy.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HOST="${HOST:-n100}"
PORT="${PORT:-22}"
USER="${USER:-w1ndys}"
DIR="${DIR:-/opt/easy-qfnu-xspj}"
IMAGE_NAME="${IMAGE_NAME:-easy-qfnu-xspj:latest}"
ARTIFACT_DIR="$ROOT_DIR/deploy-artifacts"
IMAGE_TAR="$ARTIFACT_DIR/easy-qfnu-xspj-image.tar"
CONFIG_TAR="$ARTIFACT_DIR/easy-qfnu-xspj-config.tar.gz"
TARGET="${USER}@${HOST}"

cd "$ROOT_DIR"
mkdir -p "$ARTIFACT_DIR"

bash scripts/docker-build.sh

echo "打包镜像 ${IMAGE_NAME}..."
docker save "$IMAGE_NAME" -o "$IMAGE_TAR"

echo "打包运维配置..."
tar -czf "$CONFIG_TAR" docker-compose.yml .env.example

echo "上传到 ${TARGET}:${DIR}..."
ssh -p "$PORT" "$TARGET" "mkdir -p '$DIR'"
scp -P "$PORT" "$IMAGE_TAR" "$CONFIG_TAR" "$TARGET:$DIR/"

echo "远程加载并启动服务..."
ssh -p "$PORT" "$TARGET" "DIR='$DIR' bash -s" <<'REMOTE'
set -euo pipefail
cd "$DIR"
tar -xzf easy-qfnu-xspj-config.tar.gz
if [[ ! -f .env ]]; then
  cp .env.example .env
fi
if ! docker network inspect traefik-public >/dev/null 2>&1; then
  echo "错误: 外部网络 traefik-public 不存在，请先在服务器创建 Traefik 公共网络" >&2
  exit 1
fi
docker load -i easy-qfnu-xspj-image.tar
docker compose up -d
docker image prune -f
REMOTE

echo "部署完成: ${HOST} -> ${DIR}"
```

- [ ] **Step 6: Make scripts executable**

Run:

```bash
chmod +x scripts/docker-build.sh scripts/docker-up.sh scripts/docker-down.sh scripts/deploy.sh
```

- [ ] **Step 7: Validate deploy defaults and compose references structurally**

Run:

```bash
uv run python - <<'PY'
from pathlib import Path
text = Path('scripts/deploy.sh').read_text(encoding='utf-8')
for required in [
    'HOST="${HOST:-n100}"',
    'PORT="${PORT:-22}"',
    'USER="${USER:-w1ndys}"',
    'DIR="${DIR:-/opt/easy-qfnu-xspj}"',
    'docker save "$IMAGE_NAME"',
    'docker load -i easy-qfnu-xspj-image.tar',
    'docker image prune -f',
    'docker network inspect traefik-public',
]:
    assert required in text, required
print('deploy script structure verified')
PY
```

Expected: prints `deploy script structure verified`.

- [ ] **Step 8: Commit**

```bash
git add scripts/docker-build.sh scripts/docker-up.sh scripts/docker-down.sh scripts/deploy.sh && LANG=zh_CN.UTF-8 git commit --author="w1ndys <w1ndys@qq.com>" -m "feat(scripts/deploy.sh): 新增Docker远程部署脚本" -m "Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

### Task 5: README Documentation and Final Validation

**Files:**
- Modify: `README.md`

**Interfaces:**
- Consumes: all previous tasks.
- Produces: documented development and deployment commands.

- [ ] **Step 1: Update README Web startup section**

Replace the existing separate backend/frontend startup section with this content:

```markdown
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
```

- [ ] **Step 2: Run full validation**

Run:

```bash
uv run pytest -v
cd frontend && npm run build
```

Expected:
- Python tests PASS.
- Frontend build PASS.

- [ ] **Step 3: Validate Taskfile and compose structure**

Run:

```bash
bash scripts/kill-port.sh 5173
uv run python - <<'PY'
from pathlib import Path
compose = Path('docker-compose.yml').read_text(encoding='utf-8')
taskfile = Path('Taskfile.yml').read_text(encoding='utf-8')
for required in ['silent: true', 'dev:', 'build:', 'docker:build:', 'up:', 'down:', 'deploy:']:
    assert required in taskfile, required
for required in [
    'traefik-public:',
    'external: true',
    'easy-qfnu-xspj-net:',
    '"traefik.enable=true"',
    '"traefik.http.routers.easyqfnuxspj.rule=Host(`${APP_DOMAIN}`)"',
    '"traefik.http.services.easyqfnuxspj.loadbalancer.server.port=8000"',
    'http://127.0.0.1:8000/health',
]:
    assert required in compose, required
assert 'ports:' not in compose
print('Taskfile and compose structure verified')
PY
```

Expected: prints `Taskfile and compose structure verified`.

- [ ] **Step 4: Optionally run Docker validations when Docker is available**

Run:

```bash
docker compose config
```

Expected: compose config renders successfully. If Docker is not available in the environment, report that this step was skipped due to missing Docker daemon/CLI.

Do not run `task dev` because it starts long-running processes. Do not run `task deploy` because it accesses a remote server.

- [ ] **Step 5: Check git status and secrets**

Run:

```bash
git status --short
git diff -- . ':(exclude)frontend/dist' | grep -E "USER_PASSWORD=.+|USER_ACCOUNT=.+|BEGIN PRIVATE KEY|APP_DOMAIN=.*[^[:space:]]+.*password" || true
```

Expected:
- Status shows only intentional files before commit.
- Secret scan prints no output.

- [ ] **Step 6: Commit**

```bash
git add README.md && LANG=zh_CN.UTF-8 git commit --author="w1ndys <w1ndys@qq.com>" -m "docs(README.md): 补充Taskfile与Docker部署说明" -m "Co-Authored-By: Claude <noreply@anthropic.com>"
```

---

## Self-Review

- Spec coverage: Task 1 covers FastAPI `/health` and static SPA serving; Task 2 covers Dockerfile, `.dockerignore`, compose Traefik rules, env example, and gitignore; Task 3 covers Taskfile plus local dev/build scripts; Task 4 covers Docker operation and remote deploy scripts; Task 5 covers README and final validation.
- Placeholder scan: no unresolved placeholders or unspecified implementation details remain in the plan.
- Type and command consistency: project/container/network/domain names match the approved spec; deploy defaults match the approved spec; healthcheck uses `curl` and `127.0.0.1`; compose has no `ports`.
