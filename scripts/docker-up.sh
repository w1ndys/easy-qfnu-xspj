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
