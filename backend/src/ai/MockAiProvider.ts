import type { Plan, PlanAction } from '../modules/copilot/schema.js';
import type { Snapshot } from '../modules/copilot/snapshot.js';
import type { AiCopilotProvider } from './AiProvider.js';

const RANK = { CRITICA: 0, ALTA: 1, MEDIA: 2, BAIXA: 3 } as const;
const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1)}…`);
type Draft = Omit<PlanAction, 'id'>;

/** Gera o plano por regras fixas: o mesmo snapshot produz sempre a mesma saída. */
export class MockAiProvider implements AiCopilotProvider {
  readonly name = 'mock' as const;
  readonly modelId = 'mock-v1';

  async generatePlan(snapshot: Snapshot): Promise<Plan> {
    const drafts: Draft[] = [];
    const alerts: string[] = [];

    for (const l of snapshot.expiring_lots) {
      const base = { evidencias: [l.ref], responsavel: 'GERENTE' as const };
      const stock = `${l.quantity_base} ${l.base_uom} em ${l.location}`;
      if (l.days_to_expiry < 0) {
        drafts.push({ ...base, prioridade: 'CRITICA', tipo: 'DESCARTE', prazo_horas: 12,
          titulo: clip(`Descartar o lote ${l.lot}: ${l.product}`, 120),
          justificativa: `Vencido em ${l.expiry_date}; ${stock}.`,
          passos: ['Segregar o saldo vencido', 'Registrar a perda por vencimento'] });
      } else if (l.lot_status === 'BLOQUEADO') {
        alerts.push(`O lote ${l.lot} está bloqueado e vence em ${l.days_to_expiry} dias.`);
      } else {
        const urgent = l.days_to_expiry <= 5;
        const soon = l.days_to_expiry <= 7;
        drafts.push({ ...base, tipo: 'REBAIXA_PRECO',
          prioridade: urgent ? 'CRITICA' : soon ? 'ALTA' : 'MEDIA',
          prazo_horas: urgent ? 12 : soon ? 24 : 72,
          titulo: clip(`Acelerar o giro do lote ${l.lot}: ${l.product}`, 120),
          justificativa: `Vence em ${l.days_to_expiry} dias; ${stock}.`,
          passos: ['Aprovar a rebaixa de preço', 'Priorizar este saldo no piso de venda'] });
      }
    }
    for (const r of snapshot.floor_ruptures) {
      drafts.push({ evidencias: [r.ref], responsavel: 'OPERADOR', tipo: 'RESSUPRIMENTO',
        prioridade: r.floor_qty === 0 ? 'CRITICA' : 'ALTA', prazo_horas: 4,
        titulo: clip(`Ressuprir ${r.location}: ${r.product}`, 120),
        justificativa: `Piso com ${r.floor_qty} ${r.base_uom} (mínimo ${r.min_qty}); `
          + `aéreo com ${r.aerial_qty}.`,
        passos: ['Gerar a tarefa de ressuprimento', 'Executar seguindo o FEFO'] });
    }
    for (const d of snapshot.supplier_divergences) {
      drafts.push({ evidencias: [d.ref], responsavel: 'COMPRAS', tipo: 'COBRAR_FORNECEDOR',
        prioridade: 'MEDIA', prazo_horas: 72,
        titulo: clip(`Cobrar ${d.supplier}`, 120),
        justificativa: clip(
          `${d.type} em ${d.receipts_affected} recebimentos nos últimos ${d.window_days} dias.`, 500),
        passos: ['Reunir os recebimentos afetados', 'Abrir a reclamação com o fornecedor'] });
    }

    // sort é estável: dentro da mesma prioridade vale a ordem de urgência do snapshot
    drafts.sort((a, b) => RANK[a.prioridade] - RANK[b.prioridade]);
    if (drafts.length > 20) alerts.push(`${drafts.length - 20} ações ficaram fora do limite de 20.`);
    const omitted = Object.values(snapshot.omitted).reduce((a, b) => a + b, 0);
    if (omitted > 0) alerts.push(`${omitted} itens menos urgentes ficaram fora da análise.`);

    return {
      schema_version: '1.0',
      resumo: `${snapshot.expiring_lots.length} saldos vencidos ou a vencer, `
        + `${snapshot.floor_ruptures.length} rupturas de piso e `
        + `${snapshot.supplier_divergences.length} recorrências de fornecedor.`,
      acoes: drafts.slice(0, 20).map((d, i) => ({ id: `A${i + 1}`, ...d })),
      alertas_dados: alerts,
    };
  }
}
