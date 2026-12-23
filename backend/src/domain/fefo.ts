/** RN05. Funções puras: a data de "hoje" (America/Sao_Paulo) vem do banco. */
export interface FefoBalance {
  lotId: number;
  locationId: number;
  quantityBase: number;
  expiryDate: string | null; // YYYY-MM-DD
  lotStatus: 'LIBERADO' | 'BLOQUEADO';
}

/** expiry_date ASC NULLS LAST, lot_id, location_id */
export function compareFefo(a: FefoBalance, b: FefoBalance): number {
  if (a.expiryDate !== b.expiryDate) {
    if (a.expiryDate === null) return 1;
    if (b.expiryDate === null) return -1;
    return a.expiryDate < b.expiryDate ? -1 : 1;
  }
  return a.lotId - b.lotId || a.locationId - b.locationId;
}

export const isUsable = (b: Pick<FefoBalance, 'expiryDate' | 'lotStatus'>, today: string): boolean =>
  b.lotStatus === 'LIBERADO' && (b.expiryDate === null || b.expiryDate >= today);

export const usableInFefoOrder = <T extends FefoBalance>(balances: T[], today: string): T[] =>
  balances.filter((b) => b.quantityBase > 0 && isUsable(b, today)).sort(compareFefo);

export function allocateFefo<T extends FefoBalance>(balances: T[], quantity: number, today: string) {
  const allocations: { balance: T; quantityBase: number }[] = [];
  let missing = quantity;
  for (const balance of usableInFefoOrder(balances, today)) {
    if (missing === 0) break;
    const take = Math.min(missing, balance.quantityBase);
    allocations.push({ balance, quantityBase: take });
    missing -= take;
  }
  return { allocations, missing };
}

/** Uma tarefa usa um único saldo: o próximo lote só entra quando o primeiro acaba. */
export function planReplenishment<T extends FefoBalance>(
  sources: T[], floorQty: number, maxQty: number, today: string,
): { source: T; quantityBase: number } | null {
  const source = usableInFefoOrder(sources, today)[0];
  const room = maxQty - floorQty;
  if (!source || room <= 0) return null;
  return { source, quantityBase: Math.min(room, source.quantityBase) };
}
