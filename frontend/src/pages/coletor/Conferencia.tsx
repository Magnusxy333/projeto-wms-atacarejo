import { useEffect, useRef, useState } from 'react';
import { api, newKey } from '../../api/client';

interface Receipt { id: number; status: string; invoice_number?: string }
interface Count { id: number; sku: string; product_name: string; quantity: number; uom: string; lot_code: string; damaged: boolean }

const SUCCESS = ['Contagem registada', 'Conferência finalizada'];
const secondary = 'border border-slate-300 bg-slate-100 text-slate-800 hover:not-disabled:bg-slate-200';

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
    <section className="card flex flex-col gap-4">
      <h1 className="page-title">Conferência</h1>
      {message && (
        <p data-testid="conf-message" className={SUCCESS.includes(message) ? 'alert-success' : 'alert-error'}>
          {message}
        </p>
      )}
      {selected === null ? (
        receipts.filter((r) => r.status !== 'FINALIZADO').map((r) => (
          <button key={r.id} data-testid={`receipt-${r.id}`} className={`${secondary} min-h-16 p-4 text-left text-lg`}
            onClick={() => open(r.id)}>
            Recebimento #{r.id}{r.invoice_number && ` · NF ${r.invoice_number}`} · <span className="badge">{r.status}</span>
          </button>
        ))
      ) : (
        <>
          <button className={`${secondary} self-start`} onClick={() => setSelected(null)}>Voltar</button>
          <label className="field">Código de barras ou SKU
          <input className="text-lg font-normal" data-testid="count-code" placeholder="Código de barras ou SKU" value={form.code} onChange={(e) => change({ code: e.target.value })} />
          </label>
          <label className="field">Unidade
          <select className="text-base font-normal" data-testid="count-uom" value={form.uom} onChange={(e) => change({ uom: e.target.value })}>
            <option value="">Unidade do código de barras</option>
            {['UN', 'G', 'ML', 'CAIXA_MASTER', 'PALETE'].map((u) => <option key={u}>{u}</option>)}
          </select>
          </label>
          <label className="field">Quantidade
          <input className="text-lg font-normal tabular-nums" data-testid="count-quantity" type="number" min="1" placeholder="Quantidade" value={form.quantity} onChange={(e) => change({ quantity: e.target.value })} />
          </label>
          <label className="field">Lote
          <input className="text-lg font-normal" data-testid="count-lot" placeholder="Lote" value={form.lot_code} onChange={(e) => change({ lot_code: e.target.value })} />
          </label>
          <label className="field">Validade
            <input className="text-base font-normal" data-testid="count-expiry" type="date" value={form.expiry_date} onChange={(e) => change({ expiry_date: e.target.value })} />
          </label>
          <label className="panel flex min-h-14 items-center gap-3 font-medium">
            <input data-testid="count-damaged" type="checkbox" checked={form.damaged} onChange={(e) => change({ damaged: e.target.checked })} />
            Avariado
          </label>
          <button className="min-h-14 text-lg" data-testid="count-save" disabled={busy || !form.code || !form.quantity || !form.lot_code} onClick={save}>Registar</button>
          <ul className={counts.length ? 'panel' : 'hidden'}>
            {counts.map((c) => (
              <li key={c.id} className="border-b border-slate-200 py-3 tabular-nums last:border-b-0">
                {c.product_name} · {c.quantity} {c.uom} · lote {c.lot_code}{c.damaged && ' · avariado'}
              </li>
            ))}
          </ul>
          <button className="min-h-14 border-2 border-slate-800 bg-white text-slate-900 hover:not-disabled:bg-slate-100" data-testid="count-finish" disabled={busy || counts.length === 0} onClick={finish}>Finalizar conferência</button>
        </>
      )}
    </section>
  );
}