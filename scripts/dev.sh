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
