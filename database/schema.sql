-- database/schema.sql
-- PostgreSQL 17. Executar uma vez, em banco vazio, com o usuário dono.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- =========================================================
-- ENUMS
-- =========================================================
CREATE TYPE zone_type         AS ENUM ('SECO','RESFRIADO','CONGELADO','HORTIFRUTI','QUIMICOS');
CREATE TYPE level_type        AS ENUM ('PISO_PICKING','AEREO_PULMAO');
CREATE TYPE location_role     AS ENUM ('ARMAZENAGEM','STAGING','QUARENTENA');
CREATE TYPE base_uom          AS ENUM ('UN','G','ML');
CREATE TYPE uom_code          AS ENUM ('UN','G','ML','CAIXA_MASTER','PALETE');
CREATE TYPE user_role         AS ENUM ('ADMIN','GERENTE','CONFERENTE','OPERADOR');
CREATE TYPE lot_status        AS ENUM ('LIBERADO','BLOQUEADO');
CREATE TYPE receipt_status    AS ENUM ('AGUARDANDO_CONFERENCIA','EM_CONFERENCIA','COM_DIVERGENCIA',
                                       'CONFERIDO','APROVADO','REJEITADO');
CREATE TYPE divergence_type   AS ENUM ('FALTA','SOBRA','PRODUTO_NAO_CONSTA','LOTE_DIVERGENTE',
                                       'SHELF_LIFE_INSUFICIENTE','AVARIA');
CREATE TYPE divergence_status AS ENUM ('PENDENTE','ACEITA','RECUSADA');
CREATE TYPE movement_type     AS ENUM ('RECEBIMENTO','ARMAZENAGEM','RESSUPRIMENTO','TRANSFERENCIA',
                                       'SAIDA_VENDA','AJUSTE_POSITIVO','AJUSTE_NEGATIVO',
                                       'PERDA_VENCIMENTO','PERDA_AVARIA','ESTORNO');
CREATE TYPE task_status       AS ENUM ('PENDENTE','EM_EXECUCAO','CONCLUIDA','CANCELADA');
CREATE TYPE copilot_status    AS ENUM ('SUCESSO','ERRO');

CREATE FUNCTION wms_today() RETURNS date
LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date $$;

-- =========================================================
-- USUÁRIOS
-- =========================================================
CREATE TABLE users (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          text NOT NULL,
  email         text NOT NULL,
  password_hash text NOT NULL,
  role          user_role NOT NULL,
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_users_email ON users (lower(email));

-- =========================================================
-- ENDEREÇAMENTO
-- =========================================================
CREATE TABLE warehouses (
  id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code   text NOT NULL UNIQUE,
  name   text NOT NULL,
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE zones (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  warehouse_id bigint NOT NULL REFERENCES warehouses(id),
  code         text NOT NULL,
  type         zone_type NOT NULL,
  UNIQUE (warehouse_id, code)
);

CREATE TABLE aisles (
  id      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  zone_id bigint NOT NULL REFERENCES zones(id),
  code    text NOT NULL,
  UNIQUE (zone_id, code)
);

CREATE TABLE buildings (
  id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  aisle_id bigint NOT NULL REFERENCES aisles(id),
  code     text NOT NULL,
  UNIQUE (aisle_id, code)
);

CREATE TABLE locations (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  building_id  bigint NOT NULL REFERENCES buildings(id),
  level_number smallint NOT NULL CHECK (level_number >= 0),
  level_type   level_type NOT NULL,
  role         location_role NOT NULL DEFAULT 'ARMAZENAGEM',
  code         text NOT NULL UNIQUE,  -- ex.: CD1-RES-01-02-3
  active       boolean NOT NULL DEFAULT true,
  UNIQUE (building_id, level_number, code)
);
CREATE INDEX ix_locations_building ON locations (building_id);

CREATE VIEW v_location AS
SELECT l.id AS location_id, l.code, l.level_type, l.role, l.active,
       z.id AS zone_id, z.type AS zone_type, z.warehouse_id
  FROM locations l
  JOIN buildings b ON b.id = l.building_id
  JOIN aisles a    ON a.id = b.aisle_id
  JOIN zones z     ON z.id = a.zone_id;

-- =========================================================
-- PRODUTOS E UOM
-- =========================================================
CREATE TABLE products (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sku                 text NOT NULL UNIQUE,
  name                text NOT NULL,
  category            text NOT NULL,
  base_uom            base_uom NOT NULL,
  storage_zone        zone_type NOT NULL,
  is_chemical         boolean NOT NULL DEFAULT false,
  controls_expiry     boolean NOT NULL DEFAULT true,
  min_shelf_life_days integer NOT NULL DEFAULT 0 CHECK (min_shelf_life_days >= 0),
  active              boolean NOT NULL DEFAULT true,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_product_chemical CHECK (is_chemical = (storage_zone = 'QUIMICOS'))
);

CREATE TABLE product_uoms (
  product_id     bigint NOT NULL REFERENCES products(id),
  uom            uom_code NOT NULL,
  factor_to_base bigint NOT NULL CHECK (factor_to_base > 0),
  barcode        text UNIQUE,
  PRIMARY KEY (product_id, uom),
  UNIQUE (product_id, uom, factor_to_base),
  CONSTRAINT ck_base_factor CHECK (uom IN ('CAIXA_MASTER','PALETE') OR factor_to_base = 1)
);

CREATE TABLE product_picking_slots (
  product_id   bigint NOT NULL REFERENCES products(id),
  location_id  bigint NOT NULL REFERENCES locations(id),
  min_qty_base bigint NOT NULL CHECK (min_qty_base >= 0),
  max_qty_base bigint NOT NULL,
  PRIMARY KEY (product_id, location_id),
  CHECK (max_qty_base > 0 AND max_qty_base >= min_qty_base)
);
CREATE INDEX ix_slots_location ON product_picking_slots (location_id);

-- =========================================================
-- FORNECEDORES E LOTES
-- =========================================================
CREATE TABLE suppliers (
  id     bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cnpj   varchar(14) NOT NULL UNIQUE CHECK (cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$'), -- aceita CNPJ alfanumérico
  name   text NOT NULL,
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE lots (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id       bigint NOT NULL REFERENCES products(id),
  supplier_id      bigint REFERENCES suppliers(id),
  lot_code         text NOT NULL,
  manufacture_date date,
  expiry_date      date,
  status           lot_status NOT NULL DEFAULT 'LIBERADO',
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, lot_code),
  UNIQUE (id, product_id),
  CHECK (manufacture_date IS NULL OR expiry_date IS NULL OR expiry_date >= manufacture_date)
);
CREATE INDEX ix_lots_fefo ON lots (product_id, expiry_date, id);

-- =========================================================
-- RECEBIMENTO
-- =========================================================
CREATE TABLE inbound_invoices (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  supplier_id  bigint NOT NULL REFERENCES suppliers(id),
  access_key   char(44) NOT NULL UNIQUE CHECK (access_key ~ '^[0-9A-Z]{44}$'),
  number       text NOT NULL,
  series       text NOT NULL,
  issued_at    timestamptz NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ix_invoices_supplier ON inbound_invoices (supplier_id);

CREATE TABLE inbound_invoice_items (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invoice_id     bigint NOT NULL REFERENCES inbound_invoices(id) ON DELETE CASCADE,
  line_number    integer NOT NULL CHECK (line_number > 0),
  product_id     bigint NOT NULL REFERENCES products(id),
  original_uom   text NOT NULL,
  original_qty   numeric(15,4) NOT NULL CHECK (original_qty > 0),
  factor_to_base bigint NOT NULL CHECK (factor_to_base > 0),
  quantity_base  bigint NOT NULL CHECK (quantity_base > 0),
  lot_code       text,
  expiry_date    date,
  UNIQUE (invoice_id, line_number),
  CHECK (original_qty * factor_to_base = quantity_base)
);

CREATE TABLE receipts (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invoice_id   bigint NOT NULL UNIQUE REFERENCES inbound_invoices(id),
  warehouse_id bigint NOT NULL REFERENCES warehouses(id),
  status       receipt_status NOT NULL DEFAULT 'AGUARDANDO_CONFERENCIA',
  started_by   bigint REFERENCES users(id),
  approved_by  bigint REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  approved_at  timestamptz,
  CHECK (status <> 'APROVADO' OR (approved_by IS NOT NULL AND approved_at IS NOT NULL))
);
CREATE INDEX ix_receipts_status ON receipts (status, created_at);

CREATE TABLE receipt_counts (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  receipt_id       bigint NOT NULL REFERENCES receipts(id),
  product_id       bigint NOT NULL,
  uom              uom_code NOT NULL,
  factor_to_base   bigint NOT NULL,
  quantity         bigint NOT NULL CHECK (quantity > 0),
  quantity_base    bigint GENERATED ALWAYS AS (quantity * factor_to_base) STORED,
  lot_code         text NOT NULL,
  manufacture_date date,
  expiry_date      date,
  damaged          boolean NOT NULL DEFAULT false,
  counted_by       bigint NOT NULL REFERENCES users(id),
  counted_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (product_id, uom, factor_to_base)
    REFERENCES product_uoms (product_id, uom, factor_to_base)
);
CREATE INDEX ix_counts_receipt ON receipt_counts (receipt_id, product_id, lot_code);

CREATE TABLE receipt_divergences (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  receipt_id        bigint NOT NULL REFERENCES receipts(id),
  product_id        bigint NOT NULL REFERENCES products(id),
  type              divergence_type NOT NULL,
  lot_code          text,
  expected_qty_base bigint NOT NULL DEFAULT 0 CHECK (expected_qty_base >= 0),
  counted_qty_base  bigint NOT NULL DEFAULT 0 CHECK (counted_qty_base >= 0),
  status            divergence_status NOT NULL DEFAULT 'PENDENTE',
  resolved_by       bigint REFERENCES users(id),
  resolved_at       timestamptz,
  resolution_note   text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (status = 'PENDENTE' OR (resolved_by IS NOT NULL AND resolved_at IS NOT NULL))
);
CREATE INDEX ix_divergences_receipt ON receipt_divergences (receipt_id);
CREATE INDEX ix_divergences_recent  ON receipt_divergences (created_at, type);

-- =========================================================
-- LEDGER E SALDOS
-- =========================================================
CREATE TABLE stock_ledger (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  movement_id        uuid NOT NULL,
  movement_type      movement_type NOT NULL,
  product_id         bigint NOT NULL REFERENCES products(id),
  lot_id             bigint NOT NULL,
  location_id        bigint NOT NULL REFERENCES locations(id),
  quantity_base      bigint NOT NULL CHECK (quantity_base <> 0),
  balance_after      bigint NOT NULL CHECK (balance_after >= 0),
  reference_type     text,
  reference_id       bigint,
  reversed_ledger_id bigint UNIQUE REFERENCES stock_ledger(id),
  reason             text,
  user_id            bigint NOT NULL REFERENCES users(id),
  occurred_at        timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (lot_id, product_id) REFERENCES lots (id, product_id),
  CONSTRAINT ck_ledger_sign CHECK (
    CASE
      WHEN movement_type IN ('RECEBIMENTO','AJUSTE_POSITIVO') THEN quantity_base > 0
      WHEN movement_type IN ('SAIDA_VENDA','AJUSTE_NEGATIVO','PERDA_VENCIMENTO','PERDA_AVARIA')
        THEN quantity_base < 0
      ELSE true
    END),
  CONSTRAINT ck_ledger_reversal CHECK ((movement_type = 'ESTORNO') = (reversed_ledger_id IS NOT NULL)),
  CONSTRAINT ck_ledger_reason CHECK (
    movement_type NOT IN ('AJUSTE_POSITIVO','AJUSTE_NEGATIVO','PERDA_VENCIMENTO','PERDA_AVARIA','ESTORNO')
    OR length(btrim(coalesce(reason,''))) > 0)
);
CREATE INDEX ix_ledger_product  ON stock_ledger (product_id, occurred_at DESC);
CREATE INDEX ix_ledger_location ON stock_ledger (location_id, occurred_at DESC);
CREATE INDEX ix_ledger_lot      ON stock_ledger (lot_id);
CREATE INDEX ix_ledger_movement ON stock_ledger (movement_id);

-- level_type, location_role e expiry_date são cópias de colunas imutáveis (índice FEFO)
CREATE TABLE stock_balances (
  location_id   bigint NOT NULL REFERENCES locations(id),
  lot_id        bigint NOT NULL,
  product_id    bigint NOT NULL,
  level_type    level_type NOT NULL,
  location_role location_role NOT NULL,
  expiry_date   date,
  quantity_base bigint NOT NULL CHECK (quantity_base >= 0),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (location_id, lot_id),
  FOREIGN KEY (lot_id, product_id) REFERENCES lots (id, product_id)
);
CREATE INDEX ix_balances_fefo ON stock_balances (product_id, level_type, expiry_date, lot_id, location_id)
  WHERE quantity_base > 0 AND location_role = 'ARMAZENAGEM';
CREATE INDEX ix_balances_expiring ON stock_balances (expiry_date) WHERE quantity_base > 0;
CREATE INDEX ix_balances_product  ON stock_balances (product_id) WHERE quantity_base > 0;

-- =========================================================
-- RESSUPRIMENTO, COPILOTO, IDEMPOTÊNCIA
-- =========================================================
CREATE TABLE replenishment_tasks (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id       bigint NOT NULL,
  lot_id           bigint NOT NULL,
  from_location_id bigint NOT NULL REFERENCES locations(id),
  to_location_id   bigint NOT NULL REFERENCES locations(id),
  quantity_base    bigint NOT NULL CHECK (quantity_base > 0),
  status           task_status NOT NULL DEFAULT 'PENDENTE',
  movement_id      uuid,
  created_by       bigint NOT NULL REFERENCES users(id),
  executed_by      bigint REFERENCES users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  executed_at      timestamptz,
  FOREIGN KEY (lot_id, product_id) REFERENCES lots (id, product_id),
  CHECK (from_location_id <> to_location_id),
  CHECK (status <> 'CONCLUIDA'
         OR (movement_id IS NOT NULL AND executed_by IS NOT NULL AND executed_at IS NOT NULL))
);
CREATE UNIQUE INDEX uq_task_open ON replenishment_tasks (product_id, to_location_id)
  WHERE status IN ('PENDENTE','EM_EXECUCAO');
CREATE INDEX ix_tasks_queue ON replenishment_tasks (status, created_at);

CREATE TABLE copilot_reports (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  warehouse_id   bigint NOT NULL REFERENCES warehouses(id),
  requested_by   bigint NOT NULL REFERENCES users(id),
  horizon_days   smallint NOT NULL CHECK (horizon_days IN (7,15)),
  provider       text NOT NULL CHECK (provider IN ('oci','mock')),
  model_id       text NOT NULL,
  prompt_version text NOT NULL,
  status         copilot_status NOT NULL,
  input_snapshot jsonb NOT NULL,
  output         jsonb,
  error_message  text,
  latency_ms     integer CHECK (latency_ms >= 0),
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'SUCESSO' AND output IS NOT NULL) OR (status = 'ERRO' AND error_message IS NOT NULL))
);
CREATE INDEX ix_copilot_history ON copilot_reports (warehouse_id, created_at DESC);

CREATE TABLE idempotency_keys (
  user_id         bigint NOT NULL REFERENCES users(id),
  key             text NOT NULL,
  endpoint        text NOT NULL,
  request_hash    text NOT NULL,
  response_status integer,
  response_body   jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);

-- =========================================================
-- TRIGGERS: CADASTROS
-- =========================================================
CREATE FUNCTION trg_immutable_columns() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE col text;
BEGIN
  FOREACH col IN ARRAY TG_ARGV LOOP
    IF (to_jsonb(OLD) -> col) IS DISTINCT FROM (to_jsonb(NEW) -> col) THEN
      RAISE EXCEPTION 'Campo % de % é imutável', col, TG_TABLE_NAME USING ERRCODE = 'WM006';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;

CREATE TRIGGER zones_immutable BEFORE UPDATE ON zones
  FOR EACH ROW EXECUTE FUNCTION trg_immutable_columns('warehouse_id','type');
CREATE TRIGGER aisles_immutable BEFORE UPDATE ON aisles
  FOR EACH ROW EXECUTE FUNCTION trg_immutable_columns('zone_id');
CREATE TRIGGER buildings_immutable BEFORE UPDATE ON buildings
  FOR EACH ROW EXECUTE FUNCTION trg_immutable_columns('aisle_id');
CREATE TRIGGER locations_immutable BEFORE UPDATE ON locations
  FOR EACH ROW EXECUTE FUNCTION trg_immutable_columns('building_id','level_type','role');
CREATE TRIGGER products_immutable BEFORE UPDATE ON products
  FOR EACH ROW EXECUTE FUNCTION trg_immutable_columns('base_uom','controls_expiry');
CREATE TRIGGER uoms_immutable BEFORE UPDATE ON product_uoms
  FOR EACH ROW EXECUTE FUNCTION trg_immutable_columns('product_id','uom','factor_to_base');
CREATE TRIGGER lots_immutable BEFORE UPDATE ON lots
  FOR EACH ROW EXECUTE FUNCTION trg_immutable_columns('product_id','lot_code','expiry_date');

CREATE FUNCTION trg_check_uom() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.uom IN ('UN','G','ML') AND NEW.uom::text <>
     (SELECT base_uom::text FROM products WHERE id = NEW.product_id) THEN
    RAISE EXCEPTION 'UOM base incompatível com o produto' USING ERRCODE = 'WM006';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER uoms_check BEFORE INSERT ON product_uoms
  FOR EACH ROW EXECUTE FUNCTION trg_check_uom();

CREATE FUNCTION trg_check_lot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.expiry_date IS NULL
     AND (SELECT controls_expiry FROM products WHERE id = NEW.product_id) THEN
    RAISE EXCEPTION 'Produto exige data de validade' USING ERRCODE = 'WM006';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER lots_check BEFORE INSERT ON lots
  FOR EACH ROW EXECUTE FUNCTION trg_check_lot();

CREATE FUNCTION trg_check_slot() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_zone zone_type; v_loc v_location%ROWTYPE;
BEGIN
  SELECT storage_zone INTO v_zone FROM products WHERE id = NEW.product_id FOR SHARE;
  SELECT * INTO v_loc FROM v_location WHERE location_id = NEW.location_id;
  IF v_loc.zone_type <> v_zone THEN
    RAISE EXCEPTION 'Segregação: produto % em zona %', v_zone, v_loc.zone_type USING ERRCODE = 'WM001';
  END IF;
  IF v_loc.level_type <> 'PISO_PICKING' OR v_loc.role <> 'ARMAZENAGEM' THEN
    RAISE EXCEPTION 'Slot exige endereço de picking' USING ERRCODE = 'WM006';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER slots_check BEFORE INSERT OR UPDATE ON product_picking_slots
  FOR EACH ROW EXECUTE FUNCTION trg_check_slot();

CREATE FUNCTION trg_product_zone_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.storage_zone <> OLD.storage_zone AND (
       EXISTS (SELECT 1 FROM stock_balances WHERE product_id = OLD.id AND quantity_base > 0)
    OR EXISTS (SELECT 1 FROM product_picking_slots WHERE product_id = OLD.id)) THEN
    RAISE EXCEPTION 'Produto com estoque ou slot não pode mudar de zona' USING ERRCODE = 'WM001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER products_zone_change BEFORE UPDATE OF storage_zone ON products
  FOR EACH ROW EXECUTE FUNCTION trg_product_zone_change();

-- =========================================================
-- TRIGGERS: LEDGER
-- =========================================================
-- Valida as regras e projeta o saldo. É o único caminho de escrita em stock_balances.
CREATE FUNCTION trg_ledger_apply() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_loc  v_location%ROWTYPE;
  v_zone zone_type;
  v_lot  lots%ROWTYPE;
BEGIN
  SELECT storage_zone INTO v_zone FROM products WHERE id = NEW.product_id FOR SHARE;
  SELECT * INTO v_lot FROM lots WHERE id = NEW.lot_id AND product_id = NEW.product_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lote não pertence ao produto' USING ERRCODE = 'WM006';
  END IF;
  SELECT * INTO v_loc FROM v_location WHERE location_id = NEW.location_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Endereço inexistente' USING ERRCODE = 'WM006';
  END IF;

  IF NEW.quantity_base > 0 THEN
    IF v_loc.zone_type <> v_zone THEN
      RAISE EXCEPTION 'Segregação: produto % em zona %', v_zone, v_loc.zone_type USING ERRCODE = 'WM001';
    END IF;
    IF NOT v_loc.active THEN
      RAISE EXCEPTION 'Endereço % inativo', v_loc.code USING ERRCODE = 'WM006';
    END IF;
  END IF;

  IF (v_lot.status = 'BLOQUEADO' OR v_lot.expiry_date < wms_today()) AND (
       NEW.movement_type = 'SAIDA_VENDA'
    OR (NEW.quantity_base > 0 AND v_loc.level_type = 'PISO_PICKING' AND v_loc.role = 'ARMAZENAGEM')) THEN
    RAISE EXCEPTION 'Lote vencido ou bloqueado' USING ERRCODE = 'WM005';
  END IF;

  IF NEW.quantity_base > 0 THEN
    INSERT INTO stock_balances AS b
      (location_id, lot_id, product_id, level_type, location_role, expiry_date, quantity_base)
    VALUES (NEW.location_id, NEW.lot_id, NEW.product_id, v_loc.level_type, v_loc.role,
            v_lot.expiry_date, NEW.quantity_base)
    ON CONFLICT (location_id, lot_id) DO UPDATE
      SET quantity_base = b.quantity_base + EXCLUDED.quantity_base, updated_at = now()
    RETURNING b.quantity_base INTO NEW.balance_after;
  ELSE
    -- UPDATE separado: um INSERT com valor negativo violaria o CHECK antes do ON CONFLICT
    UPDATE stock_balances
       SET quantity_base = quantity_base + NEW.quantity_base, updated_at = now()
     WHERE location_id = NEW.location_id AND lot_id = NEW.lot_id
       AND quantity_base + NEW.quantity_base >= 0
    RETURNING quantity_base INTO NEW.balance_after;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Saldo insuficiente' USING ERRCODE = 'WM002';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ledger_apply BEFORE INSERT ON stock_ledger
  FOR EACH ROW EXECUTE FUNCTION trg_ledger_apply();

CREATE FUNCTION trg_ledger_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'O ledger é imutável' USING ERRCODE = 'WM003';
END $$;
CREATE TRIGGER ledger_no_change BEFORE UPDATE OR DELETE ON stock_ledger
  FOR EACH ROW EXECUTE FUNCTION trg_ledger_immutable();
CREATE TRIGGER ledger_no_truncate BEFORE TRUNCATE ON stock_ledger
  FOR EACH STATEMENT EXECUTE FUNCTION trg_ledger_immutable();

CREATE FUNCTION trg_balance_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'Saldo só muda por evento no ledger' USING ERRCODE = 'WM004';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER balance_guard BEFORE INSERT OR UPDATE OR DELETE ON stock_balances
  FOR EACH ROW EXECUTE FUNCTION trg_balance_guard();

-- Movimentos internos precisam fechar em zero por lote (verificado no COMMIT)
CREATE FUNCTION trg_movement_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM stock_ledger WHERE movement_id = NEW.movement_id
              GROUP BY lot_id
             HAVING sum(quantity_base) <> 0 OR count(DISTINCT movement_type) > 1) THEN
    RAISE EXCEPTION 'Movimento % não fecha em zero', NEW.movement_id USING ERRCODE = 'WM007';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER ledger_balanced AFTER INSERT ON stock_ledger
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.movement_type IN ('ARMAZENAGEM','RESSUPRIMENTO','TRANSFERENCIA'))
  EXECUTE FUNCTION trg_movement_balanced();

-- =========================================================
-- VIEWS DE ALERTA (base do Copiloto)
-- =========================================================
CREATE VIEW v_expiring_lots AS
SELECT v.warehouse_id, p.id AS product_id, p.sku, p.name AS product_name, p.base_uom,
       l.id AS lot_id, l.lot_code, b.expiry_date,
       b.expiry_date - wms_today() AS days_to_expiry,
       b.quantity_base, v.location_id, v.code AS location_code, b.level_type
  FROM stock_balances b
  JOIN lots l       ON l.id = b.lot_id
  JOIN products p   ON p.id = b.product_id
  JOIN v_location v ON v.location_id = b.location_id
 WHERE b.quantity_base > 0 AND b.expiry_date <= wms_today() + 15;

CREATE VIEW v_floor_ruptures AS
SELECT sv.warehouse_id, p.id AS product_id, p.sku, p.name AS product_name, p.base_uom,
       s.location_id, s.min_qty_base, s.max_qty_base,
       coalesce(f.qty, 0) AS floor_qty_base, a.qty AS aerial_qty_base, a.next_expiry
  FROM product_picking_slots s
  JOIN products p    ON p.id = s.product_id
  JOIN v_location sv ON sv.location_id = s.location_id
  LEFT JOIN LATERAL (
    SELECT sum(b.quantity_base) AS qty
      FROM stock_balances b JOIN lots l ON l.id = b.lot_id
     WHERE b.location_id = s.location_id AND b.product_id = s.product_id
       AND l.status = 'LIBERADO' AND (b.expiry_date IS NULL OR b.expiry_date >= wms_today())
  ) f ON true
  JOIN LATERAL (
    SELECT sum(b.quantity_base) AS qty, min(b.expiry_date) AS next_expiry
      FROM stock_balances b
      JOIN lots l       ON l.id = b.lot_id
      JOIN v_location v ON v.location_id = b.location_id
     WHERE b.product_id = s.product_id AND b.level_type = 'AEREO_PULMAO'
       AND b.location_role = 'ARMAZENAGEM' AND b.quantity_base > 0
       AND v.warehouse_id = sv.warehouse_id AND l.status = 'LIBERADO'
       AND (b.expiry_date IS NULL OR b.expiry_date >= wms_today())
  ) a ON a.qty > 0
 WHERE coalesce(f.qty, 0) < s.min_qty_base;

CREATE VIEW v_supplier_divergences AS
SELECT r.warehouse_id, s.id AS supplier_id, s.name AS supplier_name, d.type,
       count(DISTINCT d.receipt_id) AS receipts_affected
  FROM receipt_divergences d
  JOIN receipts r         ON r.id = d.receipt_id
  JOIN inbound_invoices i ON i.id = r.invoice_id
  JOIN suppliers s        ON s.id = i.supplier_id
 WHERE d.created_at >= now() - interval '90 days'
 GROUP BY r.warehouse_id, s.id, s.name, d.type
HAVING count(DISTINCT d.receipt_id) >= 2;

-- =========================================================
-- BUSCA PARCIAL (ESTOQUE)
-- =========================================================
CREATE INDEX IF NOT EXISTS ix_products_name_trgm ON products  USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS ix_products_sku_trgm  ON products  USING gin (sku gin_trgm_ops);
CREATE INDEX IF NOT EXISTS ix_lots_code_trgm     ON lots      USING gin (lot_code gin_trgm_ops);
CREATE INDEX IF NOT EXISTS ix_locations_code_trgm ON locations USING gin (code gin_trgm_ops);

-- =========================================================
-- PRIVILÉGIOS DA APLICAÇÃO
-- =========================================================
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wms_app') THEN
    CREATE ROLE wms_app NOLOGIN;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO wms_app;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO wms_app;
GRANT DELETE ON product_picking_slots TO wms_app;
REVOKE UPDATE ON stock_ledger FROM wms_app;
REVOKE INSERT, UPDATE ON stock_balances FROM wms_app;
-- SELECT ... FOR UPDATE exige UPDATE em ao menos uma coluna; o guard barra a escrita direta
GRANT UPDATE (updated_at) ON stock_balances TO wms_app;

COMMIT;