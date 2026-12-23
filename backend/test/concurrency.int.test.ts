import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setup } from './stock.fixtures.js';

let t: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { t = await setup(); });
afterAll(async () => { await t.close(); });

const codes = (list: { statusCode: number }[]) => list.map((r) => r.statusCode).sort();
const times = <T>(n: number, value: T) => Array.from({ length: n }, () => value);

describe('concorrência', () => {
  it('20 baixas paralelas não deixam saldo negativo', async () => {
    const w = await t.world();
    const first = await w.lot('L1', 30);
    const second = await w.lot('L2', 60);
    await w.stock(first, w.locations.floor.id, 45);
    await w.stock(second, w.locations.floor.id, 55);

    const results = await Promise.all(times(20, 0).map(() => t.post('/stock/issues', t.operator, {
      warehouse_id: w.warehouseId, product_id: w.productId, quantity_base: 10,
    })));

    expect(codes(results)).toEqual([...times(10, 201), ...times(10, 409)]);
    expect(await w.balance(first, w.locations.floor.id)).toBe(0);
    expect(await w.balance(second, w.locations.floor.id)).toBe(0);
    const { rows } = await t.pool.query(
      'SELECT sum(quantity_base) AS total FROM stock_ledger WHERE product_id = $1', [w.productId]);
    expect(Number(rows[0].total)).toBe(0);
  });

  it('a mesma Idempotency-Key em paralelo gera uma única baixa', async () => {
    const w = await t.world();
    const lot = await w.lot('L1', 30);
    await w.stock(lot, w.locations.floor.id, 100);
    const key = randomUUID();
    const body = { warehouse_id: w.warehouseId, product_id: w.productId, quantity_base: 10 };

    const results = await Promise.all(times(5, 0).map(() => t.post('/stock/issues', t.operator, body, key)));

    expect(codes(results)).toEqual(times(5, 201));
    expect(new Set(results.map((r) => r.json().movement_id)).size).toBe(1);
    expect(await w.balance(lot, w.locations.floor.id)).toBe(90);
  });

  it('transferências cruzadas conservam o total', async () => {
    const w = await t.world();
    const lot = await w.lot('L1', 30);
    const { aerialA, aerialB } = w.locations;
    await w.stock(lot, aerialA.id, 50);
    await w.stock(lot, aerialB.id, 50);

    const results = await Promise.all(times(10, 0).map((_, i) => {
      const [from, to] = i % 2 ? [aerialA, aerialB] : [aerialB, aerialA];
      return t.post('/stock/transfers', t.operator, {
        lot_id: lot, from_location_id: from.id, to_location_code: to.code, quantity_base: 5,
      });
    }));

    expect(codes(results)).toEqual(times(10, 201));
    expect(await w.balance(lot, aerialA.id) + await w.balance(lot, aerialB.id)).toBe(100);
  });

  it('a mesma tarefa executada em paralelo movimenta uma vez', async () => {
    const w = await t.world();
    const lot = await w.lot('L1', 30);
    await w.stock(lot, w.locations.aerialA.id, 100);
    await w.slot(10, 40);
    await t.post('/replenishment/tasks/generate', t.manager, { warehouse_id: w.warehouseId });
    const { rows } = await t.pool.query(
      'SELECT id FROM replenishment_tasks WHERE product_id = $1', [w.productId]);

    const results = await Promise.all(times(5, 0).map(() =>
      t.post(`/replenishment/tasks/${rows[0].id}/execute`, t.operator)));

    expect(codes(results)).toEqual([200, ...times(4, 409)]);
    expect(await w.balance(lot, w.locations.floor.id)).toBe(40);
    expect(await w.balance(lot, w.locations.aerialA.id)).toBe(60);
  });
});
