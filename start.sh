#!/usr/bin/env bash
set -euo pipefail

HOST="${QQ_VIEWER_HOST:-127.0.0.1}"
PORT="${QQ_VIEWER_PORT:-8765}"

for arg in "$@"; do
  case "$arg" in
    --lan) HOST="0.0.0.0" ;;
    --host=*) HOST="${arg#*=}" ;;
    --port=*) PORT="${arg#*=}" ;;
  esac
done

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND="$ROOT/backend"
FRONTEND="$ROOT/frontend"
PYTHON="$BACKEND/.venv/bin/python"

if [ ! -x "$PYTHON" ]; then
  echo "Initializing backend dependencies (uv sync)..."
  (cd "$BACKEND" && uv sync)
fi

if [ ! -f "$FRONTEND/dist/index.html" ]; then
  echo "Building frontend..."
  if command -v pnpm >/dev/null 2>&1; then
    (cd "$FRONTEND" && pnpm install && pnpm build)
  else
    (cd "$FRONTEND" && npm install && npm run build)
  fi
fi

echo "Local URL: http://127.0.0.1:${PORT}"
if [ "$HOST" = "0.0.0.0" ]; then
  echo "Listening on all interfaces (0.0.0.0:${PORT}) for LAN/mobile access."
else
  echo "Tip: pass --lan to allow mobile/LAN access."
fi

cd "$BACKEND"
exec "$PYTHON" -m uvicorn app.main:app --host "$HOST" --port "$PORT"
