export type DivergenceType =
  | 'FALTA' | 'SOBRA' | 'PRODUTO_NAO_CONSTA' | 'LOTE_DIVERGENTE' | 'SHELF_LIFE_INSUFICIENTE' | 'AVARIA';

export interface ExpectedLine { productId: number; lotCode: string | null; expiryDate: string | null; quantityBase: number }
export interface CountedLine { productId: number; lotCode: string; expiryDate: string | null; quantityBase: number; damaged: boolean }
export interface ProductRule { controlsExpiry: boolean; minShelfLifeDays: number }
export interface Divergence { productId: number; type: DivergenceType; lotCode: string | null; expected: number; counted: number }
export interface ResolvedDivergence { productId: number; type: DivergenceType; lotCode: string | null; expected: number; status: 'ACEITA' | 'RECUSADA' }
export interface PlannedEntry { productId: number; lotCode: string; expiryDate: string | null; quantityBase: number; destination: 'STAGING' | 'QUARENTENA' }

interface Lot { productId: number; lotCode: string; expiryDate: string | null; good: number; damaged: number }

function groupLots(counted: CountedLine[]): Lot[] {
  const lots = new Map<string, Lot>();
  for (const c of counted) {
    const key = JSON.stringify([c.productId, c.lotCode]);
    const lot = lots.get(key) ?? { productId: c.productId, lotCode: c.lotCode, expiryDate: c.expiryDate, good: 0, damaged: 0 };
    if (c.damaged) lot.damaged += c.quantityBase;
    else lot.good += c.quantityBase;
    lots.set(key, lot);
  }
  return [...lots.values()];
}

const total = (lots: Lot[]) => lots.reduce((sum, l) => sum + l.good + l.damaged, 0);
const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

export function compareReceipt(
  expected: ExpectedLine[], counted: CountedLine[], rules: Map<number, ProductRule>, today: string,
): Divergence[] {
  const result: Divergence[] = [];
  const lots = groupLots(counted);
  const add = (productId: number, type: DivergenceType, lotCode: string | null, exp: number, cnt: number) =>
    result.push({ productId, type, lotCode, expected: exp, counted: cnt });
  const quantity = (productId: number, lotCode: string | null, exp: number, cnt: number) => {
    if (cnt < exp) add(productId, 'FALTA', lotCode, exp, cnt);
    if (cnt > exp) add(productId, 'SOBRA', lotCode, exp, cnt);
  };

  for (const productId of new Set([...expected.map((e) => e.productId), ...lots.map((l) => l.productId)])) {
    const lines = expected.filter((e) => e.productId === productId);
    const found = lots.filter((l) => l.productId === productId);

    if (lines.length === 0) {
      for (const l of found) add(productId, 'PRODUTO_NAO_CONSTA', l.lotCode, 0, total([l]));
    } else if (lines.some((e) => e.lotCode === null)) {
      // nota sem lote em alguma linha: só é possível comparar o total do produto
      quantity(productId, null, lines.reduce((s, e) => s + e.quantityBase, 0), total(found));
    } else {
      for (const lotCode of new Set(lines.map((e) => e.lotCode as string))) {
        const same = lines.filter((e) => e.lotCode === lotCode);
        const exp = same.reduce((s, e) => s + e.quantityBase, 0);
        const lot = found.find((l) => l.lotCode === lotCode);
        quantity(productId, lotCode, exp, lot ? total([lot]) : 0);
        if (lot?.expiryDate && same.some((e) => e.expiryDate !== null && e.expiryDate !== lot.expiryDate)) {
          add(productId, 'LOTE_DIVERGENTE', lotCode, exp, total([lot]));
        }
      }
      for (const l of found.filter((f) => !lines.some((e) => e.lotCode === f.lotCode))) {
        add(productId, 'LOTE_DIVERGENTE', l.lotCode, 0, total([l]));
      }
    }
  }

  for (const l of lots) {
    const rule = rules.get(l.productId);
    if (rule?.controlsExpiry && l.expiryDate && daysBetween(today, l.expiryDate) < rule.minShelfLifeDays) {
      add(l.productId, 'SHELF_LIFE_INSUFICIENTE', l.lotCode, 0, total([l]));
    }
    if (l.damaged > 0) add(l.productId, 'AVARIA', l.lotCode, 0, l.damaged);
  }
  return result;
}

/** Define o que entra no estoque depois das decisões do gerente. */
export function planEntries(counted: CountedLine[], divergences: ResolvedDivergence[]): PlannedEntry[] {
  const lots = groupLots(counted);
  const refused = divergences.filter((d) => d.status === 'RECUSADA');
  const wholeLot: DivergenceType[] = ['PRODUTO_NAO_CONSTA', 'LOTE_DIVERGENTE', 'SHELF_LIFE_INSUFICIENTE'];

  for (const l of lots) {
    const own = refused.filter((d) => d.productId === l.productId && d.lotCode === l.lotCode);
    if (own.some((d) => wholeLot.includes(d.type))) { l.good = 0; l.damaged = 0; }
    else if (own.some((d) => d.type === 'AVARIA')) l.damaged = 0;
  }

  for (const d of refused.filter((r) => r.type === 'SOBRA')) {
    const scope = lots
      .filter((l) => l.productId === d.productId && (d.lotCode === null || l.lotCode === d.lotCode))
      .sort((a, b) => (a.expiryDate ?? '9999').localeCompare(b.expiryDate ?? '9999'));
    let excess = Math.max(0, total(scope) - d.expected);
    // devolve primeiro o avariado e, depois, o que vence antes
    for (const field of ['damaged', 'good'] as const) {
      for (const l of scope) {
        const cut = Math.min(excess, l[field]);
        l[field] -= cut;
        excess -= cut;
      }
    }
  }

  return lots.flatMap((l) => {
    const base = { productId: l.productId, lotCode: l.lotCode, expiryDate: l.expiryDate };
    const entries: PlannedEntry[] = [];
    if (l.good > 0) entries.push({ ...base, quantityBase: l.good, destination: 'STAGING' });
    if (l.damaged > 0) entries.push({ ...base, quantityBase: l.damaged, destination: 'QUARENTENA' });
    return entries;
  });
}