export interface ExpiringLot {
  ref: string; sku: string; product: string; lot: string; lot_status: 'LIBERADO' | 'BLOQUEADO';
  expiry_date: string; days_to_expiry: number; quantity_base: number; base_uom: string;
  location: string; level_type: 'PISO_PICKING' | 'AEREO_PULMAO';
}
export interface FloorRupture {
  ref: string; sku: string; product: string; location: string; floor_qty: number; min_qty: number;
  aerial_qty: number; base_uom: string; next_expiry: string | null;
}
export interface SupplierDivergence {
  ref: string; supplier: string; type: string; receipts_affected: number; window_days: number;
}
export interface Snapshot {
  generated_at: string;
  warehouse_id: number;
  horizon_days: 7 | 15;
  expiring_lots: ExpiringLot[];
  floor_ruptures: FloorRupture[];
  supplier_divergences: SupplierDivergence[];
  omitted: { expiring_lots: number; floor_ruptures: number; supplier_divergences: number };
}

export const MAX_ITEMS = 30;

export interface SnapshotData {
  generatedAt: string;
  expiring: { total: number; items: Omit<ExpiringLot, 'ref'>[] };
  ruptures: { total: number; items: Omit<FloorRupture, 'ref'>[] };
  divergences: { total: number; items: Omit<SupplierDivergence, 'ref'>[] };
}

const withRefs = <T extends object>(prefix: string, items: T[]) =>
  items.slice(0, MAX_ITEMS).map((item, i) => ({ ref: `${prefix}-${i + 1}`, ...item }));

/** Monta o snapshot a partir de listas já ordenadas por urgência. */
export function assembleSnapshot(warehouseId: number, horizonDays: 7 | 15, data: SnapshotData): Snapshot {
  const omitted = (total: number) => Math.max(0, total - MAX_ITEMS);
  return {
    generated_at: data.generatedAt,
    warehouse_id: warehouseId,
    horizon_days: horizonDays,
    expiring_lots: withRefs('EXP', data.expiring.items),
    floor_ruptures: withRefs('RUP', data.ruptures.items),
    supplier_divergences: withRefs('SUP', data.divergences.items),
    omitted: {
      expiring_lots: omitted(data.expiring.total),
      floor_ruptures: omitted(data.ruptures.total),
      supplier_divergences: omitted(data.divergences.total),
    },
  };
}
