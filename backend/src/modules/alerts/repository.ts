import type pg from 'pg';
import { num } from '../stock/balances.repository.js';

export async function expiring(client: pg.PoolClient, days: number, warehouseId?: number) {
  const { rows } = await client.query(
    `SELECT warehouse_id, product_id, sku, product_name, base_uom, lot_id, lot_code,
            expiry_date::text AS expiry_date, days_to_expiry, quantity_base,
            location_id, location_code, level_type
       FROM v_expiring_lots
      WHERE days_to_expiry <= $1 AND ($2::bigint IS NULL OR warehouse_id = $2)
      ORDER BY days_to_expiry, lot_id, location_id
      LIMIT 500`, [days, warehouseId ?? null]);
  return rows.map((r) => ({
    ...r, warehouse_id: num(r.warehouse_id), product_id: num(r.product_id), lot_id: num(r.lot_id),
    location_id: num(r.location_id), quantity_base: num(r.quantity_base),
  }));
}

export async function ruptures(client: pg.PoolClient, warehouseId?: number) {
  const { rows } = await client.query(
    `SELECT r.warehouse_id, r.product_id, r.sku, r.product_name, r.base_uom, r.location_id,
            v.code AS location_code, r.min_qty_base, r.max_qty_base, r.floor_qty_base,
            r.aerial_qty_base, r.next_expiry::text AS next_expiry
       FROM v_floor_ruptures r JOIN v_location v ON v.location_id = r.location_id
      WHERE ($1::bigint IS NULL OR r.warehouse_id = $1)
      ORDER BY r.next_expiry, r.sku
      LIMIT 500`, [warehouseId ?? null]);
  return rows.map((r) => ({
    ...r, warehouse_id: num(r.warehouse_id), product_id: num(r.product_id),
    location_id: num(r.location_id), min_qty_base: num(r.min_qty_base),
    max_qty_base: num(r.max_qty_base), floor_qty_base: num(r.floor_qty_base),
    aerial_qty_base: num(r.aerial_qty_base),
  }));
}

export async function supplierDivergences(client: pg.PoolClient, warehouseId?: number) {
  const { rows } = await client.query(
    `SELECT warehouse_id, supplier_id, supplier_name, type, receipts_affected
       FROM v_supplier_divergences
      WHERE ($1::bigint IS NULL OR warehouse_id = $1)
      ORDER BY receipts_affected DESC, supplier_name
      LIMIT 500`, [warehouseId ?? null]);
  return rows.map((r) => ({
    ...r, warehouse_id: num(r.warehouse_id), supplier_id: num(r.supplier_id),
    receipts_affected: num(r.receipts_affected),
  }));
}
