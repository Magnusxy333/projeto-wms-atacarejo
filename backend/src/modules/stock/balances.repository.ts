import type pg from 'pg';
import type { FefoBalance } from '../../domain/fefo.js';
import type { MovementType } from './ledger.repository.js';

/** pg pode devolver BIGINT como texto; acima do inteiro seguro é erro (RN03). */
export function num(value: unknown): number {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new Error('BIGINT fora do limite seguro');
  return n;
}

export type LevelType = 'PISO_PICKING' | 'AEREO_PULMAO';
export type LocationRole = 'ARMAZENAGEM' | 'STAGING' | 'QUARENTENA';

export interface BalanceView {
  location_id: number; location_code: string; warehouse_id: number;
  level_type: LevelType; location_role: LocationRole;
  product_id: number; sku: string; product_name: string; base_uom: string; storage_zone: string;
  lot_id: number; lot_code: string; expiry_date: string | null;
  lot_status: 'LIBERADO' | 'BLOQUEADO'; quantity_base: number;
}

const VIEW = `
  SELECT b.location_id, v.code AS location_code, v.warehouse_id, b.level_type, b.location_role,
         b.product_id, p.sku, p.name AS product_name, p.base_uom, p.storage_zone,
         b.lot_id, l.lot_code, b.expiry_date::text AS expiry_date, l.status AS lot_status, b.quantity_base
    FROM stock_balances b
    JOIN lots l       ON l.id = b.lot_id
    JOIN products p   ON p.id = b.product_id
    JOIN v_location v ON v.location_id = b.location_id`;

const toView = (r: BalanceView): BalanceView => ({
  ...r, location_id: num(r.location_id), warehouse_id: num(r.warehouse_id),
  product_id: num(r.product_id), lot_id: num(r.lot_id), quantity_base: num(r.quantity_base),
});

export type ZoneType = 'SECO' | 'RESFRIADO' | 'CONGELADO' | 'HORTIFRUTI' | 'QUIMICOS';

export interface BalanceFilters {
  warehouse_id?: number; product_id?: number; sku?: string; location_code?: string;
  location_role?: LocationRole; q?: string; zone?: ZoneType; level_type?: LevelType;
  status?: 'LIBERADO' | 'BLOQUEADO'; expiring_days?: number;
  page: number; limit: number; offset?: number;
}

/** %, _ e \ digitados pelo usuário são texto, não curingas do ILIKE. */
export const containsPattern = (text: string) => `%${text.replace(/[\\%_]/g, '\\$&')}%`;

// cada subconsulta filtra uma só tabela, para poder usar o índice trigram dela
const FILTER = `
      WHERE b.quantity_base > 0
        AND ($1::bigint IS NULL OR v.warehouse_id = $1)
        AND ($2::bigint IS NULL OR b.product_id = $2)
        AND ($3::text IS NULL OR p.sku = $3)
        AND ($4::text IS NULL OR v.code = $4)
        AND ($5::location_role IS NULL OR b.location_role = $5)
        AND ($6::text IS NULL
             OR b.product_id IN (SELECT id FROM products WHERE sku ILIKE $6 OR name ILIKE $6)
             OR b.lot_id IN (SELECT id FROM lots WHERE lot_code ILIKE $6)
             OR b.location_id IN (SELECT id FROM locations WHERE code ILIKE $6))
        AND ($7::zone_type IS NULL OR v.zone_type = $7)
        AND ($8::level_type IS NULL OR b.level_type = $8)
        AND ($9::lot_status IS NULL OR l.status = $9)
        AND ($10::int IS NULL OR b.expiry_date <= wms_today() + $10::int)`;

const filterValues = (f: BalanceFilters) => [
  f.warehouse_id ?? null, f.product_id ?? null, f.sku ?? null, f.location_code ?? null,
  f.location_role ?? null, f.q ? containsPattern(f.q) : null, f.zone ?? null, f.level_type ?? null,
  f.status ?? null, f.expiring_days ?? null,
];

export async function listBalances(client: pg.PoolClient, f: BalanceFilters): Promise<BalanceView[]> {
  const { rows } = await client.query<BalanceView>(
    `${VIEW}${FILTER}
      ORDER BY b.expiry_date ASC NULLS LAST, p.sku, l.lot_code, v.code, b.lot_id, b.location_id
      LIMIT $11 OFFSET $12`,
    [...filterValues(f), f.limit, f.offset ?? (f.page - 1) * f.limit]);
  return rows.map(toView);
}

export async function countBalances(client: pg.PoolClient, f: BalanceFilters): Promise<number> {
  const { rows } = await client.query<{ total: string }>(
    `SELECT count(*) AS total
       FROM stock_balances b
       JOIN lots l       ON l.id = b.lot_id
       JOIN products p   ON p.id = b.product_id
       JOIN v_location v ON v.location_id = b.location_id${FILTER}`,
    filterValues(f));
  return num(rows[0]!.total);
}

/** Trava um saldo. FOR UPDATE OF b não trava lote, produto nem endereço. */
export async function lockBalance(client: pg.PoolClient, locationId: number, lotId: number) {
  const { rows } = await client.query<BalanceView>(
    `${VIEW} WHERE b.location_id = $1 AND b.lot_id = $2 FOR UPDATE OF b`, [locationId, lotId]);
  return rows[0] ? toView(rows[0]) : null;
}

export type LockedBalance = FefoBalance & { warehouseId: number; productId: number };

/** Trava todos os saldos do produto no nível, na ordem FEFO (RN06). O depósito é filtrado depois. */
export async function lockFefo(
  client: pg.PoolClient, productId: number, level: LevelType,
): Promise<LockedBalance[]> {
  const { rows } = await client.query(
    `SELECT b.quantity_base, b.lot_id, b.location_id, b.expiry_date::text AS expiry_date,
            l.status AS lot_status, v.warehouse_id
       FROM stock_balances b
       JOIN lots l       ON l.id = b.lot_id
       JOIN v_location v ON v.location_id = b.location_id
      WHERE b.product_id = $1 AND b.level_type = $2
        AND b.location_role = 'ARMAZENAGEM' AND b.quantity_base > 0
      ORDER BY b.expiry_date, b.lot_id, b.location_id
        FOR UPDATE OF b`,
    [productId, level]);
  return rows.map((r) => ({
    productId, lotId: num(r.lot_id), locationId: num(r.location_id), warehouseId: num(r.warehouse_id),
    quantityBase: num(r.quantity_base), expiryDate: r.expiry_date, lotStatus: r.lot_status,
  }));
}

export async function today(client: pg.PoolClient): Promise<string> {
  const { rows } = await client.query<{ today: string }>('SELECT wms_today()::text AS today');
  return rows[0]!.today;
}

export async function findLocationByCode(client: pg.PoolClient, code: string) {
  const { rows } = await client.query(
    `SELECT location_id, code, level_type, role, active, zone_type, warehouse_id
       FROM v_location WHERE code = $1`, [code]);
  const r = rows[0];
  if (!r) return null;
  return {
    id: num(r.location_id), code: r.code as string, levelType: r.level_type as LevelType,
    role: r.role as LocationRole, active: r.active as boolean, zoneType: r.zone_type as string,
    warehouseId: num(r.warehouse_id),
  };
}

export async function movementLines(client: pg.PoolClient, movementId: string) {
  const { rows } = await client.query(
    `SELECT s.id, s.movement_type, s.product_id, s.lot_id, s.location_id, s.quantity_base,
            EXISTS (SELECT 1 FROM stock_ledger r WHERE r.reversed_ledger_id = s.id) AS reversed
       FROM stock_ledger s WHERE s.movement_id = $1 ORDER BY s.id`, [movementId]);
  return rows.map((r) => ({
    id: num(r.id), movementType: r.movement_type as MovementType, productId: num(r.product_id),
    lotId: num(r.lot_id), locationId: num(r.location_id), quantityBase: num(r.quantity_base),
    reversed: r.reversed as boolean,
  }));
}

export interface LedgerFilters {
  product_id?: number; sku?: string; movement_type?: MovementType;
  from?: string; to?: string; before_id?: number; limit: number;
}

export async function listLedger(client: pg.PoolClient, f: LedgerFilters) {
  const { rows } = await client.query(
    `SELECT s.id, s.movement_id, s.movement_type, s.occurred_at, p.sku, p.name AS product_name,
            p.base_uom, l.lot_code, v.code AS location_code, s.quantity_base, s.balance_after,
            s.reason, u.name AS user_name,
            EXISTS (SELECT 1 FROM stock_ledger r WHERE r.reversed_ledger_id = s.id) AS reversed
       FROM stock_ledger s
       JOIN products p   ON p.id = s.product_id
       JOIN lots l       ON l.id = s.lot_id
       JOIN v_location v ON v.location_id = s.location_id
       JOIN users u      ON u.id = s.user_id
      WHERE ($1::bigint IS NULL OR s.product_id = $1)
        AND ($2::text IS NULL OR p.sku = $2)
        AND ($3::movement_type IS NULL OR s.movement_type = $3)
        AND ($4::date IS NULL OR (s.occurred_at AT TIME ZONE 'America/Sao_Paulo')::date >= $4)
        AND ($5::date IS NULL OR (s.occurred_at AT TIME ZONE 'America/Sao_Paulo')::date <= $5)
        AND ($6::bigint IS NULL OR s.id < $6)
      ORDER BY s.id DESC
      LIMIT $7`,
    [f.product_id ?? null, f.sku ?? null, f.movement_type ?? null, f.from ?? null, f.to ?? null,
      f.before_id ?? null, f.limit]);
  return rows.map((r) => ({
    ...r, id: num(r.id), quantity_base: num(r.quantity_base), balance_after: num(r.balance_after),
  }));
}

export async function setLotStatus(client: pg.PoolClient, id: number, status: 'LIBERADO' | 'BLOQUEADO') {
  const result = await client.query('UPDATE lots SET status = $2 WHERE id = $1', [id, status]);
  return result.rowCount === 1;
}
