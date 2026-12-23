import { useEffect, useRef, useState } from 'react';
import { api, newKey } from '../../api/client';

interface Receipt { id: number; status: string }
interface Count { id: number; sku: string; product_name: string; quantity: number; uom: string; lot_code: string; damaged: boolean }

const empty = { code: '', uom: '', quantity: '', lot_code: '', expiry_date: '', damaged: false };

export default function Conferencia() {
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [counts, setCounts] = useState<Count[]>([]);
  const [form, setForm] = useState(empty);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const key = useRef(newKey());

  const change = (patch: Partial<typeof empty>) => {
    key.current = newKey();
    setForm((f) => ({ ...f, ...patch }));
  };

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage('');
    try { await action(); } catch (e) { setMessage((e as Error).message); } finally { setBusy(false); }
  }

  const loadList = async () => setReceipts(await api<Receipt[]>('/receipts'));
  const open = (id: number) => run(async () => {
    setCounts((await api<{ counts: Count[] }>(`/receipts/${id}`)).counts);
    setSelected(id);
  });
  useEffect(() => { void run(loadList); }, []);

  const save = () => run(async () => {
    await api(`/receipts/${selected}/counts`, {
      code: form.code, uom: form.uom || undefined, quantity: Number(form.quantity),
      lot_code: form.lot_code, expiry_date: form.expiry_date || undefined, damaged: form.damaged,
    }, key.current);
    change(empty);
    setCounts((await api<{ counts: Count[] }>(`/receipts/${selected}`)).counts);
    setMessage('Contagem registada');
  });

  const finish = () => {
    if (!window.confirm('Finalizar? Não será possível contar novamente.')) return;
    void run(async () => {
      await api(`/receipts/${selected}/finish`, {});
      setSelected(null);
      await loadList();
      setMessage('Conferência finalizada');
    });
  };

  return (
    <section className="flex flex-col gap-3">
      <h1 className="text-xl font-bold">Conferência</h1>
      {message && <p data-testid="conf-message">{message}</p>}
      {selected === null ? (
        receipts.filter((r) => r.status !== 'FINALIZADO').map((r) => (
          <button key={r.id} data-testid={`receipt-${r.id}`} onClick={() => open(r.id)}>Recebimento #{r.id}</button>
        ))
      ) : (
        <>
          <button onClick={() => setSelected(null)}>Voltar</button>
          <input data-testid="count-code" placeholder="Código de barras ou SKU" value={form.code} onChange={(e) => change({ code: e.target.value })} />
          <select data-testid="count-uom" value={form.uom} onChange={(e) => change({ uom: e.target.value })}>
            <option value="">Unidade do código de barras</option>
            {['UN', 'G', 'ML', 'CAIXA_MASTER', 'PALETE'].map((u) => <option key={u}>{u}</option>)}
          </select>
          <input data-testid="count-quantity" type="number" min="1" placeholder="Quantidade" value={form.quantity} onChange={(e) => change({ quantity: e.target.value })} />
          <input data-testid="count-lot" placeholder="Lote" value={form.lot_code} onChange={(e) => change({ lot_code: e.target.value })} />
          <label>Validade
            <input data-testid="count-expiry" type="date" value={form.expiry_date} onChange={(e) => change({ expiry_date: e.target.value })} />
          </label>
          <label className="flex items-center gap-2">
            <input data-testid="count-damaged" className="!w-auto" type="checkbox" checked={form.damaged} onChange={(e) => change({ damaged: e.target.checked })} />
            Avariado
          </label>
          <button data-testid="count-save" disabled={busy || !form.code || !form.quantity || !form.lot_code} onClick={save}>Registar</button>
          <ul>
            {counts.map((c) => (
              <li key={c.id} className="border-b py-2">
                {c.product_name} · {c.quantity} {c.uom} · lote {c.lot_code}{c.damaged && ' · avariado'}
              </li>
            ))}
          </ul>
          <button data-testid="count-finish" disabled={busy || counts.length === 0} onClick={finish}>Finalizar conferência</button>
        </>
      )}
    </section>
  );
}