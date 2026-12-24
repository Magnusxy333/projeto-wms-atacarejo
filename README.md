# WMS Atacarejo com Copiloto de Prevenção de Perdas

WMS com endereçamento e segregação, recebimento cego, FEFO, ledger imutável e um copiloto de
prevenção de perdas. Regras e API em `docs/SPEC.md`; módulos em `docs/ROADMAP.md`.

Stack: Node 24, Fastify, PostgreSQL 17, React + Vite, Nginx, Selenium, Docker Compose.

## Subir o ambiente

Crie o `.env` a partir do `.env.example` e rode:

    docker compose -f docker-compose.yml -f docker-compose.web.yml up -d --build --wait

A aplicação fica em http://localhost:8080. Os usuários de desenvolvimento estão em
`database/seed.sql` (`admin@`, `gerente@`, `conferente@`, `operador@wms.local`).

## Testes do backend (lint, typecheck e Vitest)

    docker compose --profile test run --rm --build api-test

## Testes E2E

Requer Docker Compose 2.24.4 ou superior. Não usa credenciais OCI: o provider é sempre `mock`.
A pilha E2E é um projeto separado (`wms-e2e`), com banco próprio, recriado a cada execução.

Linux, macOS, WSL ou Git Bash:

    make e2e          # ou: bash scripts/e2e.sh

Windows PowerShell, sem GNU Make (na raiz do repositório):

```powershell
$e2e = @('compose', '-p', 'wms-e2e', '--env-file', 'e2e-selenium/env.e2e',
  '-f', 'docker-compose.yml', '-f', 'docker-compose.web.yml', '-f', 'docker-compose.e2e.yml',
  '--profile', 'e2e')
New-Item -ItemType Directory -Force e2e-selenium/artifacts | Out-Null
docker @e2e down -v --remove-orphans
docker @e2e up -d --build --wait --wait-timeout 300 selenium
if ($LASTEXITCODE -eq 0) { docker @e2e run --rm --build e2e }
$resultado = $LASTEXITCODE
docker @e2e logs --no-color > e2e-selenium/artifacts/compose.log
docker @e2e down -v --remove-orphans
"Código de saída do E2E: $resultado"
```

Evidências (PNG, HTML e `compose.log`) ficam em `e2e-selenium/artifacts/`.

Para assistir ao navegador, use `make e2e-keep` (ou, no PowerShell, não rode o último `down`)
e abra http://localhost:7900 (senha padrão da imagem: `secret`). A tela só aparece enquanto um
teste está em execução. Se a porta 7900 estiver ocupada, defina `E2E_VNC_PORT`.
Depois, `make e2e-down`.

## Cobertura E2E

| Arquivo | Fluxo |
|---|---|
| `login` | ADMIN vê as 8 abas |
| `recebimento` | contagem cega, falta, aprovação e entrada no staging |
| `armazenagem` | recusa de químico em zona de alimento e armazenagem correta |
| `ressuprimento` | tarefa FEFO, execução e saldo no piso |
| `copiloto` | dashboard, plano `mock` e histórico |

## CI

`.github/workflows/e2e.yml` roda o mesmo `scripts/e2e.sh` e publica as evidências como artefato.
