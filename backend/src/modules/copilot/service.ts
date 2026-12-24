import type pg from 'pg';
import type { AiCopilotProvider } from '../../ai/AiProvider.js';
import { tx } from '../../http/context.js';
import { AppError } from '../../http/errors.js';
import { PROMPT_VERSION } from './prompt.js';
import * as repo from './repository.js';
import { validatePlan } from './schema.js';
import { assembleSnapshot, type Snapshot } from './snapshot.js';

const ATTEMPTS = 2;
/** Teto das duas tentativas somadas, abaixo dos 60 s padrão do proxy do Nginx. */
const TOTAL_BUDGET_MS = 55_000;

export const warehouses = (pool: pg.Pool) => tx(pool, (c) => repo.listWarehouses(c));

export const snapshot = (pool: pg.Pool, warehouseId: number, horizonDays: 7 | 15): Promise<Snapshot> =>
  tx(pool, async (c) => {
    if (!(await repo.warehouseExists(c, warehouseId))) {
      throw new AppError(422, 'INVALID_MASTER_DATA', 'Depósito inexistente');
    }
    const data = await repo.snapshotData(c, warehouseId, horizonDays);
    return assembleSnapshot(warehouseId, horizonDays, data);
  });

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`IA não respondeu em ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Uma nova tentativa só para resposta inválida; falha ou demora do provedor encerra. */
export async function requestPlan(provider: AiCopilotProvider, input: Snapshot, timeoutMs: number) {
  const started = Date.now();
  let error = 'Sem resposta';
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    const remaining = Math.min(timeoutMs, TOTAL_BUDGET_MS - (Date.now() - started));
    if (remaining <= 0) break;
    let raw: unknown;
    try {
      // cópia: o provedor não pode alterar o snapshot que valida e é gravado
      raw = await withTimeout(provider.generatePlan(structuredClone(input)), remaining);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
      break;
    }
    const result = validatePlan(raw, input);
    if (result.ok) return { plan: result.plan, error: null, latencyMs: Date.now() - started };
    error = result.error;
  }
  return { plan: null, error: error.slice(0, 1000), latencyMs: Date.now() - started };
}

export async function generate(
  pool: pg.Pool, provider: AiCopilotProvider, timeoutMs: number, userId: number,
  input: { warehouse_id: number; horizon_days: 7 | 15 },
) {
  const data = await snapshot(pool, input.warehouse_id, input.horizon_days);
  // a chamada à IA fica fora de qualquer transação
  const { plan, error, latencyMs } = await requestPlan(provider, data, timeoutMs);
  const saved = await tx(pool, (c) => repo.insertReport(c, {
    warehouseId: input.warehouse_id, userId, horizonDays: input.horizon_days,
    provider: provider.name, modelId: provider.modelId, promptVersion: PROMPT_VERSION,
    snapshot: data, plan, error, latencyMs,
  }));
  if (!plan) {
    throw new AppError(502, 'AI_UNAVAILABLE', 'A IA não gerou um plano válido. Tente novamente.',
      { report_id: saved.id });
  }
  return {
    id: saved.id, status: 'SUCESSO' as const, provider: provider.name,
    model_id: provider.modelId, created_at: saved.createdAt, plan,
  };
}

export const list = (pool: pg.Pool, f: Parameters<typeof repo.listReports>[1]) =>
  tx(pool, (c) => repo.listReports(c, f));

export async function get(pool: pg.Pool, id: number) {
  const report = await tx(pool, (c) => repo.findReport(c, id));
  if (!report) throw new AppError(404, 'NOT_FOUND', 'Relatório não encontrado');
  return report;
}
