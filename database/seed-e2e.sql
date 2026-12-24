-- Massa exclusiva do E2E. Roda depois de schema.sql e seed.sql, só em banco vazio.
BEGIN;

-- Recebimento cego: NF com 10 caixas (60 UN) de arroz
INSERT INTO suppliers (cnpj, name) VALUES ('12345678000195', 'Fornecedor E2E');

INSERT INTO inbound_invoices (supplier_id, access_key, number, series, issued_at)
SELECT id, repeat('9', 44), 'E2E-1001', '1', now() FROM suppliers WHERE cnpj = '12345678000195';

INSERT INTO inbound_invoice_items
  (invoice_id, line_number, product_id, original_uom, original_qty, factor_to_base,
   quantity_base, lot_code, expiry_date)
SELECT i.id, 1, p.id, 'CX', 10, 6, 60, 'E2E-ARZ-R', DATE '2030-06-30'
  FROM inbound_invoices i CROSS JOIN products p
 WHERE i.number = 'E2E-1001' AND p.sku = 'ARZ-5KG';

INSERT INTO receipts (invoice_id, warehouse_id)
SELECT i.id, w.id FROM inbound_invoices i CROSS JOIN warehouses w
 WHERE i.number = 'E2E-1001' AND w.code = 'CD1';

-- Lotes e saldos. O saldo entra pelo ledger, nunca direto em stock_balances.
INSERT INTO lots (product_id, lot_code, expiry_date)
SELECT p.id, v.lot_code, v.expiry_date
  FROM (VALUES ('IOG-170', 'E2E-IOG-A', wms_today() + 5),
               ('IOG-170', 'E2E-IOG-B', wms_today() + 40),
               ('FRG-1KG', 'E2E-FRG-A', wms_today() + 60),
               ('DET-500', 'E2E-DET-STG', NULL::date)) v(sku, lot_code, expiry_date)
  JOIN products p ON p.sku = v.sku;

INSERT INTO stock_ledger
  (movement_id, movement_type, product_id, lot_id, location_id, quantity_base, user_id)
SELECT gen_random_uuid(), 'RECEBIMENTO'::movement_type, l.product_id, l.id, loc.id, v.qty, u.id
  FROM (VALUES ('E2E-IOG-A', 'CD1-RES-01-01-1', 48),
               ('E2E-IOG-B', 'CD1-RES-01-01-1', 240),
               ('E2E-FRG-A', 'CD1-CON-01-01-1', 24),
               ('E2E-DET-STG', 'CD1-QUI-STG', 48)) v(lot_code, location_code, qty)
  JOIN lots l        ON l.lot_code = v.lot_code
  JOIN locations loc ON loc.code = v.location_code
 CROSS JOIN (SELECT id FROM users WHERE email = 'gerente@wms.local') u;

COMMIT;
