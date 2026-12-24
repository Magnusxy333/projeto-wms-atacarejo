import type pg from 'pg';
import { num } from '../stock/balances.repository.js';
import type { Plan } from './schema.js';
import { MAX_ITEMS, type Snapshot, type SnapshotData } from './snapshot.js';

export async function listWarehouses(client: pg.PoolClient) {
  const { rows } = await client.query('SELECT id, code, name FROM warehouses WHERE active ORDER BY code');
  return rows.map((r) => ({ id: num(r.id), code: r.code as string, name: r.name as string }));
}

export async function warehouseExists(client: pg.PoolClient, id: number) {
  const { rowCount } = await client.query('SELECT 1 FROM warehouses WHERE id = $1', [id]);
  return rowCount === 1;
}

/** count(*) OVER() conta antes do LIMIT, então o total omitido é exato. */
export async function snapshotData(
  client: pg.PoolClient, warehouseId: number, horizonDays: number,
): Promise<SnapshotData> {
  const now = await client.query<{ at: string }>(
    `SELECT to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI:SS"-03:00"') AS at`);

  const expiring = await client.query(
    `SELECT e.sku, e.product_name, e.lot_code, l.status, e.expiry_date::text AS expiry_date,
            e.days_to_expiry, e.quantity_base, e.base_uom, e.location_code, e.level_type,
            count(*) OVER() AS total
       FROM v_expiring_lots e JOIN lots l ON l.id = e.lot_id
      WHERE e.warehouse_id = $1 AND e.days_to_expiry <= $2
      ORDER BY e.days_to_expiry, e.lot_id, e.location_id
      LIMIT $3`, [warehouseId, horizonDays, MAX_ITEMS]);

  const ruptures = await client.query(
    `SELECT r.sku, r.product_name, v.code AS location_code, r.floor_qty_base, r.min_qty_base,
            r.aerial_qty_base, r.base_uom, r.next_expiry::text AS next_expiry, count(*) OVER() AS total
       FROM v_floor_ruptures r JOIN v_location v ON v.location_id = r.location_id
      WHERE r.warehouse_id = $1
      ORDER BY r.floor_qty_base::numeric / NULLIF(r.min_qty_base, 0), r.next_expiry, r.sku, r.location_id
      LIMIT $2`, [warehouseId, MAX_ITEMS]);

  const divergences = await client.query(
    `SELECT supplier_name, type, receipts_affected, count(*) OVER() AS total
       FROM v_supplier_divergences
      WHERE warehouse_id = $1
      ORDER BY receipts_affected DESC, supplier_name, type
      LIMIT $2`, [warehouseId, MAX_ITEMS]);

  const total = (rows: { total?: unknown }[]) => (rows[0] ? num(rows[0].total) : 0);

  return {
    generatedAt: now.rows[0]!.at,
    expiring: {
      total: total(expiring.rows),
      items: expiring.rows.map((r) => ({
        sku: r.sku, product: r.product_name, lot: r.lot_code, lot_status: r.status,
        expiry_date: r.expiry_date, days_to_expiry: num(r.days_to_expiry),
        quantity_base: num(r.quantity_base), base_uom: r.base_uom,
        location: r.location_code, level_type: r.level_type,
      })),
    },
    ruptures: {
      total: total(ruptures.rows),
      items: ruptures.rows.map((r) => ({
        sku: r.sku, product: r.product_name, location: r.location_code,
        floor_qty: num(r.floor_qty_base), min_qty: num(r.min_qty_base),
        aerial_qty: num(r.aerial_qty_base), base_uom: r.base_uom, next_expiry: r.next_expiry,
      })),
    },
    divergences: {
      total: total(divergences.rows),
      items: divergences.rows.map((r) => ({
        supplier: r.supplier_name, type: r.type,
        receipts_affected: num(r.receipts_affected), window_days: 90,
      })),
    },
  };
}

export interface NewReport {
  warehouseId: number; userId: number; horizonDays: number; provider: 'mock' | 'oci';
  modelId: string; promptVersion: string; snapshot: Snapshot; plan: Plan | null;
  error: string | null; latencyMs: number;
}

export async function insertReport(client: pg.PoolClient, r: NewReport) {
  const { rows } = await client.query(
    `INSERT INTO copilot_reports
       (warehouse_id, requested_by, horizon_days, provider, model_id, prompt_version,
        status, input_snapshot, output, error_message, latency_ms)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     RETURNING id, created_at`,
    [r.warehouseId, r.userId, r.horizonDays, r.provider, r.modelId, r.promptVersion,
      r.plan ? 'SUCESSO' : 'ERRO', JSON.stringify(r.snapshot),
      r.plan ? JSON.stringify(r.plan) : null, r.error, r.latencyMs]);
  return { id: num(rows[0].id), createdAt: rows[0].created_at as Date };
}

const COLUMNS = `id, warehouse_id, horizon_days, status, provider, model_id, latency_ms, created_at`;
const toSummary = (r: Record<string, unknown>) => ({
  id: num(r.id), warehouse_id: num(r.warehouse_id), horizon_days: num(r.horizon_days),
  status: r.status as 'SUCESSO' | 'ERRO', provider: r.provider as string,
  model_id: r.model_id as string, latency_ms: r.latency_ms as number | null,
  created_at: r.created_at as Date,
});

export async function listReports(
  client: pg.PoolClient, f: { warehouseId?: number; limit: number; offset: number },
) {
  const { rows } = await client.query(
    `SELECT ${COLUMNS} FROM copilot_reports
      WHERE ($1::bigint IS NULL OR warehouse_id = $1)
      ORDER BY created_at DESC, id DESC
      LIMIT $2 OFFSET $3`, [f.warehouseId ?? null, f.limit, f.offset]);
  return rows.map(toSummary);
}

export async function findReport(client: pg.PoolClient, id: number) {
  const { rows } = await client.query(
    `SELECT ${COLUMNS}, input_snapshot, output FROM copilot_reports WHERE id = $1`, [id]);
  const r = rows[0];
  if (!r) return null;
  // error_message fica só no banco: pode conter detalhes internos do provedor
  return { ...toSummary(r), snapshot: r.input_snapshot as Snapshot, plan: r.output as Plan | null };
}
