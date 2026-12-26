import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { insertEntry } from '../src/modules/stock/ledger.repository.js';
import { setup } from './stock.fixtures.js';

let t: Awaited<ReturnType<typeof setup>>;
beforeAll(async () => { t = await setup(); });
afterAll(async () => { await t.close(); });

type World = Awaited<ReturnType<typeof t.world>>;
interface Item { sku: string; lot_code: string; location_code: string; expiry_date: string | null }
interface Page { items: Item[]; total: number; page: number; limit: number; total_pages: number }

const get = (params: Record<string, string | number>) => t.app.inject({
  url: `/api/v1/stock/balances?${new URLSearchParams(
    Object.entries(params).map(([k, v]) => [k, String(v)]))}`,
  headers: t.operator.headers,
});

/** Sempre restringe ao depósito do teste: o banco acumula dados de outras execuções. */
async function search(w: World, params: Record<string, string | number> = {}) {
  const res = await get({ warehouse_id: w.warehouseId, ...params });
  expect(res.statusCode).toBe(200);
  return res.json() as Page;
}
const lots = (page: Page) => page.items.map((i) => i.lot_code).sort();

async function stocked(names: [string, number][]) {
  const w = await t.world();
  const ids: number[] = [];
  for (const [name, days] of names) {
    const id = await w.lot(name, days);
    await w.stock(id, w.locations.aerialA.id, 10);
    ids.push(id);
  }
  return { w, ids };
}

/** Segundo produto, para ter outra zona ou um saldo sem validade. */
async function otherProduct(w: World, zone: 'SECO' | 'RESFRIADO', locationId: number, days: number | null) {
  const tag = randomUUID().slice(0, 8).toUpperCase();
  const product = await t.pool.query(
    `INSERT INTO products (sku, name, category, base_uom, storage_zone, controls_expiry)
     VALUES ($1,$1,'TESTE','UN',$2,$3) RETURNING id`, [`OUT-${tag}`, zone, days !== null]);
  const productId = Number(product.rows[0].id);
  const lot = await t.pool.query(
    'INSERT INTO lots (product_id, lot_code, expiry_date) VALUES ($1,$2, wms_today() + $3::int) RETURNING id',
    [productId, `LOTE-${tag}`, days]);
  const client = await t.pool.connect();
  try {
    await insertEntry(client, {
      movementId: randomUUID(), movementType: 'RECEBIMENTO', productId, lotId: Number(lot.rows[0].id),
      locationId, quantityBase: 5, userId: t.manager.claims.userId,
    });
  } finally {
    client.release();
  }
  return `LOTE-${tag}`;
}

describe('consulta de saldos', () => {
  it('busca parcial por nome, SKU, lote e endereço, sem diferenciar maiúsculas', async () => {
    const { w } = await stocked([['ALFA-1', 30]]);
    const beta = await w.lot('BETA-2', 30);
    await w.stock(beta, w.locations.aerialB.id, 10);
    const marker = randomUUID().slice(0, 8);
    await t.pool.query('UPDATE products SET name = $2 WHERE id = $1', [w.productId, `Arroz ${marker} tipo 1`]);
    const { sku } = (await search(w)).items[0]!;

    expect((await search(w, { q: marker.toUpperCase() })).total).toBe(2);
    expect((await search(w, { q: sku.slice(2).toLowerCase() })).total).toBe(2);
    expect(lots(await search(w, { q: 'beta' }))).toEqual(['BETA-2']);
    expect(lots(await search(w, { q: w.locations.aerialB.code.slice(3) }))).toEqual(['BETA-2']);
    expect((await search(w, { q: '  beta  ' })).total).toBe(1);
    expect((await search(w, { q: '   ' })).total).toBe(2);
    expect((await search(w, { q: 'inexistente' })).total).toBe(0);
  });

  it('trata %, _ e \\ como texto', async () => {
    const { w } = await stocked([['A%B', 30], ['AXB', 30], ['C_D', 30], ['CXD', 30], ['E\\F', 30]]);
    for (const [q, expected] of [['%', 'A%B'], ['A%B', 'A%B'], ['_', 'C_D'], ['C_D', 'C_D'], ['\\', 'E\\F']]) {
      expect(lots(await search(w, { q: q! }))).toEqual([expected]);
    }
  });

  it('combina zona, nível, status do lote e vencimento', async () => {
    const { w, ids } = await stocked([['VENCIDO', -1], ['CINCO', 5], ['QUARENTA', 40]]);
    await t.pool.query(`UPDATE lots SET status = 'BLOQUEADO' WHERE id = $1`, [ids[1]]);
    const cold = await otherProduct(w, 'RESFRIADO', w.locations.cold.id, 5);

    expect(lots(await search(w, { zone: 'RESFRIADO' }))).toEqual([cold]);
    expect((await search(w, { zone: 'SECO' })).total).toBe(3);
    expect((await search(w, { level_type: 'PISO_PICKING' })).total).toBe(0);
    expect((await search(w, { level_type: 'AEREO_PULMAO' })).total).toBe(4);
    expect(lots(await search(w, { status: 'BLOQUEADO' }))).toEqual(['CINCO']);
    expect(lots(await search(w, { expiring_days: 7, zone: 'SECO' }))).toEqual(['CINCO', 'VENCIDO']);
    expect(lots(await search(w, {
      expiring_days: 7, zone: 'SECO', level_type: 'AEREO_PULMAO', status: 'LIBERADO', q: 'venc',
    }))).toEqual(['VENCIDO']);
  });

  it('pagina em ordem de vencimento, com os sem validade no fim', async () => {
    const { w } = await stocked([['D40', 40], ['D10', 10], ['D30', 30], ['D20', 20]]);
    const noExpiry = await otherProduct(w, 'SECO', w.locations.aerialB.id, null);

    const pages = [];
    for (const page of [1, 2, 3]) pages.push(await search(w, { limit: 2, page }));
    expect(pages[0]).toMatchObject({ total: 5, page: 1, limit: 2, total_pages: 3 });
    expect(pages.flatMap((p) => p.items.map((i) => i.lot_code)))
      .toEqual(['D10', 'D20', 'D30', 'D40', noExpiry]);
    expect(await search(w, { limit: 2, page: 4 })).toMatchObject({ items: [], total: 5 });
    expect((await search(w, { expiring_days: 3650 })).total).toBe(4);
    expect(await search(w)).toMatchObject({ page: 1, limit: 50, total_pages: 1 });
  });

  it('mantém ?sku= exato, location_role, offset e limit=500', async () => {
    const { w } = await stocked([['L1', 10], ['L2', 20]]);
    const { sku } = (await search(w)).items[0]!;

    expect((await search(w, { sku })).total).toBe(2);
    expect((await search(w, { sku: sku.slice(0, -1) })).total).toBe(0);
    expect((await search(w, { location_role: 'STAGING', limit: 500 })).total).toBe(0);
    expect(await search(w, { limit: 1, offset: 1 })).toMatchObject({ page: 2, items: [{ lot_code: 'L2' }] });
  });

  it('recusa parâmetros inválidos', async () => {
    const invalid: Record<string, string | number>[] = [
      { page: 0 }, { limit: 0 }, { limit: 501 }, { zone: 'X' }, { level_type: 'X' }, { status: 'X' },
      { expiring_days: 0 }, { expiring_days: 1.5 }, { q: 'a'.repeat(101) },
    ];
    for (const params of invalid) expect((await get(params)).statusCode).toBe(400);
  });
});
