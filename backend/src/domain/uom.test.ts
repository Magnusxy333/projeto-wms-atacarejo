import { describe, expect, it } from 'vitest';
import { assertUomAllowed, toBaseUnits, UomError } from './uom.js';

describe('UOM', () => {
  it('converte para a unidade base', () => {
    expect(toBaseUnits(10, 24)).toBe(240);
  });

  it.each([[0, 1], [1.5, 2], [-1, 2], [1, 0], [Number.MAX_SAFE_INTEGER, 2]])(
    'recusa quantidade %s com fator %s',
    (quantity, factor) => expect(() => toBaseUnits(quantity, factor)).toThrow(UomError),
  );

  it('valida a unidade do produto', () => {
    expect(() => assertUomAllowed('UN', 'PALETE', 960)).not.toThrow();
    expect(() => assertUomAllowed('G', 'UN', 1)).toThrow(UomError);
    expect(() => assertUomAllowed('UN', 'UN', 2)).toThrow(UomError);
  });
});