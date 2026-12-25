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
  CRITICA: 'border-l-red-600', ALTA: 'border-l-amber-600',
  MEDIA: 'border-l-amber-300', BAIXA: 'border-l-slate-400',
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
    <div className="card">
      <h1 className="page-title mb-1">Copiloto de prevenção de perdas</h1>
      <p className="mb-3 text-sm text-slate-600">O plano é uma recomendação. Nada é executado automaticamente.</p>
      <FilterBar state={state} disabled={busy}>
        <button data-testid="copilot-generate" disabled={busy || warehouseId === null}
          
          onClick={() => void generate()}>
          {busy ? 'A gerar plano…' : 'Gerar plano'}
        </button>
      </FilterBar>
      {error && <p role="alert" data-testid="copilot-error" className="alert-error mt-3">{error}</p>}

      {report?.plan && (
        <section data-testid="copilot-plan" className="mt-5">
          <p className="text-sm text-slate-500">Gerado em {when(report.created_at)} por {report.model_id}</p>
          <p className="panel my-3">{report.plan.resumo}</p>
          {report.plan.alertas_dados.map((a) => <p key={a} className="alert-warning mt-2">Atenção: {a}</p>)}
          {report.plan.acoes.length === 0 && <p className="empty mt-3">Nenhuma ação sugerida.</p>}
          {report.plan.acoes.map((a) => (
            <article key={a.id} data-testid="copilot-action" className={`panel mt-3 border-l-4 ${COLOR[a.prioridade]}`}>
              <h2 className="section-title">{a.titulo}</h2>
              <p className="mb-2 text-sm text-slate-600 tabular-nums">
                Prioridade {a.prioridade.toLowerCase()}, {a.responsavel.toLowerCase()}, prazo de {a.prazo_horas} h
              </p>
              <p>{a.justificativa}</p>
              <ol className="my-2 ml-5 list-decimal space-y-1">{a.passos.map((p, i) => <li key={i}>{p}</li>)}</ol>
              <p className="border-t border-slate-200 pt-2 text-sm text-slate-600">
                Evidências: {a.evidencias.map((ref) => describeRef(report.snapshot, ref)).join('; ')}
              </p>
            </article>
          ))}
        </section>
      )}
      {report && !report.plan && <p className="alert-error mt-5">Esta geração falhou e não tem plano.</p>}

      {history.length > 0 && (
        <section className="mt-8">
          <h2 className="section-title mb-2">Histórico</h2>
          <ul className="panel">
            {history.map((h) => (
              <li key={h.id}>
                <button data-testid={`copilot-report-${h.id}`} className="bg-transparent px-0 py-2 text-slate-800 underline tabular-nums hover:not-disabled:bg-transparent hover:not-disabled:text-slate-600" disabled={busy}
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
