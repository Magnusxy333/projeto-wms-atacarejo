<!-- docs/SPEC.md -->
# WMS Atacarejo com Copiloto de Prevenção de Perdas

Versão 1.0. Este documento é a fonte de verdade dos módulos.

## 1. Arquitetura

```mermaid
flowchart LR
  B[Navegador: painel e coletor] --> W[web: Nginx + React]
  W -->|/api| A[api: Node + TS + Fastify]
  A -->|pg| P[(postgres 17)]
  A -->|AiProvider| M[mock]
  A -->|AiProvider| O[OCI Generative AI]
  E[e2e: runner] -->|WebDriver :4444| S[selenium/standalone-chrome]
  S --> W
  E -->|seed/reset| P
```

| Serviço | Imagem/base | Porta | Função |
|---|---|---|---|
| `postgres` | `postgres:17` | 5432 | Banco; aplica `schema.sql` e seeds na 1ª subida |
| `api` | Node 24 LTS (multi-stage) | 3000 | REST, regras de negócio, adapter de IA |
| `web` | Nginx + build Vite | 8080 | SPA e proxy `/api` |
| `selenium` | `selenium/standalone-chrome` (tag fixa) | 4444, 7900 | Navegador remoto (perfil `e2e`) |
| `e2e` | Node 24 LTS | - | Testes WebDriver (perfil `e2e`) |

Todos os serviços têm healthcheck e sobem com `depends_on: condition: service_healthy`.

### 1.1 Camadas do backend

`routes` (HTTP e validação Zod) → `services` (regra e transação) → `repositories` (SQL com `pg`).
Somente o service abre transação, pelo helper `withTransaction`. Repositórios recebem o `PoolClient`.

### 1.2 Variáveis de ambiente

| Variável | Exemplo | Observação |
|---|---|---|
| `DATABASE_URL` | `postgres://wms_api:...@postgres:5432/wms` | Login membro do role `wms_app`, nunca o dono do schema |
| `JWT_SECRET` | - | Obrigatória |
| `AI_PROVIDER` | `mock` ou `oci` | Padrão `mock` |
| `OCI_AUTH` | `config_file` ou `instance_principal` | Só com `oci` |
| `OCI_COMPARTMENT_ID` | OCID | Só com `oci` |
| `OCI_GENAI_ENDPOINT` | URL do serviço de inferência | A região deve oferecer o modelo escolhido |
| `OCI_GENAI_MODEL_ID` | OCID ou nome do modelo | Nunca fixo no código |
| `AI_TIMEOUT_MS` | `30000` | |

Credenciais OCI não entram no repositório nem na imagem. O CI usa apenas `mock`.

## 2. Regras de negócio

### RN01 - Endereçamento
- Hierarquia: Depósito > Zona > Rua > Prédio > Nível.
- Zonas: `SECO`, `RESFRIADO`, `CONGELADO`, `HORTIFRUTI`, `QUIMICOS`.
- Nível: `PISO_PICKING` ou `AEREO_PULMAO`.
- Papel do endereço: `ARMAZENAGEM`, `STAGING` (doca) ou `QUARENTENA`.
- A posição de um endereço na hierarquia é imutável. Para mudar, inativa-se e cria-se outro.

### RN02 - Segregação
- `produto.storage_zone` deve ser **igual** ao tipo da zona do endereço. Não há exceções.
- Todo químico tem `storage_zone = QUIMICOS`, e nenhum alimento pode usar essa zona.
- Vale também para staging e quarentena: cada zona tem os seus.
- Validada no service (mensagem amigável) e no trigger do ledger (garantia).

### RN03 - Unidades de medida
- Unidade base por produto: `UN`, `G` ou `ML`. É imutável.
- Entrada em `CAIXA_MASTER` ou `PALETE`, com fator inteiro para a unidade base.
- Todo saldo e todo lançamento usam `BIGINT` na unidade base.
- O fator é imutável e fica registrado em cada contagem.
- Na API, `BIGINT` trafega como número somente até `Number.MAX_SAFE_INTEGER`; acima disso é erro.

### RN04 - Recebimento cego
1. Importa a NF-e (JSON simplificado nesta versão).
2. O conferente conta sem ver quantidades, lotes ou validades da nota.
3. Ao finalizar, o backend compara a contagem com a nota, por produto e lote, na unidade base.
4. Tipos de divergência: `FALTA`, `SOBRA`, `PRODUTO_NAO_CONSTA`, `LOTE_DIVERGENTE`, `SHELF_LIFE_INSUFICIENTE`, `AVARIA`.
5. O gerente resolve cada divergência (`ACEITA` ou `RECUSADA`) e aprova o recebimento.
6. A aprovação gera lançamentos `RECEBIMENTO` no staging da zona de cada produto. Mercadoria recusada não entra no estoque. Avaria aceita vai para quarentena.
7. A armazenagem move do staging para o endereço definitivo.

Shelf-life: `validade - hoje >= produto.min_shelf_life_days`. Abaixo disso gera divergência.

### RN05 - FEFO e ressuprimento
- Ordem: `expiry_date ASC NULLS LAST, lot_id, location_id`.
- Lotes vencidos ou `BLOQUEADO` não vão para o piso nem saem como venda.
- Ruptura: saldo utilizável no slot de picking abaixo do mínimo **e** saldo utilizável no aéreo do mesmo depósito.
- Ressuprimento usa o lote que vence primeiro. Só passa ao próximo quando o anterior acaba.
- A tarefa não reserva saldo. A execução trava os saldos e revalida o FEFO; se mudou, responde `409`.
- "Hoje" é a data em `America/Sao_Paulo`.

### RN06 - Ledger e concorrência
- `stock_ledger` é append-only: sem `UPDATE`, `DELETE` ou `TRUNCATE`.
- `stock_balances` é uma projeção, alterada somente pelo trigger do ledger.
- Correção se faz com `ESTORNO` ou ajuste com motivo.
- Transferência, armazenagem e ressuprimento geram duas linhas com o mesmo `movement_id` e soma zero por lote.

Fluxo de toda baixa ou movimentação:

```sql
BEGIN;  -- READ COMMITTED
SELECT quantity_base, lot_id, location_id
  FROM stock_balances
 WHERE product_id = $1 AND level_type = $2
   AND location_role = 'ARMAZENAGEM' AND quantity_base > 0
 ORDER BY expiry_date, lot_id, location_id
   FOR UPDATE;
-- filtra o depósito, valida e insere no stock_ledger
COMMIT;
```

- Quando houver vários saldos, travar sempre na mesma ordem.
- Em `40P01` ou `40001`, repetir a transação até 3 vezes.
- Todo `POST` que mexe em estoque exige o header `Idempotency-Key`.

## 3. API REST (`/api/v1`)

Autenticação por JWT (`Authorization: Bearer`). Perfis: `ADMIN`, `GERENTE`, `CONFERENTE`, `OPERADOR`.
`ADMIN` acessa tudo.

| Método | Rota | Perfil | Descrição |
|---|---|---|---|
| GET | `/health` | público | API e banco |
| POST | `/auth/login` | público | Emite o token |
| GET | `/auth/me` | todos | Usuário logado |
| GET, POST | `/warehouses` | ADMIN | Depósitos |
| GET, POST | `/zones` | ADMIN | Zonas |
| GET, POST | `/aisles` | ADMIN | Ruas |
| GET, POST | `/buildings` | ADMIN | Prédios |
| GET, POST, PATCH | `/locations` | ADMIN | Endereços (PATCH só ativa/inativa) |
| GET, POST, PATCH | `/products` | GERENTE | Produtos |
| GET, POST | `/products/:id/uoms` | GERENTE | Conversões |
| PUT, DELETE | `/products/:id/picking-slots/:locationId` | GERENTE | Mín/máx no piso |
| GET, POST | `/suppliers` | GERENTE | Fornecedores |
| POST | `/inbound-invoices` | GERENTE | Importa NF-e |
| POST | `/receipts` | GERENTE | Abre recebimento de uma NF-e |
| GET | `/receipts`, `/receipts/:id` | CONFERENTE, GERENTE | Visão cega para o conferente |
| POST | `/receipts/:id/counts` | CONFERENTE | Registra contagem |
| POST | `/receipts/:id/finish` | CONFERENTE | Compara e gera divergências |
| GET | `/receipts/:id/divergences` | GERENTE | Lista divergências |
| POST | `/divergences/:id/resolve` | GERENTE | Aceita ou recusa |
| POST | `/receipts/:id/approve` | GERENTE | Lança no ledger |
| POST | `/receipts/:id/reject` | GERENTE | Rejeita a carga |
| GET | `/stock/balances` | todos | Saldos por produto, lote e endereço |
| GET | `/stock/ledger` | GERENTE | Kardex paginado |
| POST | `/stock/putaway` | OPERADOR | Staging para armazenagem |
| POST | `/stock/transfers` | OPERADOR | Entre endereços |
| POST | `/stock/issues` | OPERADOR | Saída por venda (FEFO) |
| POST | `/stock/adjustments` | GERENTE | Ajuste com motivo |
| POST | `/stock/losses` | GERENTE | Perda por vencimento ou avaria |
| POST | `/stock/reversals` | GERENTE | Estorno |
| PATCH | `/lots/:id/status` | GERENTE | Libera ou bloqueia lote |
| GET | `/alerts/expiring?days=7\|15` | GERENTE | Vencidos e a vencer |
| GET | `/alerts/ruptures` | GERENTE, OPERADOR | Rupturas no piso |
| GET | `/alerts/supplier-divergences` | GERENTE | Recorrências em 90 dias |
| POST | `/replenishment/tasks/generate` | GERENTE | Cria tarefas por FEFO |
| GET | `/replenishment/tasks` | OPERADOR, GERENTE | Fila |
| POST | `/replenishment/tasks/:id/execute` | OPERADOR | Confirma e movimenta |
| POST | `/replenishment/tasks/:id/cancel` | GERENTE | Cancela |
| POST | `/copilot/reports` | GERENTE | Gera plano de ação |
| GET | `/copilot/reports`, `/copilot/reports/:id` | GERENTE | Histórico |

### 3.1 Erros

Formato: `{ "error": { "code": "...", "message": "...", "details": {} } }`

| SQLSTATE | code | HTTP |
|---|---|---|
| `WM001` | `SEGREGATION_VIOLATION` | 422 |
| `WM002` | `INSUFFICIENT_STOCK` | 409 |
| `WM003` | `LEDGER_IMMUTABLE` | 409 |
| `WM004` | `DIRECT_BALANCE_WRITE` | 500 |
| `WM005` | `LOT_EXPIRED_OR_BLOCKED` | 422 |
| `WM006` | `INVALID_MASTER_DATA` | 422 |
| `WM007` | `UNBALANCED_MOVEMENT` | 500 |
| `23505` | `CONFLICT` | 409 |

Validação de entrada responde `400`; autenticação, `401`; perfil, `403`.

## 4. Copiloto de Prevenção de Perdas

### 4.1 Fluxo
1. O backend consulta o PostgreSQL e monta o `snapshot`. A IA não gera nem executa SQL.
2. O `AiProvider` recebe o snapshot: `generatePlan(snapshot): Promise<unknown>`.
3. A resposta é validada contra o schema. Toda `ref` citada precisa existir no snapshot.
4. Resposta inválida: uma nova tentativa; persistindo, grava `ERRO` e responde `502`.
5. Snapshot, saída, modelo, latência e usuário são gravados em `copilot_reports`.

Regras: nenhuma ação é executada automaticamente; nomes de produtos e fornecedores são tratados como dados, nunca como instruções; dados pessoais não são enviados; cada lista leva no máximo 30 itens, por urgência, com o total omitido informado.

### 4.2 Requisição
`POST /copilot/reports`

```json
{ "warehouse_id": 1, "horizon_days": 15 }
```

`horizon_days` aceita `7` ou `15`.

### 4.3 Snapshot enviado à IA

```json
{
  "generated_at": "2026-12-21T12:00:00-03:00",
  "warehouse_id": 1,
  "horizon_days": 15,
  "expiring_lots": [
    { "ref": "EXP-1", "sku": "IOG-170", "product": "Iogurte 170g", "lot": "L2311",
      "expiry_date": "2026-12-26", "days_to_expiry": 5, "quantity_base": 480,
      "base_uom": "UN", "location": "RES-01-02-3", "level_type": "AEREO_PULMAO" }
  ],
  "floor_ruptures": [
    { "ref": "RUP-1", "sku": "ARZ-5KG", "product": "Arroz 5kg", "floor_qty": 4,
      "min_qty": 40, "aerial_qty": 600, "base_uom": "UN", "next_expiry": "2027-03-10" }
  ],
  "supplier_divergences": [
    { "ref": "SUP-1", "supplier": "Fornecedor X", "type": "FALTA",
      "receipts_affected": 3, "window_days": 90 }
  ],
  "omitted": { "expiring_lots": 0, "floor_ruptures": 0, "supplier_divergences": 0 }
}
```

### 4.4 Contrato de saída (JSON Schema)

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["schema_version", "resumo", "acoes", "alertas_dados"],
  "properties": {
    "schema_version": { "const": "1.0" },
    "resumo": { "type": "string", "maxLength": 600 },
    "acoes": {
      "type": "array",
      "maxItems": 20,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["id", "prioridade", "tipo", "titulo", "justificativa",
                     "evidencias", "passos", "responsavel", "prazo_horas"],
        "properties": {
          "id": { "type": "string" },
          "prioridade": { "enum": ["CRITICA", "ALTA", "MEDIA", "BAIXA"] },
          "tipo": { "enum": ["REBAIXA_PRECO", "RESSUPRIMENTO", "BLOQUEIO_LOTE",
                             "DESCARTE", "COBRAR_FORNECEDOR", "AUDITORIA_CONTAGEM"] },
          "titulo": { "type": "string", "maxLength": 120 },
          "justificativa": { "type": "string", "maxLength": 500 },
          "evidencias": { "type": "array", "minItems": 1, "items": { "type": "string" } },
          "passos": { "type": "array", "minItems": 1, "maxItems": 6, "items": { "type": "string" } },
          "responsavel": { "enum": ["GERENTE", "OPERADOR", "CONFERENTE", "COMPRAS"] },
          "prazo_horas": { "type": "integer", "minimum": 1, "maximum": 360 }
        }
      }
    },
    "alertas_dados": { "type": "array", "items": { "type": "string" } }
  }
}
```

### 4.5 Resposta da API

```json
{
  "id": 42,
  "status": "SUCESSO",
  "provider": "mock",
  "model_id": "mock-v1",
  "created_at": "2026-12-21T15:00:02Z",
  "plan": {
    "schema_version": "1.0",
    "resumo": "1 lote vence em 5 dias e há 1 ruptura com estoque no aéreo.",
    "acoes": [
      { "id": "A1", "prioridade": "CRITICA", "tipo": "REBAIXA_PRECO",
        "titulo": "Acelerar giro do lote L2311",
        "justificativa": "480 UN vencem em 5 dias.",
        "evidencias": ["EXP-1"],
        "passos": ["Aprovar rebaixa", "Ressuprir o piso com o lote L2311"],
        "responsavel": "GERENTE", "prazo_horas": 12 }
    ],
    "alertas_dados": []
  }
}
```

O provider `mock` é determinístico: gera as ações por regra a partir do snapshot.

## 5. Qualidade

- Unitários: conversão de UOM, FEFO, comparação do recebimento, validação da saída da IA.
- Integração com PostgreSQL real: triggers e concorrência (ex.: 20 baixas paralelas sem saldo negativo).
- E2E Selenium: login, recebimento cego, armazenagem, ressuprimento e copiloto em `mock`.
- Elementos testáveis usam `data-testid`; esperas explícitas, sem `sleep`.