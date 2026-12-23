import { randomInt, randomUUID } from 'node:crypto';
import type { Role } from '../src/http/auth.js';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import type { Env } from '../src/config/env.js';

const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL });
const tag = randomUUID().slice(0, 8).toUpperCase();
const digits = (n: number) => Array.from({ length: n }, () => randomInt(10)).join('');
let app: Awaited<ReturnType<typeof buildApp>>;
let manager: string;
let checker: string;
let warehouseId: number;
let productId: number;

async function insert(sql: string, values: unknown[]): Promise<number> {
  const { rows } = await pool.query<{ id: string }>(`${sql} RETURNING id`, values);
  return Number(rows[0]!.id);
}

async function user(role: Role) {
  const id = await insert(
    'INSERT INTO users (name, email, password_hash, role) VALUES ($1,$2,$3,$4)',
    [role, `${role}-${tag}@test.local`, 'x', role],
  );
  return app.jwt.sign({ userId: id, role });
}


const call = (token: string, method: 'GET' | 'POST', url: string, payload?: object, key?: string) =>
  app.inject({
    method, url: `/api/v1${url}`, payload,
    headers: { authorization: `Bearer ${token}`, ...(key ? { 'idempotency-key': key } : {}) },
  });

beforeAll(async () => {
  app = await buildApp({ env: { JWT_SECRET: 'test-secret-only-for-vitest-0123456789', LOG_LEVEL: 'silent' } as unknown as Env, pool });
  manager = await user('GERENTE');
  checker = await user('CONFERENTE');
  warehouseId = await insert('INSERT INTO warehouses (code, name) VALUES ($1,$1)', [`R${tag}`]);
  const zone = await insert(`INSERT INTO zones (warehouse_id, code, type) VALUES ($1,'SEC','SECO')`, [warehouseId]);
  const aisle = await insert(`INSERT INTO aisles (zone_id, code) VALUES ($1,'01')`, [zone]);
  const building = await insert(`INSERT INTO buildings (aisle_id, code) VALUES ($1,'01')`, [aisle]);
  for (const role of ['STAGING', 'QUARENTENA']) {
    await insert(`INSERT INTO locations (building_id, level_number, level_type, role, code)
      VALUES ($1,0,'PISO_PICKING',$2,$3)`, [building, role, `${role}-${tag}`]);
  }
  productId = await insert(`INSERT INTO products (sku, name, category, base_uom, storage_zone, min_shelf_life_days)
    VALUES ($1,'Arroz teste','Mercearia','UN','SECO',30)`, [`SKU-${tag}`]);
  await pool.query(`INSERT INTO product_uoms (product_id, uom, factor_to_base, barcode)
    VALUES ($1,'CAIXA_MASTER',12,$2)`, [productId, `BAR-${tag}`]);
});

afterAll(async () => {
  await app.close();
  await pool.end();
});

describe('recebimento cego', () => {
  it('confere sem expor a NF-e e lança no ledger após a aprovação', async () => {
    const cnpj = digits(14);
    const accessKey = digits(44);
    expect((await call(manager, 'POST', '/suppliers', { cnpj, name: `Fornecedor ${tag}` })).statusCode).toBe(201);
    const invoice = await call(manager, 'POST', '/inbound-invoices', {
      supplier_cnpj: cnpj, access_key: accessKey, number: '1', series: '1', issued_at: '2026-12-01T10:00:00Z',
      items: [{ line_number: 1, sku: `SKU-${tag}`, uom: 'CAIXA_MASTER', quantity: 10, lot_code: 'L1', expiry_date: '2099-01-01' }],
    });
    expect(invoice.statusCode).toBe(201);
    const opened = await call(manager, 'POST', '/receipts', { invoice_id: invoice.json().id, warehouse_id: warehouseId });
    const url = `/receipts/${opened.json().id}`;

    const seen = [await call(checker, 'GET', '/receipts'), await call(checker, 'GET', url)];
    const good = { code: `BAR-${tag}`, quantity: 9, lot_code: 'L1', expiry_date: '2099-01-01' };
    const bad = { code: `SKU-${tag}`, uom: 'UN', quantity: 12, lot_code: 'L1', expiry_date: '2099-01-01', damaged: true };
    const key = randomUUID();
    const first = await call(checker, 'POST', `${url}/counts`, good, key);
    const replay = await call(checker, 'POST', `${url}/counts`, good, key);
    expect(first.statusCode).toBe(201);
    expect(replay.json().id).toBe(first.json().id);
    seen.push(first, replay, await call(checker, 'POST', `${url}/counts`, bad, randomUUID()));
    seen.push(await call(checker, 'POST', `${url}/finish`), await call(checker, 'GET', url));

    for (const response of seen) {
      expect(response.statusCode).toBeLessThan(300);
      expect(response.body).not.toMatch(/invoice|supplier|expected|access_key|divergen/i);
      expect(response.body).not.toContain(accessKey);
    }
    expect(seen.at(-1)!.json().status).toBe('FINALIZADO');
    expect(seen.at(-1)!.json().counts).toHaveLength(2);
    expect((await call(checker, 'GET', `${url}/divergences`)).statusCode).toBe(403);
    expect((await call(checker, 'POST', '/inbound-invoices', {})).statusCode).toBe(403);

    expect((await call(manager, 'POST', `${url}/approve`, {}, randomUUID())).statusCode).toBe(409);
    const divergences = (await call(manager, 'GET', `${url}/divergences`)).json() as { id: number; type: string }[];
    expect(divergences.map((d) => d.type)).toEqual(['AVARIA']);
    await call(manager, 'POST', `/divergences/${divergences[0]!.id}/resolve`, { status: 'ACEITA' });

    const approveKey = randomUUID();
    const approved = await call(manager, 'POST', `${url}/approve`, {}, approveKey);
    expect(approved.statusCode).toBe(200);
    const again = await call(manager, 'POST', `${url}/approve`, {}, approveKey);
    expect(again.json().movement_id).toBe(approved.json().movement_id);

    const { rows } = await pool.query(
      `SELECT location_role AS role, quantity_base::int AS qty FROM stock_balances
        WHERE product_id = $1 ORDER BY location_role::text`, [productId]);
    expect(rows).toEqual([{ role: 'QUARENTENA', qty: 12 }, { role: 'STAGING', qty: 108 }]);
  });
});