import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client';
import {
  buttonClass, inputClass, Message, primaryClass, useAction, useIdempotencyKey,
} from '../stockShared';

interface Entry {
  id: number; movement_id: string; movement_type: string; occurred_at: string; sku: string;
  product_name: string; base_uom: string; lot_code: string; location_code: string;
  quantity_base: number; balance_after: number; reason: string | null; user_name: string;
  reversed: boolean;
}
interface Page { items: Entry[]; next_before_id: number | null }

export default function Kardex() {
  const [items, setItems] = useState<Entry[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [sku, setSku] = useState('');
  const [applied, setApplied] = useState('');
  const [reversing, setReversing] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const { busy, message, run } = useAction();
  const idem = useIdempotencyKey();

  const load = useCallback(async (filter: string, before?: number) => {
    const query = new URLSearchParams({ limit: '50' });
    if (filter) query.set('sku', filter);
    if (before) query.set('before_id', String(before));
    const page = await api<Page>(`/stock/ledger?${query}`);
    setItems((current) => (before ? [...current, ...page.items] : page.items));
    setNext(page.next_before_id);
    setApplied(filter);
  }, []);
  useEffect(() => { void run(() => load('')); }, [load]);

  const reverse = () => run(async () => {
    const body = { movement_id: reversing, reason };
    await api('/stock/reversals', body, idem.keyFor(body));
    idem.done();
    setReversing(null);
    await load(applied);
    return 'Movimento estornado';
  });

  return (
    <section data-testid="kardex" className="card">
      <h1 className="page-title mb-3">Kardex</h1>
      <Message testId="kardex" value={message} />
      <form className="panel flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void run(() => load(sku)); }}>
        <input className={`${inputClass} min-w-0 flex-1 sm:max-w-xs`} data-testid="kardex-filtro-sku" placeholder="SKU exato"
          aria-label="SKU" value={sku} onChange={(e) => setSku(e.target.value)} />
        <button className={buttonClass} data-testid="kardex-buscar" disabled={busy}>Buscar</button>
      </form>

      {reversing && (
        <form className="panel my-4 grid gap-3 border-slate-400"
          onSubmit={(e) => { e.preventDefault(); void reverse(); }}>
          <p>O estorno desfaz todas as linhas do movimento {reversing.slice(0, 8)}.</p>
          <label className="field">Motivo
            <input className={inputClass} data-testid="kardex-motivo" required minLength={3} autoFocus
              value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="flex gap-2">
            <button className={primaryClass} data-testid="kardex-confirmar" disabled={busy}>
              Estornar movimento
            </button>
            <button type="button" className={buttonClass} data-testid="kardex-cancelar"
              onClick={() => setReversing(null)}>Fechar</button>
          </div>
        </form>
      )}

      <div className="table-wrap mt-4">
        <table className="data-table" data-testid="kardex-tabela">
          <thead>
            <tr><th>Data</th><th>Tipo</th><th>Produto e lote</th><th>Endereço</th>
              <th className="num">Quantidade</th><th className="num">Saldo</th>
              <th>Usuário</th><th>Estorno</th></tr>
          </thead>
          <tbody>
            {items.map((e) => (
              <tr key={e.id} data-testid={`kardex-linha-${e.id}`}>
                <td className="tabular-nums whitespace-nowrap">
                  {new Date(e.occurred_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}
                </td>
                <td>{e.movement_type}{e.reason && <><br /><small className="text-slate-500">{e.reason}</small></>}</td>
                <td>{e.product_name}<br /><small className="text-slate-500">{e.sku}, lote {e.lot_code}</small></td>
                <td>{e.location_code}</td>
                <td className="num">
                  {e.quantity_base > 0 ? '+' : ''}{e.quantity_base} {e.base_uom}
                </td>
                <td className="num">{e.balance_after}</td>
                <td>{e.user_name}</td>
                <td>
                  {e.reversed ? 'Estornado' : e.movement_type !== 'ESTORNO' && (
                    <button className={buttonClass} data-testid={`kardex-estornar-${e.id}`}
                      onClick={() => { setReversing(e.movement_id); setReason(''); }}>Estornar</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {items.length === 0 && !busy && <p className="empty mt-3">Nenhum lançamento encontrado.</p>}
      {next && (
        <button className={`${buttonClass} mt-3`} data-testid="kardex-mais" disabled={busy}
          onClick={() => void run(() => load(applied, next))}>Carregar mais</button>
      )}
    </section>
  );
}
