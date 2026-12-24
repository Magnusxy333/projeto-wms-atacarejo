import { z } from 'zod';
import type { Snapshot } from './snapshot.js';

const action = z.object({
  id: z.string().min(1),
  prioridade: z.enum(['CRITICA', 'ALTA', 'MEDIA', 'BAIXA']),
  tipo: z.enum(['REBAIXA_PRECO', 'RESSUPRIMENTO', 'BLOQUEIO_LOTE', 'DESCARTE',
    'COBRAR_FORNECEDOR', 'AUDITORIA_CONTAGEM']),
  titulo: z.string().max(120),
  justificativa: z.string().max(500),
  evidencias: z.array(z.string()).min(1),
  passos: z.array(z.string()).min(1).max(6),
  responsavel: z.enum(['GERENTE', 'OPERADOR', 'CONFERENTE', 'COMPRAS']),
  prazo_horas: z.number().int().min(1).max(360),
}).strict();

export const planSchema = z.object({
  schema_version: z.literal('1.0'),
  resumo: z.string().max(600),
  acoes: z.array(action).max(20),
  alertas_dados: z.array(z.string()),
}).strict();

export type Plan = z.infer<typeof planSchema>;
export type PlanAction = Plan['acoes'][number];

export type Validation = { ok: true; plan: Plan } | { ok: false; error: string };

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Procura no texto livre referências que não vieram do snapshot.
 * É uma heurística: reconhece EXP/RUP/SUP-n, "lote X", "SKU X" e códigos de endereço.
 * Nome de produto inventado em texto corrido não é detectado.
 */
function unknownMentions(text: string, snapshot: Snapshot, refs: Set<string>): string[] {
  const known = [
    ...refs,
    ...snapshot.expiring_lots.flatMap((l) => [l.sku, l.product, l.lot, l.location]),
    ...snapshot.floor_ruptures.flatMap((r) => [r.sku, r.product, r.location]),
    ...snapshot.supplier_divergences.map((d) => d.supplier),
  ].filter(Boolean).sort((a, b) => b.length - a.length);

  // apaga os valores conhecidos (só quando aparecem inteiros) e examina o que sobrou
  let rest = text;
  for (const value of known) {
    rest = rest.replace(
      new RegExp(`(?<![\\p{L}\\p{N}-])${escape(value)}(?![\\p{L}\\p{N}]|-[\\p{L}\\p{N}])`, 'giu'), ' § ');
  }

  const found: string[] = [];
  found.push(...(rest.match(/\b(?:EXP|RUP|SUP)-\d+\b/gi) ?? []));
  const labelled = /\b(?:lotes?|sku)\s*[:#]?\s+([A-Za-z0-9][A-Za-z0-9._/-]*)/gi;
  for (const match of rest.matchAll(labelled)) {
    const code = match[1]!.replace(/[._/-]+$/, '');
    if (/\d/.test(code)) found.push(code);
  }
  for (const token of rest.match(/\b[A-Z0-9]+(?:-[A-Z0-9]+){2,}\b/g) ?? []) {
    if (/[A-Z]/.test(token) && /\d/.test(token)) found.push(token);
  }
  return [...new Set(found)];
}

/** Valida formato e referências. Nada que falhe aqui chega ao usuário. */
export function validatePlan(raw: unknown, snapshot: Snapshot): Validation {
  const parsed = planSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 5)
      .map((i) => `${i.path.join('.') || '(raiz)'}: ${i.message}`).join('; ');
    return { ok: false, error: `Formato inválido: ${issues}` };
  }
  const plan = parsed.data;
  const refs = new Set([
    ...snapshot.expiring_lots, ...snapshot.floor_ruptures, ...snapshot.supplier_divergences,
  ].map((item) => item.ref));

  const missing = plan.acoes.flatMap((a) => a.evidencias).filter((ref) => !refs.has(ref));
  if (missing.length) {
    return { ok: false, error: `Referências inexistentes: ${[...new Set(missing)].join(', ')}` };
  }
  if (new Set(plan.acoes.map((a) => a.id)).size !== plan.acoes.length) {
    return { ok: false, error: 'Formato inválido: id de ação repetido' };
  }
  const texts = [plan.resumo, ...plan.alertas_dados,
    ...plan.acoes.flatMap((a) => [a.titulo, a.justificativa, ...a.passos])];
  const invented = [...new Set(texts.flatMap((t) => unknownMentions(t, snapshot, refs)))];
  if (invented.length) {
    return { ok: false, error: `Referências inexistentes no texto: ${invented.join(', ')}` };
  }
  return { ok: true, plan };
}
