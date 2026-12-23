import { useEffect, useRef, useState } from 'react';
import { api, newKey } from '../../api/client';

interface Receipt { id: number; status: string; invoice_number: string; supplier_name: string }
interface Divergence {
  id: number; product_name: string; type: string; lot_code: string | null;
  expected_qty_base: number; counted_qty_base: number; status: string;
}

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
    <section className="flex flex-col gap-3">
      <h1 className="text-xl font-bold">Recebimentos</h1>
      {message && <p role="alert" className="text-red-700">{message}</p>}
      {!selected ? receipts.map((r) => (
        <button key={r.id} data-testid={`receipt-${r.id}`} onClick={() => open(r)}>
          #{r.id} · NF {r.invoice_number} · {r.supplier_name} · {r.status}
        </button>
      )) : (
        <>
          <button onClick={() => setSelected(null)}>Voltar</button>
          {items.length === 0 && <p>Sem divergências.</p>}
          {items.map((d) => (
            <div key={d.id} data-testid={`divergence-${d.id}`} className="rounded bg-white p-3">
              <p className="font-medium">{d.type} · {d.product_name}{d.lot_code && ` · lote ${d.lot_code}`}</p>
              <p>Esperado {d.expected_qty_base} · Contado {d.counted_qty_base} · {d.status}</p>
              {d.status === 'PENDENTE' && selected.status === 'COM_DIVERGENCIA' && (
                <div className="mt-2 flex gap-2">
                  <button data-testid={`accept-${d.id}`} onClick={() => resolve(d.id, 'ACEITA')}>Aceitar</button>
                  <button data-testid={`refuse-${d.id}`} onClick={() => resolve(d.id, 'RECUSADA')}>Recusar</button>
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
            <button data-testid="receipt-reject" onClick={() => close('reject')}>Rejeitar carga</button>
          )}
        </>
      )}
    </section>
  );
}