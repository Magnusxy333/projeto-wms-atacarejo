import type pg from 'pg';

export interface LedgerEntry {
  movementId: string;
  movementType: 'RECEBIMENTO';
  productId: number; lotId: number; locationId: number; quantityBase: number;
  referenceType: string; referenceId: number; userId: number;
}

/** balance_after e stock_balances são preenchidos pelo trigger. */
export async function insertEntry(client: pg.PoolClient, e: LedgerEntry): Promise<void> {
  await client.query(
    `INSERT INTO stock_ledger (movement_id, movement_type, product_id, lot_id, location_id,
       quantity_base, reference_type, reference_id, user_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [e.movementId, e.movementType, e.productId, e.lotId, e.locationId,
      e.quantityBase, e.referenceType, e.referenceId, e.userId]);
}