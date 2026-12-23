import { describe, expect, it } from 'vitest';
import { compareReceipt, planEntries, type CountedLine, type ExpectedLine } from './receiptComparison.js';

const rules = new Map([[1, { controlsExpiry: true, minShelfLifeDays: 30 }]]);
const invoice: ExpectedLine[] = [{ productId: 1, lotCode: 'A', expiryDate: '2027-12-01', quantityBase: 100 }];
const count = (extra: Partial<CountedLine> = {}): CountedLine =>
  ({ productId: 1, lotCode: 'A', expiryDate: '2027-12-01', quantityBase: 100, damaged: false, ...extra });
const types = (counted: CountedLine[]) =>
  compareReceipt(invoice, counted, rules, '2026-12-22').map((d) => d.type).sort();

describe('compareReceipt', () => {
  it('não gera divergência quando confere', () => expect(types([count()])).toEqual([]));
  it('detecta falta e sobra', () => {
    expect(types([count({ quantityBase: 90 })])).toEqual(['FALTA']);
    expect(types([count({ quantityBase: 110 })])).toEqual(['SOBRA']);
  });
  it('detecta lote trocado', () =>
    expect(types([count({ lotCode: 'B' })])).toEqual(['FALTA', 'LOTE_DIVERGENTE']));
  it('detecta produto fora da nota', () =>
    expect(types([count(), count({ productId: 2 })])).toEqual(['PRODUTO_NAO_CONSTA']));
  it('detecta shelf-life insuficiente e avaria', () => {
    const expiry = '2027-01-05';
    expect(types([count({ expiryDate: expiry, damaged: true })]))
      .toEqual(['AVARIA', 'LOTE_DIVERGENTE', 'SHELF_LIFE_INSUFICIENTE']);
  });
});

describe('planEntries', () => {
  it('recusa apenas o excedente', () => {
    const entries = planEntries([count({ quantityBase: 110 })],
      [{ productId: 1, type: 'SOBRA', lotCode: 'A', expected: 100, status: 'RECUSADA' }]);
    expect(entries.map((e) => e.quantityBase)).toEqual([100]);
  });
  it('envia avaria aceite para quarentena', () => {
    const entries = planEntries([count({ quantityBase: 90 }), count({ quantityBase: 10, damaged: true })],
      [{ productId: 1, type: 'AVARIA', lotCode: 'A', expected: 0, status: 'ACEITA' }]);
    expect(entries.map((e) => [e.destination, e.quantityBase])).toEqual([['STAGING', 90], ['QUARENTENA', 10]]);
  });
});