import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client';
import {
  type Balance, buttonClass, formatDate, inputClass, Message, primaryClass, useAction,
  useIdempotencyKey,
} from '../stockShared';

const ACTIONS = {
  transferir: 'Transferir',
  perda_avaria: 'Perda por avaria',
  perda_vencimento: 'Perda por vencimento',
  ajuste: 'Ajustar saldo',
};
type Action = keyof typeof ACTIONS;

export default function Estoque({ role }: { role: string }) {
  const [items, setItems] = useState<Balance[]>([]);
  const [today, setToday] = useState('');
  const [sku, setSku] = useState('');
  const [selected, setSelected] = useState<Balance | null>(null);
  const [action, setAction] = useState<Action>('transferir');
  const [quantity, setQuantity] = useState('');
  const [text, setText] = useState('');
  const { busy, message, run } = useAction();
  const idem = useIdempotencyKey();
  const isManager = role === 'GERENTE' || role === 'ADMIN';
  const canTransfer = role === 'OPERADOR' || role === 'ADMIN';
  const options = (Object.keys(ACTIONS) as Action[])
    .filter((a) => (a === 'transferir' ? canTransfer : isManager));

  const load = useCallback(async (filter: string) => {
    const query = filter ? `&sku=${encodeURIComponent(filter)}` : '';
    const data = await api<{ today: string; items: Balance[] }>(`/stock/balances?limit=500${query}`);
    setItems(data.items);
    setToday(data.today);
  }, []);
  useEffect(() => { void run(() => load('')); }, [load]);

  const select = (b: Balance) => {
    setSelected(b); setAction(options[0]!); setQuantity(''); setText('');
  };

  const submit = () => run(async () => {
    if (!selected) return;
    const base = { lot_id: selected.lot_id, quantity_base: Number(quantity) };
    let path = '/stock/transfers';
    let body: object = {
      ...base, from_location_id: selected.location_id, to_location_code: text.trim(),
    };
    if (action === 'ajuste') {
      path = '/stock/adjustments';
      body = { ...base, location_id: selected.location_id, reason: text };
    } else if (action !== 'transferir') {
      path = '/stock/losses';
      body = {
        ...base, location_id: selected.location_id, reason: text,
        type: action === 'perda_avaria' ? 'AVARIA' : 'VENCIMENTO',
      };
    }
    await api(path, body, idem.keyFor({ path, body }));
    idem.done();
    setSelected(null);
    await load(sku);
    return 'Movimento registrado';
  });

  const toggleLot = (b: Balance) => run(async () => {
    const status = b.lot_status === 'LIBERADO' ? 'BLOQUEADO' : 'LIBERADO';
    await api(`/lots/${b.lot_id}/status`, { status }, undefined, 'PATCH');
    await load(sku);
    return status === 'BLOQUEADO' ? 'Lote bloqueado' : 'Lote liberado';
  });

  return (
    <section data-testid="estoque" className="card">
      <h1 className="page-title mb-3">Estoque</h1>
      <Message testId="estoque" value={message} />
      <form className="panel flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void run(() => load(sku)); }}>
        <input className={`${inputClass} min-w-0 flex-1 sm:max-w-xs`} data-testid="estoque-filtro-sku" placeholder="SKU exato"
          aria-label="SKU" value={sku} onChange={(e) => setSku(e.target.value)} />
        <button className={buttonClass} data-testid="estoque-buscar" disabled={busy}>Buscar</button>
      </form>

      {selected && (
        <form className="panel my-4 grid gap-3 border-slate-400"
          onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <h2 className="section-title">
            {selected.product_name}, lote {selected.lot_code}, em {selected.location_code}
          </h2>
          <select className={inputClass} data-testid="estoque-acao" aria-label="Ação" value={action}
            onChange={(e) => { setAction(e.target.value as Action); setText(''); }}>
            {options.map((a) => <option key={a} value={a}>{ACTIONS[a]}</option>)}
          </select>
          <label className="field">
            {action === 'ajuste' ? 'Diferença (negativa para baixar)' : 'Quantidade'} ({selected.base_uom})
            <input className={inputClass} data-testid="estoque-quantidade" type="number" step={1} required
              min={action === 'ajuste' ? undefined : 1} value={quantity}
              onChange={(e) => setQuantity(e.target.value)} />
          </label>
          <label className="field">
            {action === 'transferir' ? 'Código do endereço de destino' : 'Motivo'}
            <input className={inputClass} data-testid="estoque-texto" required
              minLength={action === 'transferir' ? 1 : 3} value={text}
              onChange={(e) => setText(e.target.value)} />
          </label>
          <div className="flex gap-2">
            <button className={primaryClass} data-testid="estoque-confirmar" disabled={busy}>
              {ACTIONS[action]}
            </button>
            <button type="button" className={buttonClass} data-testid="estoque-fechar"
              onClick={() => setSelected(null)}>Fechar</button>
          </div>
        </form>
      )}

      <div className="table-wrap mt-4">
        <table className="data-table" data-testid="estoque-tabela">
          <thead>
            <tr><th>Produto</th><th>Lote</th><th>Validade</th><th>Endereço</th>
              <th className="num">Saldo</th><th className="!pl-10">Ações</th></tr>
          </thead>
          <tbody>
            {items.map((b) => {
              const expired = b.expiry_date !== null && b.expiry_date < today;
              const row = `${b.lot_id}-${b.location_id}`;
              return (
                <tr key={row} className={expired ? '!bg-red-50' : undefined}
                  data-testid={`estoque-linha-${row}`}>
                  <td>{b.product_name}<br /><small className="text-slate-500">{b.sku}</small></td>
                  <td>{b.lot_code}{b.lot_status === 'BLOQUEADO' && <strong className="text-red-700"> (bloqueado)</strong>}</td>
                  <td className="tabular-nums whitespace-nowrap">{formatDate(b.expiry_date)}{expired && <strong className="text-red-700"> (vencido)</strong>}</td>
                  <td>{b.location_code}</td>
                  <td className="num">{b.quantity_base} {b.base_uom}</td>
                  <td className="space-x-2 whitespace-nowrap !pl-10">
                    {b.location_role !== 'STAGING' || isManager ? (
                      <button className={buttonClass} data-testid={`estoque-movimentar-${row}`}
                        onClick={() => select(b)}>Movimentar</button>
                    ) : null}
                    {isManager && (
                      <button className={buttonClass} data-testid={`estoque-lote-${row}`} disabled={busy}
                        onClick={() => void toggleLot(b)}>
                        {b.lot_status === 'LIBERADO' ? 'Bloquear lote' : 'Liberar lote'}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {items.length === 0 && !busy && <p className="empty mt-3">Nenhum saldo encontrado.</p>}
    </section>
  );
}
