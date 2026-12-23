-- Exige o seed. Tudo é desfeito no ROLLBACK final.
\set ON_ERROR_STOP on
\set QUIET on
\pset footer off
BEGIN;

CREATE FUNCTION pg_temp.expect(p_name text, p_code text, p_sql text) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = p_code THEN RETURN 'OK  ' || p_code || '  ' || p_name; END IF;
    RAISE EXCEPTION 'FALHOU %: esperava %, veio % (%)', p_name, p_code, SQLSTATE, SQLERRM;
  END;
  RAISE EXCEPTION 'FALHOU %: comando aceito, esperava %', p_name, p_code;
END $$;

CREATE FUNCTION pg_temp.mov(p_type text, p_lot text, p_loc text, p_qty bigint,
                            p_mov uuid DEFAULT gen_random_uuid()) RETURNS void LANGUAGE sql AS $$
  INSERT INTO stock_ledger (movement_id, movement_type, product_id, lot_id, location_id,
                            quantity_base, reason, user_id)
  SELECT p_mov, p_type::movement_type, l.product_id, l.id, c.id, p_qty, 'teste',
         (SELECT min(id) FROM users)
    FROM lots l, locations c WHERE l.lot_code = p_lot AND c.code = p_loc
$$;

INSERT INTO lots (product_id, lot_code, expiry_date)
SELECT p.id, t.lot, wms_today() + t.days FROM products p
JOIN (VALUES ('ARZ-5KG','T-ARZ',180), ('ARZ-5KG','T-VENC',-1), ('DET-500','T-DET',365)) t(sku, lot, days)
  USING (sku);

SELECT pg_temp.mov('RECEBIMENTO','T-ARZ','CD1-SEC-STG',100) \g /dev/null
SELECT pg_temp.mov('RECEBIMENTO','T-VENC','CD1-SEC-STG',5) \g /dev/null

\pset tuples_only on
SELECT pg_temp.expect('químico em zona de alimento', 'WM001',
  $q$SELECT pg_temp.mov('RECEBIMENTO','T-DET','CD1-SEC-STG',10)$q$);
SELECT pg_temp.expect('alimento em zona química', 'WM001',
  $q$SELECT pg_temp.mov('RECEBIMENTO','T-ARZ','CD1-QUI-STG',10)$q$);
SELECT pg_temp.expect('slot de químico na zona seca', 'WM001',
  $q$INSERT INTO product_picking_slots SELECT p.id, c.id, 1, 2 FROM products p, locations c
     WHERE p.sku = 'DET-500' AND c.code = 'CD1-SEC-01-01-0'$q$);
SELECT pg_temp.expect('químico cadastrado fora de QUIMICOS', '23514',
  $q$UPDATE products SET is_chemical = true WHERE sku = 'ARZ-5KG'$q$);
SELECT pg_temp.expect('saldo insuficiente', 'WM002',
  $q$SELECT pg_temp.mov('SAIDA_VENDA','T-ARZ','CD1-SEC-STG',-1000)$q$);
SELECT pg_temp.expect('venda de lote vencido', 'WM005',
  $q$SELECT pg_temp.mov('SAIDA_VENDA','T-VENC','CD1-SEC-STG',-1)$q$);
SELECT pg_temp.expect('UPDATE no ledger', 'WM003', 'UPDATE stock_ledger SET reason = ''x''');
SELECT pg_temp.expect('TRUNCATE no ledger', 'WM003', 'TRUNCATE stock_ledger');
SELECT pg_temp.expect('escrita direta no saldo', 'WM004', 'UPDATE stock_balances SET quantity_base = 1');
SELECT pg_temp.expect('app sem permissão no saldo', '42501',
  'SET LOCAL ROLE wms_app; UPDATE stock_balances SET quantity_base = 1');
SELECT pg_temp.expect('validade de lote imutável', 'WM006',
  $q$UPDATE lots SET expiry_date = expiry_date + 1 WHERE lot_code = 'T-ARZ'$q$);
SELECT pg_temp.expect('transferência sem contrapartida', 'WM007',
  $q$SELECT pg_temp.mov('TRANSFERENCIA','T-ARZ','CD1-SEC-01-01-1',5); SET CONSTRAINTS ALL IMMEDIATE$q$);
\pset tuples_only off

SELECT pg_temp.mov('ARMAZENAGEM','T-ARZ','CD1-SEC-STG',-60,'00000000-0000-0000-0000-000000000001'),
       pg_temp.mov('ARMAZENAGEM','T-ARZ','CD1-SEC-01-01-1',60,'00000000-0000-0000-0000-000000000001') \g /dev/null
SET CONSTRAINTS ALL IMMEDIATE;

SELECT c.code, l.lot_code, b.quantity_base
  FROM stock_balances b JOIN lots l ON l.id = b.lot_id JOIN locations c ON c.id = b.location_id
 WHERE l.lot_code LIKE 'T-%' ORDER BY l.lot_code, c.code;

\echo ROLLBACK
ROLLBACK;