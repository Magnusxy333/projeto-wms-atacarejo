import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client';
import {
  type Balance, buttonClass, formatDate, inputClass, Message, primaryClass, useAction,
  useIdempotencyKey,
} from '../stockShared';

export default function Armazenagem() {
  const [items, setItems] = useState<Balance[]>([]);
  const [selected, setSelected] = useState<Balance | null>(null);
  const [destination, setDestination] = useState('');
  const [quantity, setQuantity] = useState('');
  const { busy, message, run } = useAction();
  const idem = useIdempotencyKey();

  const load = useCallback(async () => {
    const data = await api<{ items: Balance[] }>('/stock/balances?location_role=STAGING&limit=500');
    setItems(data.items);
  }, []);
  useEffect(() => { void run(load); }, [load]);

  const select = (b: Balance) => {
    setSelected(b); setQuantity(String(b.quantity_base)); setDestination('');
  };

  const submit = () => run(async () => {
    if (!selected) return;
    const body = {
      lot_id: selected.lot_id, from_location_id: selected.location_id,
      to_location_code: destination.trim(), quantity_base: Number(quantity),
    };
    await api('/stock/putaway', body, idem.keyFor(body));
    idem.done();
    setSelected(null);
    await load();
    return 'Mercadoria armazenada';
  });

  return (
    <section data-testid="armazenagem" className="card">
      <h1 className="page-title mb-3">Armazenagem</h1>
      <Message testId="armazenagem" value={message} />
      <button className={`${buttonClass} w-full sm:w-auto`} data-testid="armazenagem-atualizar" disabled={busy}
        onClick={() => void run(load)}>Atualizar</button>
      {items.length === 0 && !busy && <p className="empty mt-4">Nada a armazenar no staging.</p>}
      <ul className="mt-4 space-y-3">
        {items.map((b) => (
          <li key={`${b.location_id}-${b.lot_id}`}>
            <button className={`${buttonClass} w-full p-4 text-left ${
              selected?.lot_id === b.lot_id && selected.location_id === b.location_id
                ? 'border-2 border-slate-800' : ''}`}
              data-testid={`armazenagem-item-${b.lot_id}-${b.location_id}`}
              aria-pressed={selected?.lot_id === b.lot_id && selected.location_id === b.location_id}
              onClick={() => select(b)}>
              <strong className="text-lg">{b.product_name}</strong><br />
              <span className="tabular-nums">{b.quantity_base}</span> {b.base_uom}, lote {b.lot_code}, validade {formatDate(b.expiry_date)}<br />
              Em {b.location_code}
            </button>
          </li>
        ))}
      </ul>
      {selected && (
        <form className="panel mt-4 grid gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <h2 className="section-title">Armazenar {selected.sku}, lote {selected.lot_code}</h2>
          <label className="field">Endereço de destino (bipe o código)
            <input className={inputClass} data-testid="armazenagem-destino" required autoFocus
              value={destination} onChange={(e) => setDestination(e.target.value)} />
          </label>
          <label className="field">Quantidade ({selected.base_uom})
            <input className={inputClass} data-testid="armazenagem-quantidade" type="number" required
              min={1} max={selected.quantity_base} step={1}
              value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          </label>
          <button className={`${primaryClass} min-h-14 text-lg`} data-testid="armazenagem-confirmar" disabled={busy}>
            Armazenar
          </button>
        </form>
      )}
    </section>
  );
}
