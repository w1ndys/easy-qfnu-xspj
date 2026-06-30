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
