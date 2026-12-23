import type pg from 'pg';
import { num } from '../stock/balances.repository.js';

export interface Task {
  id: number; product_id: number; lot_id: number; from_location_id: number; to_location_id: number;
  quantity_base: number; status: 'PENDENTE' | 'EM_EXECUCAO' | 'CONCLUIDA' | 'CANCELADA';
}

const toTask = (r: Task): Task => ({
  ...r, id: num(r.id), product_id: num(r.product_id), lot_id: num(r.lot_id),
  from_location_id: num(r.from_location_id), to_location_id: num(r.to_location_id),
  quantity_base: num(r.quantity_base),
});

export async function ruptures(client: pg.PoolClient, warehouseId: number) {
  const { rows } = await client.query(
    `SELECT product_id, location_id, floor_qty_base, max_qty_base
       FROM v_floor_ruptures WHERE warehouse_id = $1 ORDER BY product_id, location_id`, [warehouseId]);
  return rows.map((r) => ({
    productId: num(r.product_id), locationId: num(r.location_id),
    floorQty: num(r.floor_qty_base), maxQty: num(r.max_qty_base),
  }));
}

export async function openTask(client: pg.PoolClient, productId: number, toLocationId: number) {
  const { rows } = await client.query<Task>(
    `SELECT * FROM replenishment_tasks
      WHERE product_id = $1 AND to_location_id = $2 AND status IN ('PENDENTE','EM_EXECUCAO')
        FOR UPDATE`, [productId, toLocationId]);
  return rows[0] ? toTask(rows[0]) : null;
}

export async function findTask(client: pg.PoolClient, id: number) {
  const { rows } = await client.query<Task>(
    'SELECT * FROM replenishment_tasks WHERE id = $1 FOR UPDATE', [id]);
  return rows[0] ? toTask(rows[0]) : null;
}

export async function insertTask(
  client: pg.PoolClient, t: Omit<Task, 'id' | 'status'>, userId: number,
): Promise<boolean> {
  const result = await client.query(
    `INSERT INTO replenishment_tasks
       (product_id, lot_id, from_location_id, to_location_id, quantity_base, created_by)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (product_id, to_location_id) WHERE status IN ('PENDENTE','EM_EXECUCAO') DO NOTHING`,
    [t.product_id, t.lot_id, t.from_location_id, t.to_location_id, t.quantity_base, userId]);
  return result.rowCount === 1;
}

export async function slotMax(client: pg.PoolClient, productId: number, locationId: number) {
  const { rows } = await client.query(
    'SELECT max_qty_base FROM product_picking_slots WHERE product_id = $1 AND location_id = $2',
    [productId, locationId]);
  return rows[0] ? num(rows[0].max_qty_base) : null;
}

export async function cancelTask(client: pg.PoolClient, id: number) {
  await client.query(`UPDATE replenishment_tasks SET status = 'CANCELADA' WHERE id = $1`, [id]);
}

export async function completeTask(client: pg.PoolClient, id: number, movementId: string, userId: number) {
  await client.query(
    `UPDATE replenishment_tasks SET status = 'CONCLUIDA', movement_id = $2, executed_by = $3,
            executed_at = now() WHERE id = $1`, [id, movementId, userId]);
}

export async function listTasks(client: pg.PoolClient, status: Task['status'], warehouseId?: number) {
  const { rows } = await client.query(
    `SELECT t.*, p.sku, p.name AS product_name, p.base_uom, l.lot_code,
            l.expiry_date::text AS expiry_date, f.code AS from_code, d.code AS to_code, d.warehouse_id
       FROM replenishment_tasks t
       JOIN products p   ON p.id = t.product_id
       JOIN lots l       ON l.id = t.lot_id
       JOIN v_location f ON f.location_id = t.from_location_id
       JOIN v_location d ON d.location_id = t.to_location_id
      WHERE t.status = $1 AND ($2::bigint IS NULL OR d.warehouse_id = $2)
      ORDER BY l.expiry_date, t.created_at, t.id
      LIMIT 200`, [status, warehouseId ?? null]);
  return rows.map((r) => ({ ...r, ...toTask(r), warehouse_id: num(r.warehouse_id) }));
}
