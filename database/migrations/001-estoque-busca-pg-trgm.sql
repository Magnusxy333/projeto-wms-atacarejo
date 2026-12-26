-- Busca parcial na tela de Estoque. Idempotente: pode ser executado mais de uma vez.
-- Executar como wms_owner (precisa de CREATE no banco para instalar pg_trgm).
BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS ix_products_name_trgm ON products  USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS ix_products_sku_trgm  ON products  USING gin (sku gin_trgm_ops);
CREATE INDEX IF NOT EXISTS ix_lots_code_trgm     ON lots      USING gin (lot_code gin_trgm_ops);
CREATE INDEX IF NOT EXISTS ix_locations_code_trgm ON locations USING gin (code gin_trgm_ops);

COMMIT;

ANALYZE products;
ANALYZE lots;
ANALYZE locations;
