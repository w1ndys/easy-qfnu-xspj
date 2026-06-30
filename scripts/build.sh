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
