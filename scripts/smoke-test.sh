#!/usr/bin/env bash
# Verifica SPA e API (via proxy do Nginx) numa pilha já em execução.
# Sem argumentos usa a pilha de desenvolvimento; argumentos vão para "docker compose".
set -euo pipefail
cd "$(dirname "$0")/.."

args=("$@")
if [ ${#args[@]} -eq 0 ]; then args=(-f docker-compose.yml -f docker-compose.web.yml); fi

check() { docker compose "${args[@]}" exec -T web wget -q -O /dev/null "http://127.0.0.1:8080$1"; }

check /
check /api/v1/health
echo "smoke test: OK"
