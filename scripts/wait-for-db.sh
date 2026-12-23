#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
for _ in $(seq 1 60); do
  if docker compose exec -T postgres pg_isready -h 127.0.0.1 -q; then
    echo "Banco pronto"
    exit 0
  fi
  sleep 1
done
echo "Banco não respondeu em 60 tentativas" >&2
exit 1