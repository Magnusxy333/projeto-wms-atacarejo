import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api/client';
import { describeRef, FilterBar, useFilters, type Snapshot } from './copilotShared';

interface Plan {
  resumo: string;
  alertas_dados: string[];
  acoes: {
    id: string; prioridade: 'CRITICA' | 'ALTA' | 'MEDIA' | 'BAIXA'; tipo: string; titulo: string;
    justificativa: string; evidencias: string[]; passos: string[]; responsavel: string;
    prazo_horas: number;
  }[];
}
interface Summary { id: number; status: 'SUCESSO' | 'ERRO'; model_id: string; created_at: string }
interface Report extends Summary { plan: Plan | null; snapshot: Snapshot }

const COLOR = {
  CRITICA: 'border-red-600', ALTA: 'border-orange-500',
  MEDIA: 'border-yellow-500', BAIXA: 'border-slate-400',
};
const when = (iso: string) => new Date(iso).toLocaleString('pt-BR');

export default function Copiloto() {
  const state = useFilters();
  const { warehouseId, horizon } = state.filters;
  const [history, setHistory] = useState<Summary[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadHistory = useCallback(() => {
    if (warehouseId === null) return Promise.resolve();
    return api<Summary[]>(`/copilot/reports?warehouse_id=${warehouseId}`)
      .then(setHistory)
      .catch((e: Error) => setError(e.message));
  }, [warehouseId]);

  useEffect(() => {
    setReport(null);
    setError('');
    void loadHistory();
  }, [loadHistory]);

  const open = (id: number) => api<Report>(`/copilot/reports/${id}`)
    .then((r) => { setReport(r); setError(''); })
    .catch((e: Error) => setError(e.message));

  const generate = async () => {
    setBusy(true);
    setError('');
    setReport(null);
    try {
      const created = await api<{ id: number }>(
        '/copilot/reports', { warehouse_id: warehouseId, horizon_days: horizon });
      await open(created.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      await loadHistory();
      setBusy(false);
    }
  };

  return (
    <div>
      <h1 className="mb-1 text-xl font-bold">Copiloto de prevenção de perdas</h1>
      <p className="mb-3 text-sm">O plano é uma recomendação. Nada é executado automaticamente.</p>
      <FilterBar state={state} disabled={busy}>
        <button data-testid="copilot-generate" disabled={busy || warehouseId === null}
          className="rounded bg-slate-800 px-4 py-2 text-white disabled:opacity-50"
          onClick={() => void generate()}>
          {busy ? 'A gerar plano…' : 'Gerar plano'}
        </button>
      </FilterBar>
      {error && <p role="alert" data-testid="copilot-error" className="mt-3 text-red-700">{error}</p>}

      {report?.plan && (
        <section data-testid="copilot-plan" className="mt-5">
          <p className="text-sm">Gerado em {when(report.created_at)} por {report.model_id}</p>
          <p className="my-2">{report.plan.resumo}</p>
          {report.plan.alertas_dados.map((a) => <p key={a} className="text-sm">Atenção: {a}</p>)}
          {report.plan.acoes.length === 0 && <p>Nenhuma ação sugerida.</p>}
          {report.plan.acoes.map((a) => (
            <article key={a.id} data-testid="copilot-action" className={`mt-3 border-l-4 pl-3 ${COLOR[a.prioridade]}`}>
              <h2 className="font-semibold">{a.titulo}</h2>
              <p className="text-sm">
                Prioridade {a.prioridade.toLowerCase()}, {a.responsavel.toLowerCase()}, prazo de {a.prazo_horas} h
              </p>
              <p>{a.justificativa}</p>
              <ol className="ml-5 list-decimal">{a.passos.map((p, i) => <li key={i}>{p}</li>)}</ol>
              <p className="text-sm">
                Evidências: {a.evidencias.map((ref) => describeRef(report.snapshot, ref)).join('; ')}
              </p>
            </article>
          ))}
        </section>
      )}
      {report && !report.plan && <p className="mt-5">Esta geração falhou e não tem plano.</p>}

      {history.length > 0 && (
        <section className="mt-8">
          <h2 className="font-semibold">Histórico</h2>
          <ul>
            {history.map((h) => (
              <li key={h.id}>
                <button data-testid={`copilot-report-${h.id}`} className="py-1 underline" disabled={busy}
                  onClick={() => void open(h.id)}>
                  {when(h.created_at)}{h.status === 'ERRO' ? ' (falhou)' : ''}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
