import type pg from 'pg';
import type { CountedLine, Divergence, ExpectedLine, ProductRule, ResolvedDivergence } from '../../domain/receiptComparison.js';

type C = pg.PoolClient;

export interface Receipt { id: number; invoice_id: number; warehouse_id: number; status: string; created_at: Date }

export async function findReceipt(c: C, id: number, lock = false): Promise<Receipt | null> {
  const { rows } = await c.query<Receipt>(
    `SELECT id::int, invoice_id::int, warehouse_id::int, status, created_at
       FROM receipts WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`, [id]);
  return rows[0] ?? null;
}

export async function insertReceipt(c: C, invoiceId: number, warehouseId: number) {
  const { rows } = await c.query(
    'INSERT INTO receipts (invoice_id, warehouse_id) VALUES ($1,$2) RETURNING id::int, status',
    [invoiceId, warehouseId]);
  return rows[0];
}

/** Consulta cega: não faz join com a NF-e. */
export async function listBlind(c: C) {
  const { rows } = await c.query(
    `SELECT id::int, warehouse_id::int, status, created_at FROM receipts
      WHERE status IN ('AGUARDANDO_CONFERENCIA','EM_CONFERENCIA') ORDER BY created_at`);
  return rows;
}

export async function listForManager(c: C) {
  const { rows } = await c.query(
    `SELECT r.id::int, r.warehouse_id::int, r.status, r.created_at, i.number AS invoice_number,
            s.name AS supplier_name
       FROM receipts r JOIN inbound_invoices i ON i.id = r.invoice_id
       JOIN suppliers s ON s.id = i.supplier_id
      ORDER BY r.created_at DESC LIMIT 100`);
  return rows;
}

export async function invoiceSummary(c: C, invoiceId: number) {
  const { rows } = await c.query(
    `SELECT i.id::int, i.number, i.series, s.name AS supplier_name
       FROM inbound_invoices i JOIN suppliers s ON s.id = i.supplier_id WHERE i.id = $1`, [invoiceId]);
  return rows[0];
}

export async function listCounts(c: C, receiptId: number) {
  const { rows } = await c.query(
    `SELECT rc.id::int, p.sku, p.name AS product_name, rc.uom, rc.quantity::float8 AS quantity,
            rc.quantity_base::float8 AS quantity_base, rc.lot_code,
            rc.expiry_date::text AS expiry_date, rc.damaged
       FROM receipt_counts rc JOIN products p ON p.id = rc.product_id
      WHERE rc.receipt_id = $1 ORDER BY rc.id`, [receiptId]);
  return rows;
}

export interface CountProduct { id: number; base_uom: string; controls_expiry: boolean; uom: string; factor: number | null }

export async function findByBarcode(c: C, barcode: string): Promise<CountProduct | null> {
  const { rows } = await c.query<CountProduct>(
    `SELECT p.id::int, p.base_uom, p.controls_expiry, u.uom, u.factor_to_base::float8 AS factor
       FROM product_uoms u JOIN products p ON p.id = u.product_id
      WHERE u.barcode = $1 AND p.active`, [barcode]);
  return rows[0] ?? null;
}

export async function findBySku(c: C, sku: string, uom: string): Promise<CountProduct | null> {
  const { rows } = await c.query<CountProduct>(
    `SELECT p.id::int, p.base_uom, p.controls_expiry, $2::text AS uom, u.factor_to_base::float8 AS factor
       FROM products p LEFT JOIN product_uoms u ON u.product_id = p.id AND u.uom::text = $2
      WHERE p.sku = $1 AND p.active`, [sku, uom]);
  return rows[0] ?? null;
}

export async function ensureBaseUom(c: C, productId: number, uom: string) {
  await c.query(
    'INSERT INTO product_uoms (product_id, uom, factor_to_base) VALUES ($1,$2,1) ON CONFLICT DO NOTHING',
    [productId, uom]);
}

/** Verifica se o mesmo lote já foi informado com outra validade. */
export async function hasExpiryConflict(c: C, receiptId: number, productId: number, lot: string, expiry: string | null) {
  const { rows } = await c.query(
    `SELECT 1 FROM lots WHERE product_id = $2 AND lot_code = $3 AND expiry_date IS DISTINCT FROM $4::date
      UNION ALL
     SELECT 1 FROM receipt_counts WHERE receipt_id = $1 AND product_id = $2 AND lot_code = $3
        AND expiry_date IS DISTINCT FROM $4::date`, [receiptId, productId, lot, expiry]);
  return rows.length > 0;
}

export async function insertCount(c: C, values: unknown[]) {
  const { rows } = await c.query(
    `INSERT INTO receipt_counts (receipt_id, product_id, uom, factor_to_base, quantity, lot_code,
       manufacture_date, expiry_date, damaged, counted_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     RETURNING id::int, uom, quantity::float8 AS quantity, quantity_base::float8 AS quantity_base`, values);
  return rows[0];
}

export async function setStarted(c: C, id: number, userId: number) {
  await c.query(`UPDATE receipts SET status = 'EM_CONFERENCIA', started_by = $2 WHERE id = $1`, [id, userId]);
}

export async function setFinished(c: C, id: number, status: string) {
  await c.query('UPDATE receipts SET status = $2, finished_at = now() WHERE id = $1', [id, status]);
}

export async function setApproved(c: C, id: number, userId: number) {
  await c.query(
    `UPDATE receipts SET status = 'APROVADO', approved_by = $2, approved_at = now() WHERE id = $1`, [id, userId]);
}

export async function setRejected(c: C, id: number) {
  await c.query(`UPDATE receipts SET status = 'REJEITADO' WHERE id = $1`, [id]);
}

export async function expectedLines(c: C, invoiceId: number): Promise<ExpectedLine[]> {
  const { rows } = await c.query<ExpectedLine>(
    `SELECT product_id::int AS "productId", lot_code AS "lotCode", expiry_date::text AS "expiryDate",
            quantity_base::float8 AS "quantityBase"
       FROM inbound_invoice_items WHERE invoice_id = $1`, [invoiceId]);
  return rows;
}

export async function countedLines(c: C, receiptId: number): Promise<CountedLine[]> {
  const { rows } = await c.query<CountedLine>(
    `SELECT product_id::int AS "productId", lot_code AS "lotCode", expiry_date::text AS "expiryDate",
            quantity_base::float8 AS "quantityBase", damaged
       FROM receipt_counts WHERE receipt_id = $1 ORDER BY id`, [receiptId]);
  return rows;
}

export async function productRules(c: C, ids: number[]): Promise<Map<number, ProductRule>> {
  const { rows } = await c.query<ProductRule & { id: number }>(
    `SELECT id::int, controls_expiry AS "controlsExpiry", min_shelf_life_days AS "minShelfLifeDays"
       FROM products WHERE id = ANY($1::bigint[])`, [ids]);
  return new Map(rows.map((r) => [r.id, r]));
}

export async function today(c: C): Promise<string> {
  const { rows } = await c.query<{ today: string }>('SELECT wms_today()::text AS today');
  return rows[0]!.today;
}

export async function insertDivergence(c: C, receiptId: number, d: Divergence) {
  await c.query(
    `INSERT INTO receipt_divergences (receipt_id, product_id, type, lot_code, expected_qty_base, counted_qty_base)
     VALUES ($1,$2,$3,$4,$5,$6)`, [receiptId, d.productId, d.type, d.lotCode, d.expected, d.counted]);
}

export async function listDivergences(c: C, receiptId: number) {
  const { rows } = await c.query(
    `SELECT d.id::int, p.sku, p.name AS product_name, d.type, d.lot_code,
            d.expected_qty_base::float8 AS expected_qty_base,
            d.counted_qty_base::float8 AS counted_qty_base, d.status, d.resolution_note
       FROM receipt_divergences d JOIN products p ON p.id = d.product_id
      WHERE d.receipt_id = $1 ORDER BY d.id`, [receiptId]);
  return rows;
}

export async function resolvedDivergences(c: C, receiptId: number) {
  const { rows } = await c.query<Omit<ResolvedDivergence, 'status'> & { status: string }>(
    `SELECT product_id::int AS "productId", type, lot_code AS "lotCode",
            expected_qty_base::float8 AS expected, status
       FROM receipt_divergences WHERE receipt_id = $1`, [receiptId]);
  return rows;
}

export async function divergenceReceiptId(c: C, id: number): Promise<number | null> {
  const { rows } = await c.query<{ receipt_id: number }>(
    'SELECT receipt_id::int FROM receipt_divergences WHERE id = $1', [id]);
  return rows[0]?.receipt_id ?? null;
}

export async function resolveDivergence(c: C, id: number, status: string, userId: number, note: string | null) {
  const { rowCount } = await c.query(
    `UPDATE receipt_divergences SET status = $2, resolved_by = $3, resolved_at = now(), resolution_note = $4
      WHERE id = $1 AND status = 'PENDENTE'`, [id, status, userId, note]);
  return rowCount === 1;
}

export async function upsertLot(
  c: C, productId: number, supplierInvoiceId: number, lot: string, expiry: string | null,
): Promise<{ id: number; matches: boolean }> {
  await c.query(
    `INSERT INTO lots (product_id, supplier_id, lot_code, expiry_date)
     SELECT $1, supplier_id, $3, $4::date FROM inbound_invoices WHERE id = $2
     ON CONFLICT (product_id, lot_code) DO NOTHING`, [productId, supplierInvoiceId, lot, expiry]);
  const { rows } = await c.query<{ id: number; matches: boolean }>(
    `SELECT id::int, expiry_date IS NOT DISTINCT FROM $3::date AS matches
       FROM lots WHERE product_id = $1 AND lot_code = $2`, [productId, lot, expiry]);
  return rows[0]!;
}

export async function findDock(c: C, warehouseId: number, productId: number, role: string): Promise<number | null> {
  const { rows } = await c.query<{ id: number }>(
    `SELECT v.location_id::int AS id FROM v_location v JOIN products p ON p.storage_zone = v.zone_type
      WHERE v.warehouse_id = $1 AND p.id = $2 AND v.role::text = $3 AND v.active
      ORDER BY v.location_id LIMIT 1`, [warehouseId, productId, role]);
  return rows[0]?.id ?? null;
}