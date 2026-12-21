#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -x .venv/bin/python ]; then
  echo "Python venv not found at .venv. Run: python3 -m venv .venv && .venv/bin/pip install -r requirements.txt" >&2
  exit 1
fi

if [ ! -f out/index.html ]; then
  if [ ! -d node_modules ]; then
    echo "node_modules missing. Run: npm ci" >&2
    exit 1
  fi
  npm run build
fi

exec .venv/bin/python -m uvicorn backend.main:app --host 0.0.0.0 --port "${PORT:-8000}"
