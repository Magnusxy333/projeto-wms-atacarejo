<!-- docs/ROADMAP.md -->
# Roadmap: 5 módulos, 1 por sessão de chat

Em cada sessão, anexe `docs/SPEC.md`, `database/schema.sql`, este arquivo e os arquivos do módulo anterior que serão alterados. Um módulo só termina com seus testes passando.

## Módulo 1 - Fundação, autenticação e cadastros
Entrega: ambiente sobe com um comando; login; endereçamento, produtos e UOM.

Criar:
- `docker-compose.yml`, `.env.example`, `.gitignore`, `.dockerignore`, `Makefile`
- `scripts/wait-for-db.sh`, `scripts/reset-db.sh`
- `database/zz-app-user.sh` (login `wms_api` no role `wms_app`), `database/seed.sql`
- `backend/package.json`, `backend/tsconfig.json`, `backend/Dockerfile`, `backend/vitest.config.ts`
- `backend/src/server.ts`, `app.ts`, `config/env.ts`
- `backend/src/db/pool.ts`, `db/withTransaction.ts`
- `backend/src/http/errors.ts`, `http/auth.ts`
- `backend/src/modules/auth/{routes,service,repository}.ts`
- `backend/src/modules/locations/{routes,service,repository}.ts`
- `backend/src/modules/products/{routes,service,repository}.ts`
- `backend/src/domain/uom.ts`, `domain/uom.test.ts`
- `backend/test/segregation.int.test.ts`
- `.github/workflows/ci.yml` (lint, typecheck, testes com PostgreSQL)

Aceite: químico em zona de alimento é recusado pela API e pelo banco.

## Módulo 2 - Recebimento cego
Entrega: NF-e, conferência, divergências, shelf-life, aprovação com lançamento no ledger e tela do coletor.

Criar:
- `backend/src/modules/suppliers/{routes,service,repository}.ts`
- `backend/src/modules/invoices/{routes,service,repository}.ts`
- `backend/src/modules/receiving/{routes,service,repository}.ts`
- `backend/src/domain/receiptComparison.ts`, `receiptComparison.test.ts`
- `backend/src/modules/stock/ledger.repository.ts`
- `backend/src/http/idempotency.ts`
- `backend/test/receiving.int.test.ts`
- `frontend/package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `Dockerfile`, `nginx.conf`
- `frontend/src/main.tsx`, `App.tsx`, `index.css`, `api/client.ts`
- `frontend/src/pages/Login.tsx`, `pages/coletor/Conferencia.tsx`, `pages/gestao/Divergencias.tsx`

Aceite: o conferente não recebe dados da NF-e em nenhuma resposta da API.

## Módulo 3 - Estoque, FEFO e ressuprimento
Entrega: armazenagem, transferências, saídas, perdas, estornos, Kardex e tarefas de ressuprimento.

Criar:
- `backend/src/modules/stock/{routes,service,balances.repository}.ts`
- `backend/src/modules/replenishment/{routes,service,repository}.ts`
- `backend/src/modules/alerts/{routes,service,repository}.ts`
- `backend/src/domain/fefo.ts`, `fefo.test.ts`
- `backend/test/concurrency.int.test.ts`, `test/ledger.int.test.ts`
- `frontend/src/pages/coletor/Armazenagem.tsx`, `pages/coletor/Ressuprimento.tsx`
- `frontend/src/pages/gestao/Estoque.tsx`, `pages/gestao/Kardex.tsx`

Aceite: baixas concorrentes nunca deixam saldo negativo; o ressuprimento sempre escolhe o lote que vence primeiro.

## Módulo 4 - Copiloto de Prevenção de Perdas
Entrega: snapshot, adapter mock e OCI, validação, histórico e painel.

Criar:
- `backend/src/modules/copilot/{routes,service,repository,snapshot}.ts`
- `backend/src/modules/copilot/schema.ts`, `prompt.ts`
- `backend/src/ai/AiProvider.ts`, `ai/MockAiProvider.ts`, `ai/OciAiProvider.ts`, `ai/factory.ts`
- `backend/test/copilot.int.test.ts`
- `frontend/src/pages/gestao/Dashboard.tsx`, `pages/gestao/Copiloto.tsx`
- `docs/OCI_SETUP.md`

Aceite: o CI roda sem credencial OCI; referência inexistente na resposta da IA é rejeitada.

## Módulo 5 - QA E2E e entrega
Entrega: fluxos críticos no Selenium em container e pipeline completo.

Criar:
- `e2e-selenium/package.json`, `tsconfig.json`, `Dockerfile`
- `e2e-selenium/src/driver.ts`
- `e2e-selenium/src/pages/{LoginPage,ConferenciaPage,RessuprimentoPage,CopilotoPage}.ts`
- `e2e-selenium/tests/{recebimento,ressuprimento,copiloto}.e2e.test.ts`
- `database/seed-e2e.sql`
- `scripts/e2e.sh`, `scripts/smoke-test.sh`
- `.github/workflows/e2e.yml` (com screenshots e logs como artefatos)
- `README.md`

Aceite: `make e2e` passa do zero, localmente e no GitHub Actions.