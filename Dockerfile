# ============================================================
# 阶段 1：前端构建（npm 使用 npmmirror 国内镜像加速）
# ============================================================
FROM node:22-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm install --registry=https://registry.npmmirror.com
COPY frontend/ ./
RUN npm run build

# ============================================================
# 阶段 2：运行时镜像（uv + 清华源 pip 镜像加速）
# ============================================================
FROM python:3.12-slim AS runtime
WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    APP_PORT=8000

# 替换 Debian 源为中科大镜像，加速 apt 下载
RUN sed -i 's/deb.debian.org/mirrors.ustc.edu.cn/g' /etc/apt/sources.list.d/debian.sources \
    && apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

# 安装 uv（Rust 写的超快 Python 包管理器）
COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv

# 使用 uv + 清华镜像源安装 Python 依赖（比原生 pip 快 10-100 倍！）
COPY requirements.txt ./
RUN uv pip install --system \
    --index-url https://pypi.tuna.tsinghua.edu.cn/simple \
    --no-cache-dir \
    -r requirements.txt

COPY backend/ ./backend/
COPY core/ ./core/
COPY utils/ ./utils/
COPY main.py ./main.py
COPY --from=frontend-builder /app/frontend/dist ./frontend/dist

EXPOSE 8000

CMD ["sh", "-c", "uvicorn backend.main:app --host 0.0.0.0 --port ${APP_PORT:-8000}"]
