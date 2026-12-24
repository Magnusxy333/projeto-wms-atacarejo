import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';
import { createPool } from '../src/db/pool.js';
import { hashPassword } from '../src/modules/auth/service.js';

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const env = loadEnv({ ...process.env, DATABASE_URL: databaseUrl, LOG_LEVEL: 'silent' });
const pool = createPool(env.DATABASE_URL);
const run = randomUUID().slice(0, 8);

let app: Awaited<ReturnType<typeof buildApp>>;
let admin: string;
let checker: string;
let adminId: number;
const location = { SECO: 0, QUIMICOS: 0 };
const product = { food: 0, chemical: 0 };

async function call(method: 'POST' | 'PUT', url: string, payload: object, token?: string) {
  const response = await app.inject({
    method, url: `/api/v1${url}`, payload,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  return { status: response.statusCode, body: response.json() };
}

async function createUser(role: string) {
  const email = `${role}-${run}@test.local`.toLowerCase();
  const password = randomUUID();
  const { rows } = await pool.query(
    'INSERT INTO users (name, email, password_hash, role) VALUES ($1,$2,$3,$4) RETURNING id',
    [role, email, await hashPassword(password), role],
  );
  const { body } = await call('POST', '/auth/login', { email, password });
  return { id: rows[0].id as number, token: body.token as string };
}

const create = async (url: string, payload: object) => {
  const { status, body } = await call('POST', url, payload, admin);
  expect(status).toBe(201);
  return body.id as number;
};

beforeAll(async () => {
  app = await buildApp({ env, pool });
  ({ id: adminId, token: admin } = await createUser('ADMIN'));
  ({ token: checker } = await createUser('CONFERENTE'));

  const warehouse_id = await create('/warehouses', { code: `T-${run}`, name: 'Teste' });
  for (const type of ['SECO', 'QUIMICOS'] as const) {
    const zone_id = await create('/zones', { warehouse_id, code: type, type });
    const aisle_id = await create('/aisles', { zone_id, code: '01' });
    const building_id = await create('/buildings', { aisle_id, code: '01' });
    location[type] = await create('/locations', {
      building_id, code: `T-${run}-${type}`, level_number: 0, level_type: 'PISO_PICKING',
    });
  }
  const base = { category: 'Teste', base_uom: 'UN', controls_expiry: false };
  product.food = await create('/products', { ...base, sku: `F-${run}`, name: 'Alimento', storage_zone: 'SECO' });
  product.chemical = await create('/products', {
    ...base, sku: `Q-${run}`, name: 'Químico', storage_zone: 'QUIMICOS', is_chemical: true,
  });
});

afterAll(async () => {
  await app.close();
  await pool.end();
});

const slot = (productId: number, locationId: number) =>
  call('PUT', `/products/${productId}/picking-slots/${locationId}`, { min_qty_base: 1, max_qty_base: 10 }, admin);

describe('segregação na API', () => {
  it.each([['chemical', 'SECO'], ['food', 'QUIMICOS']] as const)('recusa %s na zona %s', async (p, zone) => {
    const { status, body } = await slot(product[p], location[zone]);
    expect(status).toBe(422);
    expect(body.error.code).toBe('SEGREGATION_VIOLATION');
  });

  it('aceita a zona correta', async () => {
    expect((await slot(product.chemical, location.QUIMICOS)).status).toBe(200);
  });

  it('recusa alimento cadastrado na zona química', async () => {
    const { status, body } = await call('POST', '/products', {
      sku: `X-${run}`, name: 'Inválido', category: 'Teste', base_uom: 'UN', storage_zone: 'QUIMICOS',
    }, admin);
    expect(status).toBe(422);
    expect(body.error.code).toBe('SEGREGATION_VIOLATION');
  });
});

describe('segregação no banco, com o login da aplicação', () => {
  it('o ledger recusa químico em zona de alimento', async () => {
    const lot = await pool.query(
      'INSERT INTO lots (product_id, lot_code) VALUES ($1, $2) RETURNING id', [product.chemical, run]);
    const insert = pool.query(
      `INSERT INTO stock_ledger (movement_id, movement_type, product_id, lot_id, location_id, quantity_base, user_id)
       VALUES (gen_random_uuid(), 'RECEBIMENTO', $1, $2, $3, 1, $4)`,
      [product.chemical, lot.rows[0].id, location.SECO, adminId],
    );
    await expect(insert).rejects.toMatchObject({ code: 'WM001' });
  });

  it('o trigger de slot recusa escrita direta', async () => {
    const insert = pool.query('INSERT INTO product_picking_slots VALUES ($1, $2, 1, 2)',
      [product.food, location.QUIMICOS]);
    await expect(insert).rejects.toMatchObject({ code: 'WM001' });
  });
});

describe('autorização', () => {
  it('responde 401 sem token e 403 sem o perfil', async () => {
    expect((await call('POST', '/products', {})).status).toBe(401);
    expect((await call('POST', '/products', {}, checker)).status).toBe(403);
  });
});