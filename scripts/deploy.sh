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
