export type BaseUom = 'UN' | 'G' | 'ML';
export type UomCode = BaseUom | 'CAIXA_MASTER' | 'PALETE';

export class UomError extends Error {}

const assertPositiveInteger = (value: number, label: string) => {
  if (!Number.isSafeInteger(value) || value <= 0) throw new UomError(`${label} deve ser inteiro positivo`);
};

export function toBaseUnits(quantity: number, factor: number): number {
  assertPositiveInteger(quantity, 'Quantidade');
  assertPositiveInteger(factor, 'Fator');
  const result = quantity * factor;
  if (!Number.isSafeInteger(result)) throw new UomError('Quantidade excede o limite seguro');
  return result;
}

export function assertUomAllowed(base: BaseUom, uom: UomCode, factor: number): void {
  assertPositiveInteger(factor, 'Fator');
  if (uom === 'CAIXA_MASTER' || uom === 'PALETE') return;
  if (uom !== base || factor !== 1) throw new UomError('UOM base incompatível com o produto');
}