import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AiCopilotProvider } from '../src/ai/AiProvider.js';
import { MockAiProvider } from '../src/ai/MockAiProvider.js';
import { buildApp } from '../src/app.js';
import { loadEnv } from '../src/config/env.js';

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
const env = loadEnv({ ...process.env, DATABASE_URL: databaseUrl, AI_PROVIDER: 'mock', LOG_LEVEL: 'silent' });
const pool = new pg.Pool({ connectionString: env.DATABASE_URL });
const tag = randomUUID().slice(0, 8).toUpperCase();

const invalid: AiCopilotProvider = {
  name: 'mock', modelId: 'mock-invalido',
  generatePlan: async () => ({
    schema_version: '1.0', resumo: 'x', alertas_dados: [],
    acoes: [{ id: 'A1', prioridade: 'ALTA', tipo: 'DESCARTE', titulo: 't', justificativa: 'j',
      evidencias: ['EXP-999'], passos: ['p'], responsavel: 'GERENTE', prazo_horas: 1 }],
  }),
};

let app: Awaited<ReturnType<typeof buildApp>>;
let badApp: Awaited<ReturnType<typeof buildApp>>;
let warehouseId: number;
let userId: number;

const insert = async (sql: string, params: unknown[]) =>
  Number((await pool.query(`${sql} RETURNING id`, params)).rows[0].id);

const auth = (role: 'GERENTE' | 'OPERADOR') =>
  ({ authorization: `Bearer ${app.jwt.sign({ userId, role })}` });

beforeAll(async () => {
  app = await buildApp({ env, pool, aiProvider: new MockAiProvider() });
  badApp = await buildApp({ env, pool, aiProvider: invalid });
  await app.ready();
  await badApp.ready();

  userId = await insert(
    `INSERT INTO users (name, email, password_hash, role) VALUES ('Teste', $1, 'x', 'GERENTE')`,
    [`copiloto-${tag}@teste.local`]);
  warehouseId = await insert('INSERT INTO warehouses (code, name) VALUES ($1, $1)', [`COP-${tag}`]);
  const zone = await insert(
    `INSERT INTO zones (warehouse_id, code, type) VALUES ($1, 'SEC', 'SECO')`, [warehouseId]);
  const aisle = await insert(`INSERT INTO aisles (zone_id, code) VALUES ($1, '01')`, [zone]);
  const building = await insert(`INSERT INTO buildings (aisle_id, code) VALUES ($1, '01')`, [aisle]);
  const location = (n: number, level: string) => insert(
    'INSERT INTO locations (building_id, level_number, level_type, code) VALUES ($1,$2,$3,$4)',
    [building, n, level, `COP-${tag}-SEC-01-${n}`]);
  const floor = await location(0, 'PISO_PICKING');
  const aerial = await location(1, 'AEREO_PULMAO');
  const product = await insert(
    `INSERT INTO products (sku, name, category, base_uom, storage_zone)
     VALUES ($1, 'Biscoito teste', 'Mercearia', 'UN', 'SECO')`, [`BIS-${tag}`]);
  const lot = await insert(
    'INSERT INTO lots (product_id, lot_code, expiry_date) VALUES ($1, $2, wms_today() + 5)',
    [product, `LT-${tag}`]);
  await pool.query(
    `INSERT INTO product_picking_slots (product_id, location_id, min_qty_base, max_qty_base)
     VALUES ($1, $2, 10, 100)`, [product, floor]);
  await pool.query(
    `INSERT INTO stock_ledger (movement_id, movement_type, product_id, lot_id, location_id,
                               quantity_base, balance_after, user_id)
     VALUES ($1, 'RECEBIMENTO', $2, $3, $4, 50, 0, $5)`,
    [randomUUID(), product, lot, aerial, userId]);
});

afterAll(async () => {
  await app?.close();
  await badApp?.close();
  await pool.end();
});

const post = (target: typeof app, role: 'GERENTE' | 'OPERADOR', horizon = 7) => target.inject({
  method: 'POST', url: '/api/v1/copilot/reports', headers: auth(role),
  payload: { warehouse_id: warehouseId, horizon_days: horizon },
});

describe('copiloto', () => {
  it('gera o plano a partir do banco e grava o histórico', async () => {
    const response = await post(app, 'GERENTE');
    expect(response.statusCode).toBe(201);
    const report = response.json();
    expect(report).toMatchObject({ status: 'SUCESSO', provider: 'mock', model_id: 'mock-v1' });
    expect(report.plan.acoes.map((a: { tipo: string }) => a.tipo).sort())
      .toEqual(['REBAIXA_PRECO', 'RESSUPRIMENTO']);

    const saved = (await app.inject({
      url: `/api/v1/copilot/reports/${report.id}`, headers: auth('GERENTE'),
    })).json();
    expect(saved.snapshot.expiring_lots[0]).toMatchObject({ lot: `LT-${tag}`, days_to_expiry: 5 });
    expect(saved.snapshot.floor_ruptures[0]).toMatchObject({ floor_qty: 0, aerial_qty: 50 });

    const history = (await app.inject({
      url: `/api/v1/copilot/reports?warehouse_id=${warehouseId}`, headers: auth('GERENTE'),
    })).json();
    expect(history.map((h: { id: number }) => h.id)).toContain(report.id);
  });

  it('rejeita referência inexistente com 502 e grava ERRO', async () => {
    const response = await post(badApp, 'GERENTE');
    expect(response.statusCode).toBe(502);
    const id = response.json().error.details.report_id;
    const { rows } = await pool.query(
      'SELECT status, output, error_message FROM copilot_reports WHERE id = $1', [id]);
    expect(rows[0]).toMatchObject({ status: 'ERRO', output: null });
    expect(rows[0].error_message).toContain('EXP-999');
  });

  it('valida perfil, horizonte e depósito', async () => {
    expect((await post(app, 'OPERADOR')).statusCode).toBe(403);
    expect((await post(app, 'GERENTE', 10)).statusCode).toBe(400);
    const missing = await app.inject({
      url: '/api/v1/copilot/snapshot?warehouse_id=999999999&horizon_days=7', headers: auth('GERENTE'),
    });
    expect(missing.statusCode).toBe(422);
  });
});
