import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import { FilterBar, useFilters, type Snapshot } from './copilotShared';

function Section(
  { title, testid, omitted, head, rows }:
  { title: string; testid: string; omitted: number; head: string[]; rows: (string | number)[][] },
) {
  return (
    <section data-testid={testid} className="mt-6">
      <h2 className="text-lg font-semibold">{title} ({rows.length + omitted})</h2>
      {rows.length === 0 ? <p className="text-sm">Nada a tratar.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead><tr>{head.map((h) => <th key={h} className="border-b p-2">{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>{row.map((cell, j) => <td key={j} className="border-b p-2">{cell}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {omitted > 0 && <p className="text-sm">Mais {omitted} itens menos urgentes não aparecem aqui.</p>}
    </section>
  );
}

export default function Dashboard() {
  const state = useFilters();
  const { warehouseId, horizon } = state.filters;
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (warehouseId === null) return;
    let current = true; // ignora resposta de um filtro já trocado
    setData(null);
    setError('');
    api<Snapshot>(`/copilot/snapshot?warehouse_id=${warehouseId}&horizon_days=${horizon}`)
      .then((s) => { if (current) setData(s); })
      .catch((e: Error) => { if (current) setError(e.message); });
    return () => { current = false; };
  }, [warehouseId, horizon]);

  return (
    <div>
      <h1 className="mb-3 text-xl font-bold">Prevenção de perdas</h1>
      <FilterBar state={state} />
      {error && <p role="alert" className="mt-3 text-red-700">{error}</p>}
      {!data && !error && warehouseId !== null && <p className="mt-3">A carregar…</p>}
      {data && (
        <>
          <Section title="Vencidos e a vencer" testid="dash-expiring" omitted={data.omitted.expiring_lots}
            head={['Produto', 'Lote', 'Validade', 'Dias', 'Saldo', 'Endereço']}
            rows={data.expiring_lots.map((l) => [
              l.product, l.lot_status === 'BLOQUEADO' ? `${l.lot} (bloqueado)` : l.lot,
              l.expiry_date, l.days_to_expiry, `${l.quantity_base} ${l.base_uom}`, l.location,
            ])} />
          <Section title="Rupturas no piso" testid="dash-ruptures" omitted={data.omitted.floor_ruptures}
            head={['Produto', 'Endereço', 'No piso', 'Mínimo', 'No aéreo']}
            rows={data.floor_ruptures.map((r) => [
              r.product, r.location, `${r.floor_qty} ${r.base_uom}`, r.min_qty, r.aerial_qty,
            ])} />
          <Section title="Divergências recorrentes em 90 dias" testid="dash-suppliers"
            omitted={data.omitted.supplier_divergences}
            head={['Fornecedor', 'Tipo', 'Recebimentos']}
            rows={data.supplier_divergences.map((s) => [s.supplier, s.type, s.receipts_affected])} />
        </>
      )}
    </div>
  );
}
