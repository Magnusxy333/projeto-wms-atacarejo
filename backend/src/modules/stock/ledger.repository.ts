import type pg from 'pg';

export type MovementType =
  | 'RECEBIMENTO' | 'ARMAZENAGEM' | 'RESSUPRIMENTO' | 'TRANSFERENCIA' | 'SAIDA_VENDA'
  | 'AJUSTE_POSITIVO' | 'AJUSTE_NEGATIVO' | 'PERDA_VENCIMENTO' | 'PERDA_AVARIA' | 'ESTORNO';

export interface LedgerEntry {
  movementId: string;
  movementType: MovementType;
  productId: number; lotId: number; locationId: number; quantityBase: number;
  referenceType?: string; referenceId?: number; userId: number;
  reason?: string; reversedLedgerId?: number;
}

/** balance_after e stock_balances são preenchidos pelo trigger. */
export async function insertEntry(client: pg.PoolClient, e: LedgerEntry): Promise<void> {
  await client.query(
    `INSERT INTO stock_ledger (movement_id, movement_type, product_id, lot_id, location_id,
       quantity_base, reference_type, reference_id, user_id, reason, reversed_ledger_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [e.movementId, e.movementType, e.productId, e.lotId, e.locationId, e.quantityBase,
      e.referenceType ?? null, e.referenceId ?? null, e.userId, e.reason ?? null,
      e.reversedLedgerId ?? null]);
}
