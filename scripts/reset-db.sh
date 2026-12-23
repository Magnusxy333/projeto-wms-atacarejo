#!/usr/bin/env bash
# APAGA o volume do banco e reaplica schema e seed
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose down -v
docker compose up -d postgres
bash scripts/wait-for-db.sh