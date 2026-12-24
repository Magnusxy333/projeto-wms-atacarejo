#!/usr/bin/env bash
# Sobe uma pilha limpa e isolada, roda o E2E e remove tudo.
# E2E_KEEP=1 mantém os containers para depuração.
set -euo pipefail
cd "$(dirname "$0")/.."

args=(-p wms-e2e --env-file e2e-selenium/env.e2e
      -f docker-compose.yml -f docker-compose.web.yml -f docker-compose.e2e.yml
      --profile e2e)
compose() { docker compose "${args[@]}" "$@"; }

cleanup() {
  status=$?
  compose logs --no-color > e2e-selenium/artifacts/compose.log 2>&1 || true
  if [ "${E2E_KEEP:-0}" != "1" ]; then compose down -v --remove-orphans || true; fi
  exit "$status"
}

# criado pelo usuário do host, para não ficar com dono root
mkdir -p e2e-selenium/artifacts
rm -f e2e-selenium/artifacts/*.png e2e-selenium/artifacts/*.html e2e-selenium/artifacts/*.log

trap cleanup EXIT
compose down -v --remove-orphans
compose up -d --build --wait --wait-timeout 300 selenium
bash scripts/smoke-test.sh "${args[@]}"
compose run --rm --build e2e
