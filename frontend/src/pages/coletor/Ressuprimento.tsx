import { useCallback, useEffect, useRef, useState } from 'react';
import { api, newKey } from '../../api/client';
import { buttonClass, formatDate, inputClass, Message, primaryClass, useAction } from '../stockShared';

interface Task {
  id: number; sku: string; product_name: string; base_uom: string; lot_code: string;
  expiry_date: string | null; from_code: string; to_code: string; quantity_base: number;
}

export default function Ressuprimento({ role }: { role: string }) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [warehouse, setWarehouse] = useState('1');
  const { busy, message, run } = useAction();
  const keys = useRef(new Map<number, string>());
  const canExecute = role === 'OPERADOR' || role === 'ADMIN';
  const canManage = role === 'GERENTE' || role === 'ADMIN';

  const load = useCallback(async () => {
    setTasks(await api<Task[]>('/replenishment/tasks'));
  }, []);
  useEffect(() => { void run(load); }, [load]);

  // recarrega também após erro: um 409 significa que a lista ficou velha
  const act = (work: () => Promise<string>) => run(async () => {
    try {
      return await work();
    } finally {
      await load();
    }
  });

  const generate = () => act(async () => {
    const r = await api<{ created: number; cancelled: number }>(
      '/replenishment/tasks/generate', { warehouse_id: Number(warehouse) });
    return `Tarefas criadas: ${r.created}. Substituídas: ${r.cancelled}.`;
  });
  // a chave é mantida até confirmar: repetir o toque não movimenta duas vezes
  const execute = (id: number) => act(async () => {
    const key = keys.current.get(id) ?? newKey();
    keys.current.set(id, key);
    await api(`/replenishment/tasks/${id}/execute`, {}, key);
    keys.current.delete(id);
    return 'Ressuprimento confirmado';
  });
  const cancel = (id: number) => act(async () => {
    await api(`/replenishment/tasks/${id}/cancel`, {});
    return 'Tarefa cancelada';
  });

  return (
    <section data-testid="ressuprimento">
      <h1 className="mb-2 text-xl font-semibold">Ressuprimento</h1>
      <Message testId="ressuprimento" value={message} />
      <div className="flex flex-wrap items-end gap-2">
        <button className={buttonClass} data-testid="ressuprimento-atualizar" disabled={busy}
          onClick={() => void run(load)}>Atualizar</button>
        {canManage && (
          <>
            <label className="grid gap-1">Depósito (ID)
              <input className={`${inputClass} w-28`} type="number" min={1} value={warehouse}
                data-testid="ressuprimento-deposito" onChange={(e) => setWarehouse(e.target.value)} />
            </label>
            <button className={primaryClass} data-testid="ressuprimento-gerar" disabled={busy}
              onClick={() => void generate()}>Gerar tarefas</button>
          </>
        )}
      </div>
      {tasks.length === 0 && !busy && <p className="mt-3">Nenhuma tarefa pendente.</p>}
      <ul className="mt-3 space-y-3">
        {tasks.map((t) => (
          <li key={t.id} className="rounded border border-slate-300 p-3"
            data-testid={`ressuprimento-tarefa-${t.id}`}>
            <p className="font-semibold">{t.product_name}</p>
            <p>Levar {t.quantity_base} {t.base_uom} do lote {t.lot_code}, validade {formatDate(t.expiry_date)}</p>
            <p className="text-lg">De <strong>{t.from_code}</strong> para <strong>{t.to_code}</strong></p>
            <div className="mt-2 flex gap-2">
              {canExecute && (
                <button className={primaryClass} data-testid={`ressuprimento-executar-${t.id}`}
                  disabled={busy} onClick={() => void execute(t.id)}>Confirmar movimentação</button>
              )}
              {canManage && (
                <button className={buttonClass} data-testid={`ressuprimento-cancelar-${t.id}`}
                  disabled={busy} onClick={() => void cancel(t.id)}>Cancelar tarefa</button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
