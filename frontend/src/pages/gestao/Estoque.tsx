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

const PAGE_SIZE = 50;
const NO_FILTERS = { q: '', zone: '', level_type: '', status: '', expiring_days: '' };
type Filters = typeof NO_FILTERS;

const FILTERS: { name: Exclude<keyof Filters, 'q'>; label: string; options: [string, string][] }[] = [
  { name: 'zone', label: 'Zona', options: [
    ['', 'Todas'], ['SECO', 'Seco'], ['RESFRIADO', 'Resfriado'], ['CONGELADO', 'Congelado'],
    ['HORTIFRUTI', 'Hortifruti'], ['QUIMICOS', 'Químicos']] },
  { name: 'level_type', label: 'Nível', options: [
    ['', 'Todos'], ['PISO_PICKING', 'Piso (picking)'], ['AEREO_PULMAO', 'Aéreo (pulmão)']] },
  { name: 'status', label: 'Status do lote', options: [
    ['', 'Todos'], ['LIBERADO', 'Liberado'], ['BLOQUEADO', 'Bloqueado']] },
  { name: 'expiring_days', label: 'Vencimento', options: [
    ['', 'Todos'], ['7', 'Vencidos e até 7 dias'], ['15', 'Vencidos e até 15 dias'],
    ['30', 'Vencidos e até 30 dias']] },
];

interface BalancePage {
  today: string; items: Balance[]; total: number; page: number; limit: number; total_pages: number;
}

export default function Estoque({ role }: { role: string }) {
  const [data, setData] = useState<BalancePage | null>(null);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [search, setSearch] = useState('');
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

  const items = data?.items ?? [];
  const today = data?.today ?? '';
  const page = data?.page ?? 1;
  const totalPages = Math.max(data?.total_pages ?? 1, 1);

  const load = useCallback(async (next: Filters, nextPage: number) => {
    const fetchPage = (n: number) => {
      const query = new URLSearchParams({ page: String(n), limit: String(PAGE_SIZE) });
      for (const [name, value] of Object.entries(next)) if (value) query.set(name, value);
      return api<BalancePage>(`/stock/balances?${query}`);
    };
    let result = await fetchPage(nextPage);
    // um movimento ou bloqueio pode esvaziar a última página
    if (result.items.length === 0 && nextPage > 1) {
      result = await fetchPage(Math.max(result.total_pages, 1));
    }
    setData(result);
    setFilters(next);
  }, []);
  useEffect(() => { void run(() => load(NO_FILTERS, 1)); }, [load]);

  const show = (next: Filters, nextPage = 1) => {
    setSelected(null);
    void run(() => load(next, nextPage));
  };
  const clear = () => { setSearch(''); show(NO_FILTERS); };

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
    await load(filters, page);
    return 'Movimento registrado';
  });

  const toggleLot = (b: Balance) => run(async () => {
    const status = b.lot_status === 'LIBERADO' ? 'BLOQUEADO' : 'LIBERADO';
    await api(`/lots/${b.lot_id}/status`, { status }, undefined, 'PATCH');
    await load(filters, page);
    return status === 'BLOQUEADO' ? 'Lote bloqueado' : 'Lote liberado';
  });

  return (
    <section data-testid="estoque" className="card">
      <h1 className="page-title mb-3">Estoque</h1>
      <Message testId="estoque" value={message} />
      <form className="panel grid gap-3"
        onSubmit={(e) => { e.preventDefault(); show({ ...filters, q: search.trim() }); }}>
        <div className="flex flex-wrap gap-2">
          <input className={`${inputClass} min-w-0 flex-1`} data-testid="estoque-filtro-sku"
            placeholder="SKU, produto, lote ou endereço" aria-label="SKU, produto, lote ou endereço"
            value={search} onChange={(e) => setSearch(e.target.value)} />
          <button className={buttonClass} data-testid="estoque-buscar" disabled={busy}>Buscar</button>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {FILTERS.map((f) => (
            <label key={f.name} className="field min-w-40 flex-1">
              {f.label}
              <select className="p-2" data-testid={`estoque-filtro-${f.name}`} disabled={busy}
                value={filters[f.name]}
                onChange={(e) => show({ ...filters, q: search.trim(), [f.name]: e.target.value })}>
                {f.options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
              </select>
            </label>
          ))}
          <button type="button" className={buttonClass} data-testid="estoque-limpar" disabled={busy}
            onClick={clear}>Limpar filtros</button>
        </div>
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
                  <td className="whitespace-nowrap">{b.location_code}</td>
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
      {data && (
        <nav className="mt-3 flex flex-wrap items-center justify-between gap-3" aria-label="Paginação">
          <p className="text-sm text-wms-muted tabular-nums" data-testid="estoque-total">
            {data.total} {data.total === 1 ? 'registro' : 'registros'}
          </p>
          <div className="flex items-center gap-3">
            <button type="button" className={buttonClass} data-testid="estoque-anterior"
              disabled={busy || page <= 1} onClick={() => show(filters, page - 1)}>Anterior</button>
            <span className="text-sm tabular-nums" data-testid="estoque-pagina">
              Página {page} de {totalPages}
            </span>
            <button type="button" className={buttonClass} data-testid="estoque-proxima"
              disabled={busy || page >= totalPages} onClick={() => show(filters, page + 1)}>Próxima</button>
          </div>
        </nav>
      )}
    </section>
  );
}
