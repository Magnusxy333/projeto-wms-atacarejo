import { useEffect, useRef, useState } from 'react';
import { api, newKey } from '../../api/client';

interface Receipt { id: number; status: string; invoice_number: string; supplier_name: string }
interface Divergence {
  id: number; product_name: string; type: string; lot_code: string | null;
  expected_qty_base: number; counted_qty_base: number; status: string;
}

const secondary = 'border border-slate-300 bg-slate-100 text-slate-800 hover:not-disabled:bg-slate-200';
const danger = 'border border-red-300 bg-white text-red-700 hover:not-disabled:bg-red-50';
const tone = (status: string) => {
  if (['APROVADO', 'ACEITA'].includes(status)) return 'badge badge-success';
  if (['REJEITADO', 'RECUSADA'].includes(status)) return 'badge badge-danger';
  if (['PENDENTE', 'COM_DIVERGENCIA'].includes(status)) return 'badge badge-warning';
  return 'badge';
};

export default function Divergencias() {
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [selected, setSelected] = useState<Receipt | null>(null);
  const [items, setItems] = useState<Divergence[]>([]);
  const [message, setMessage] = useState('');
  const approveKey = useRef(newKey());

  async function run(action: () => Promise<void>) {
    setMessage('');
    try { await action(); } catch (e) { setMessage((e as Error).message); }
  }
  const loadList = async () => setReceipts(await api<Receipt[]>('/receipts'));
  const loadItems = async (id: number) => setItems(await api<Divergence[]>(`/receipts/${id}/divergences`));
  useEffect(() => { void run(loadList); }, []);

  const open = (receipt: Receipt) => run(async () => {
    approveKey.current = newKey();
    setSelected(receipt);
    await loadItems(receipt.id);
  });
  const resolve = (id: number, status: string) => run(async () => {
    await api(`/divergences/${id}/resolve`, { status });
    await loadItems(selected!.id);
  });
  const close = (action: 'approve' | 'reject') => {
    if (action === 'reject' && !window.confirm('Rejeitar a carga inteira?')) return;
    void run(async () => {
      await api(`/receipts/${selected!.id}/${action}`, {}, action === 'approve' ? approveKey.current : undefined);
      setSelected(null);
      await loadList();
    });
  };

  const review = selected && ['CONFERIDO', 'COM_DIVERGENCIA'].includes(selected.status);

  return (
    <section className="card flex flex-col gap-3">
      <h1 className="page-title">Recebimentos</h1>
      {message && <p role="alert" className="alert-error">{message}</p>}
      {!selected && receipts.length === 0 && <p className="empty">Nenhum recebimento.</p>}
      {!selected ? receipts.map((r) => (
        <button key={r.id} data-testid={`receipt-${r.id}`} className={`${secondary} p-4 text-left tabular-nums`}
          onClick={() => open(r)}>
          #{r.id} · NF {r.invoice_number} · {r.supplier_name} · <span className={tone(r.status)}>{r.status}</span>
        </button>
      )) : (
        <>
          <button className={`${secondary} self-start`} onClick={() => setSelected(null)}>Voltar</button>
          {items.length === 0 && <p className="empty">Sem divergências.</p>}
          {items.map((d) => (
            <div key={d.id} data-testid={`divergence-${d.id}`} className="panel">
              <p className="font-bold">{d.type} · {d.product_name}{d.lot_code && ` · lote ${d.lot_code}`}</p>
              <p className="mt-1 tabular-nums">Esperado {d.expected_qty_base} · Contado {d.counted_qty_base} · <span className={tone(d.status)}>{d.status}</span></p>
              {d.status === 'PENDENTE' && selected.status === 'COM_DIVERGENCIA' && (
                <div className="mt-3 flex gap-2">
                  <button data-testid={`accept-${d.id}`} onClick={() => resolve(d.id, 'ACEITA')}>Aceitar</button>
                  <button className={danger} data-testid={`refuse-${d.id}`} onClick={() => resolve(d.id, 'RECUSADA')}>Recusar</button>
                </div>
              )}
            </div>
          ))}
          {review && (
            <button data-testid="receipt-approve" disabled={items.some((d) => d.status === 'PENDENTE')} onClick={() => close('approve')}>
              Aprovar
            </button>
          )}
          {!['APROVADO', 'REJEITADO'].includes(selected.status) && (
            <button className={`${danger} self-start`} data-testid="receipt-reject" onClick={() => close('reject')}>Rejeitar carga</button>
          )}
        </>
      )}
    </section>
  );
}