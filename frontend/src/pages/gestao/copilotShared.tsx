import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../../api/client';

export interface Snapshot {
  generated_at: string;
  expiring_lots: {
    ref: string; sku: string; product: string; lot: string; lot_status: string; expiry_date: string;
    days_to_expiry: number; quantity_base: number; base_uom: string; location: string;
  }[];
  floor_ruptures: {
    ref: string; product: string; location: string; floor_qty: number; min_qty: number;
    aerial_qty: number; base_uom: string;
  }[];
  supplier_divergences: { ref: string; supplier: string; type: string; receipts_affected: number }[];
  omitted: { expiring_lots: number; floor_ruptures: number; supplier_divergences: number };
}
export interface Filters { warehouseId: number | null; horizon: 7 | 15 }
interface Warehouse { id: number; code: string; name: string }

export function useFilters() {
  const [warehouses, setWarehouses] = useState<Warehouse[] | null>(null);
  const [filters, setFilters] = useState<Filters>({ warehouseId: null, horizon: 15 });
  const [error, setError] = useState('');

  useEffect(() => {
    api<Warehouse[]>('/copilot/warehouses')
      .then((list) => {
        setWarehouses(list);
        setFilters((f) => ({ ...f, warehouseId: list[0]?.id ?? null }));
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  return { warehouses, filters, setFilters, error };
}

export function FilterBar(
  { state, disabled, children }:
  { state: ReturnType<typeof useFilters>; disabled?: boolean; children?: ReactNode },
) {
  const { warehouses, filters, setFilters, error } = state;
  if (error) return <p role="alert" className="alert-error">{error}</p>;
  if (warehouses?.length === 0) return <p className="empty">Nenhum depósito ativo. Cadastre um para continuar.</p>;
  return (
    <div className="panel flex flex-wrap items-end gap-3">
      <label className="field">
        Depósito
        <select data-testid="copilot-warehouse" className="min-w-44 text-base font-normal" disabled={disabled}
          value={filters.warehouseId ?? ''}
          onChange={(e) => setFilters({ ...filters, warehouseId: Number(e.target.value) })}>
          {warehouses?.map((w) => <option key={w.id} value={w.id}>{w.code} ({w.name})</option>)}
        </select>
      </label>
      <label className="field">
        Vencimento em até
        <select data-testid="copilot-horizon" className="min-w-44 text-base font-normal" disabled={disabled}
          value={filters.horizon}
          onChange={(e) => setFilters({ ...filters, horizon: e.target.value === '7' ? 7 : 15 })}>
          <option value={7}>7 dias</option>
          <option value={15}>15 dias</option>
        </select>
      </label>
      {children}
    </div>
  );
}

/** Texto de uma referência do snapshot (EXP-1, RUP-1, SUP-1). */
export function describeRef(snapshot: Snapshot, ref: string): string {
  const lot = snapshot.expiring_lots.find((l) => l.ref === ref);
  if (lot) return `Lote ${lot.lot}, ${lot.product}, em ${lot.location}`;
  const rupture = snapshot.floor_ruptures.find((r) => r.ref === ref);
  if (rupture) return `Ruptura de ${rupture.product} em ${rupture.location}`;
  const supplier = snapshot.supplier_divergences.find((s) => s.ref === ref);
  return supplier ? `${supplier.supplier}: ${supplier.type}` : ref;
}
