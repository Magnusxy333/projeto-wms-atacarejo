import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { insertEntry } from '../src/modules/stock/ledger.repository.js';
import { setup } from './stock.fixtures.js';

let t: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { t = await setup(); });
afterAll(async () => { await t.close(); });

describe('ledger e estoque', () => {
  it('armazenagem gera duas linhas que somam zero e o estorno restaura', async () => {
    const w = await t.world();
    const lot = await w.lot('L1', 30);
    const { staging, aerialA } = w.locations;
    await w.stock(lot, staging.id, 100);

    const moved = await t.post('/stock/putaway', t.operator, {
      lot_id: lot, from_location_id: staging.id, to_location_code: aerialA.code, quantity_base: 60,
    });
    expect(moved.statusCode).toBe(201);
    const movementId: string = moved.json().movement_id;
    const { rows } = await t.pool.query(
      'SELECT count(*) AS n, sum(quantity_base) AS total FROM stock_ledger WHERE movement_id = $1',
      [movementId]);
    expect([Number(rows[0].n), Number(rows[0].total)]).toEqual([2, 0]);

    const body = { movement_id: movementId, reason: 'endereço errado' };
    expect((await t.post('/stock/reversals', t.manager, body)).statusCode).toBe(201);
    expect(await w.balance(lot, staging.id)).toBe(100);
    expect(await w.balance(lot, aerialA.id)).toBe(0);
    expect((await t.post('/stock/reversals', t.manager, body)).statusCode).toBe(409);
  });

  it('o ledger é append-only e o saldo não aceita escrita direta', async () => {
    const w = await t.world();
    const lot = await w.lot('L1', 30);
    await w.stock(lot, w.locations.aerialA.id, 10);
    // como wms_app falta privilégio (42501); como dono, o trigger barra (WMxxx)
    const denied = (code: string) => ({ code: expect.stringMatching(new RegExp(`^(42501|${code})$`)) });

    await expect(t.pool.query('UPDATE stock_ledger SET quantity_base = 1 WHERE lot_id = $1', [lot]))
      .rejects.toMatchObject(denied('WM003'));
    await expect(t.pool.query('DELETE FROM stock_ledger WHERE lot_id = $1', [lot]))
      .rejects.toMatchObject(denied('WM003'));
    await expect(t.pool.query('UPDATE stock_balances SET quantity_base = 999 WHERE lot_id = $1', [lot]))
      .rejects.toMatchObject(denied('WM004'));
    await expect(t.pool.query('UPDATE stock_balances SET updated_at = now() WHERE lot_id = $1', [lot]))
      .rejects.toMatchObject({ code: 'WM004' });
    expect(await w.balance(lot, w.locations.aerialA.id)).toBe(10);
  });

  it('movimento interno desbalanceado falha no COMMIT', async () => {
    const w = await t.world();
    const lot = await w.lot('L1', 30);
    await w.stock(lot, w.locations.aerialA.id, 10);
    const client = await t.pool.connect();
    try {
      await client.query('BEGIN');
      await insertEntry(client, {
        movementId: randomUUID(), movementType: 'TRANSFERENCIA', productId: w.productId, lotId: lot,
        locationId: w.locations.aerialA.id, quantityBase: -1, userId: t.manager.claims.userId,
      });
      await expect(client.query('COMMIT')).rejects.toMatchObject({ code: 'WM007' });
    } finally {
      client.release();
    }
  });

  it('recusa zona incompatível e não grava nada', async () => {
    const w = await t.world();
    const lot = await w.lot('L1', 30);
    await w.stock(lot, w.locations.aerialA.id, 10);
    const res = await t.post('/stock/transfers', t.operator, {
      lot_id: lot, from_location_id: w.locations.aerialA.id,
      to_location_code: w.locations.cold.code, quantity_base: 5,
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('SEGREGATION_VIOLATION');
    expect(await w.balance(lot, w.locations.aerialA.id)).toBe(10);
  });

  it('saída segue FEFO e ignora lote vencido', async () => {
    const w = await t.world();
    const expired = await w.lot('VENCIDO', -1);
    const later = await w.lot('DEPOIS', 60);
    const sooner = await w.lot('ANTES', 20);
    for (const lot of [expired, later, sooner]) await w.stock(lot, w.locations.aerialA.id, 10);

    const res = await t.post('/stock/issues', t.operator, {
      warehouse_id: w.warehouseId, product_id: w.productId, quantity_base: 15,
      level_type: 'AEREO_PULMAO',
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().allocations.map((a: { lot_id: number; quantity_base: number }) =>
      [a.lot_id, a.quantity_base])).toEqual([[sooner, 10], [later, 5]]);
    expect(await w.balance(expired, w.locations.aerialA.id)).toBe(10);
  });

  it('ressuprimento escolhe o que vence primeiro e responde 409 se o FEFO mudar', async () => {
    const w = await t.world();
    const later = await w.lot('DEPOIS', 60);
    const sooner = await w.lot('ANTES', 20);
    await w.stock(later, w.locations.aerialA.id, 100);
    await w.stock(sooner, w.locations.aerialB.id, 30);
    await w.slot(20, 50);
    const generate = () =>
      t.post('/replenishment/tasks/generate', t.manager, { warehouse_id: w.warehouseId });
    const pending = async () => (await t.pool.query(
      `SELECT id, lot_id, quantity_base FROM replenishment_tasks
        WHERE product_id = $1 AND status = 'PENDENTE'`, [w.productId])).rows[0];

    expect((await generate()).json()).toEqual({ created: 1, cancelled: 0 });
    const task = await pending();
    expect([Number(task.lot_id), Number(task.quantity_base)]).toEqual([sooner, 30]);

    const urgent = await w.lot('URGENTE', 5);
    await w.stock(urgent, w.locations.aerialA.id, 8);
    const stale = await t.post(`/replenishment/tasks/${task.id}/execute`, t.operator);
    expect(stale.statusCode).toBe(409);
    expect(stale.json().error.code).toBe('TASK_OUTDATED');

    expect((await generate()).json()).toEqual({ created: 1, cancelled: 1 });
    const renewed = await pending();
    expect(Number(renewed.lot_id)).toBe(urgent);
    expect((await t.post(`/replenishment/tasks/${renewed.id}/execute`, t.operator)).statusCode).toBe(200);
    expect(await w.balance(urgent, w.locations.floor.id)).toBe(8);
  });

  it('respeita o perfil e exige Idempotency-Key', async () => {
    expect((await t.app.inject({ url: '/api/v1/stock/ledger', headers: t.operator.headers })).statusCode)
      .toBe(403);
    const res = await t.app.inject({
      method: 'POST', url: '/api/v1/stock/issues', headers: t.operator.headers, payload: {},
    });
    expect(res.statusCode).toBe(400);
  });
});
