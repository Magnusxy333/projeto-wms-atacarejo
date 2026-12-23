import { describe, expect, it } from 'vitest';
import { allocateFefo, compareFefo, isUsable, planReplenishment, type FefoBalance } from './fefo.js';

const TODAY = '2026-12-23';
const bal = (lotId: number, expiryDate: string | null, quantityBase = 10,
  extra: Partial<FefoBalance> = {}): FefoBalance =>
  ({ lotId, expiryDate, quantityBase, locationId: 1, lotStatus: 'LIBERADO', ...extra });

describe('FEFO', () => {
  it('ordena por validade (nulos no fim), lote e endereço', () => {
    const list = [bal(4, null), bal(3, '2027-02-01'), bal(2, '2027-01-01', 1, { locationId: 9 }),
      bal(2, '2027-01-01', 1, { locationId: 2 }), bal(1, '2027-02-01')];
    expect(list.sort(compareFefo).map((b) => [b.lotId, b.locationId]))
      .toEqual([[2, 2], [2, 9], [1, 1], [3, 1], [4, 1]]);
  });

  it('vence hoje ainda é utilizável; vencido e bloqueado não', () => {
    expect(isUsable(bal(1, TODAY), TODAY)).toBe(true);
    expect(isUsable(bal(1, '2026-12-22'), TODAY)).toBe(false);
    expect(isUsable(bal(1, '2027-01-01', 1, { lotStatus: 'BLOQUEADO' }), TODAY)).toBe(false);
  });

  it('aloca em vários lotes e informa o que falta', () => {
    const list = [bal(2, '2027-02-01'), bal(1, '2027-01-01'), bal(3, '2026-01-01', 100)];
    const ok = allocateFefo(list, 15, TODAY);
    expect(ok.allocations.map((a) => [a.balance.lotId, a.quantityBase])).toEqual([[1, 10], [2, 5]]);
    expect(ok.missing).toBe(0);
    expect(allocateFefo(list, 25, TODAY).missing).toBe(5);
  });

  it('ressuprimento usa só o primeiro saldo, limitado ao máximo do slot', () => {
    const list = [bal(2, '2027-02-01', 500), bal(1, '2027-01-01', 30)];
    expect(planReplenishment(list, 0, 100, TODAY)).toMatchObject({ quantityBase: 30, source: { lotId: 1 } });
    expect(planReplenishment(list, 90, 100, TODAY)?.quantityBase).toBe(10);
    expect(planReplenishment(list, 100, 100, TODAY)).toBeNull();
    expect(planReplenishment([], 0, 100, TODAY)).toBeNull();
  });
});
