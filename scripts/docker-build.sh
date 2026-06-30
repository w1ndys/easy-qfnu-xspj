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
