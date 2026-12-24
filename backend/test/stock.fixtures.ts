import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { buildApp } from '../src/app.js';
import type { Env } from '../src/config/env.js';
import type { Claims, Role } from '../src/http/auth.js';
import { insertEntry } from '../src/modules/stock/ledger.repository.js';

/** Cada teste cria os próprios cadastros: o ledger é imutável e não há limpeza. */
export async function setup() {
  const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL, max: 25 });
  const app = await buildApp({ env: { JWT_SECRET: 'segredo-de-teste', LOG_LEVEL: 'silent' } as Env, pool });
  await app.ready();

  const insertId = async (sql: string, values: unknown[]) =>
    Number((await pool.query(`${sql} RETURNING id`, values)).rows[0].id);

  async function user(role: Role) {
    const userId = await insertId(
      'INSERT INTO users (name, email, password_hash, role) VALUES ($1,$2,$3,$4)',
      ['Teste', `${randomUUID()}@teste.local`, 'x', role]);
    const claims: Claims = { userId, role };
    return { claims, headers: { authorization: `Bearer ${app.jwt.sign(claims)}` } };
  }
  const manager = await user('GERENTE');
  const operator = await user('OPERADOR');

  async function world() {
    const tag = randomBytes(5).toString('hex').toUpperCase();
    const warehouseId = await insertId('INSERT INTO warehouses (code, name) VALUES ($1,$1)', [`T-${tag}`]);
    const building = async (type: 'SECO' | 'RESFRIADO') => {
      const zone = await insertId('INSERT INTO zones (warehouse_id, code, type) VALUES ($1,$2,$3)',
        [warehouseId, type, type]);
      const aisle = await insertId(`INSERT INTO aisles (zone_id, code) VALUES ($1,'01')`, [zone]);
      return insertId(`INSERT INTO buildings (aisle_id, code) VALUES ($1,'01')`, [aisle]);
    };
    const dry = await building('SECO');
    const cold = await building('RESFRIADO');
    const location = async (buildingId: number, name: string, level: number,
      levelType: 'PISO_PICKING' | 'AEREO_PULMAO', role = 'ARMAZENAGEM') => {
      const code = `${tag}-${name}`;
      const id = await insertId(
        'INSERT INTO locations (building_id, level_number, level_type, role, code) VALUES ($1,$2,$3,$4,$5)',
        [buildingId, level, levelType, role, code]);
      return { id, code };
    };
    const locations = {
      staging: await location(dry, 'STG', 0, 'PISO_PICKING', 'STAGING'),
      floor: await location(dry, 'PISO', 0, 'PISO_PICKING'),
      aerialA: await location(dry, 'AER-A', 1, 'AEREO_PULMAO'),
      aerialB: await location(dry, 'AER-B', 2, 'AEREO_PULMAO'),
      cold: await location(cold, 'FRIO', 1, 'AEREO_PULMAO'),
    };
    const productId = await insertId(
      `INSERT INTO products (sku, name, category, base_uom, storage_zone) VALUES ($1,$1,'TESTE','UN','SECO')`,
      [`SKU-${tag}`]);

    const lot = (name: string, daysFromToday: number) => insertId(
      'INSERT INTO lots (product_id, lot_code, expiry_date) VALUES ($1,$2, wms_today() + $3::int)',
      [productId, name, daysFromToday]);

    async function stock(lotId: number, locationId: number, quantityBase: number) {
      const client = await pool.connect();
      try {
        await insertEntry(client, {
          movementId: randomUUID(), movementType: 'RECEBIMENTO', productId, lotId, locationId,
          quantityBase, userId: manager.claims.userId,
        });
      } finally {
        client.release();
      }
    }

    const slot = (min: number, max: number) => pool.query(
      `INSERT INTO product_picking_slots (product_id, location_id, min_qty_base, max_qty_base)
       VALUES ($1,$2,$3,$4)`, [productId, locations.floor.id, min, max]);

    const balance = async (lotId: number, locationId: number) => Number((await pool.query(
      'SELECT quantity_base FROM stock_balances WHERE lot_id = $1 AND location_id = $2',
      [lotId, locationId])).rows[0]?.quantity_base ?? 0);

    return { warehouseId, productId, locations, lot, stock, slot, balance };
  }

  const post = (url: string, who: typeof manager, payload?: object, key: string = randomUUID()) =>
    app.inject({
      method: 'POST', url: `/api/v1${url}`, payload,
      headers: { ...who.headers, 'idempotency-key': key },
    });

  const close = async () => { await app.close(); await pool.end(); };
  return { app, pool, manager, operator, world, post, close };
}
