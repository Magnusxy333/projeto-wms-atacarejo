import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { compareReceipt, planEntries, type ResolvedDivergence } from '../../domain/receiptComparison.js';
import { tx, type Actor } from '../../http/context.js';
import { AppError } from '../../http/errors.js';
import { runIdempotent } from '../../http/idempotency.js';
import { insertEntry } from '../stock/ledger.repository.js';
import * as repo from './repository.js';

export interface CountInput {
  code: string; uom?: string; quantity: number; lot_code: string;
  manufacture_date?: string; expiry_date?: string; damaged: boolean;
}

const invalid = (message: string) => new AppError(422, 'INVALID_MASTER_DATA', message);
const wrongState = () => new AppError(409, 'INVALID_RECEIPT_STATUS', 'Operação não permitida no estado atual');
const OPEN = ['AGUARDANDO_CONFERENCIA', 'EM_CONFERENCIA'];
const REVIEW = ['CONFERIDO', 'COM_DIVERGENCIA'];

async function load(client: pg.PoolClient, id: number, lock = false) {
  const receipt = await repo.findReceipt(client, id, lock);
  if (!receipt) throw new AppError(404, 'NOT_FOUND', 'Recebimento não encontrado');
  return receipt;
}

export const openReceipt = (pool: pg.Pool, invoiceId: number, warehouseId: number) =>
  tx(pool, (c) => repo.insertReceipt(c, invoiceId, warehouseId));

export const listReceipts = (pool: pg.Pool, actor: Actor) =>
  tx(pool, (c) => (actor.role === 'CONFERENTE' ? repo.listBlind(c) : repo.listForManager(c)));

export function getReceipt(pool: pg.Pool, actor: Actor, id: number) {
  return tx(pool, async (client) => {
    const r = await load(client, id);
    const view = {
      id: r.id, warehouse_id: r.warehouse_id, status: r.status, created_at: r.created_at,
      counts: await repo.listCounts(client, id),
    };
    if (actor.role === 'CONFERENTE') {
      // não revela se a contagem bateu com a nota
      if (!OPEN.includes(r.status)) view.status = 'FINALIZADO';
      return view;
    }
    return { ...view, invoice: await repo.invoiceSummary(client, r.invoice_id) };
  });
}

export function addCount(pool: pg.Pool, actor: Actor, id: number, input: CountInput, key: string) {
  return tx(pool, (client) =>
    runIdempotent(client, { userId: actor.id, key, endpoint: `counts:${id}`, payload: input, status: 201 }, async () => {
      const receipt = await load(client, id, true);
      if (!OPEN.includes(receipt.status)) throw wrongState();

      let product = await repo.findByBarcode(client, input.code);
      if (product && input.uom && input.uom !== product.uom) throw invalid('Unidade difere da do código de barras');
      if (!product) {
        if (!input.uom) {
          throw invalid('Código de barras não encontrado; para SKU, informe a unidade');
        }
        product = await repo.findBySku(client, input.code, input.uom);
      }
      if (!product) throw invalid('Produto não encontrado');
      let factor = product.factor;
      if (product.uom === product.base_uom) {
        await repo.ensureBaseUom(client, product.id, product.uom);
        factor = 1;
      }
      if (!factor) throw invalid('Produto sem conversão para a unidade informada');
      if (!Number.isSafeInteger(input.quantity * factor)) throw invalid('Quantidade acima do limite');
      if (product.controls_expiry && !input.expiry_date) throw invalid('Produto exige data de validade');

      const expiry = input.expiry_date ?? null;
      if (await repo.hasExpiryConflict(client, id, product.id, input.lot_code, expiry)) {
        throw invalid('Validade difere da já registada para este lote; chame o gerente');
      }
      const count = await repo.insertCount(client, [
        id, product.id, product.uom, factor, input.quantity, input.lot_code,
        input.manufacture_date ?? null, expiry, input.damaged, actor.id,
      ]);
      if (receipt.status === 'AGUARDANDO_CONFERENCIA') await repo.setStarted(client, id, actor.id);
      return count;
    }));
}

export function finishReceipt(pool: pg.Pool, actor: Actor, id: number) {
  return tx(pool, async (client) => {
    const receipt = await load(client, id, true);
    if (receipt.status !== 'EM_CONFERENCIA') throw wrongState();
    const counted = await repo.countedLines(client, id);
    if (counted.length === 0) throw invalid('Nenhuma contagem registada');
    const expected = await repo.expectedLines(client, receipt.invoice_id);
    const rules = await repo.productRules(client, [...new Set(counted.map((x) => x.productId))]);
    const divergences = compareReceipt(expected, counted, rules, await repo.today(client));
    for (const d of divergences) await repo.insertDivergence(client, id, d);
    const status = divergences.length ? 'COM_DIVERGENCIA' : 'CONFERIDO';
    await repo.setFinished(client, id, status);
    return { id, status: actor.role === 'CONFERENTE' ? 'FINALIZADO' : status };
  });
}

export const getDivergences = (pool: pg.Pool, id: number) =>
  tx(pool, async (client) => {
    await load(client, id);
    return repo.listDivergences(client, id);
  });

export function resolve(pool: pg.Pool, actor: Actor, id: number, status: 'ACEITA' | 'RECUSADA', note?: string) {
  return tx(pool, async (client) => {
    const receiptId = await repo.divergenceReceiptId(client, id);
    if (!receiptId) throw new AppError(404, 'NOT_FOUND', 'Divergência não encontrada');
    const receipt = await load(client, receiptId, true);
    if (receipt.status !== 'COM_DIVERGENCIA') throw wrongState();
    if (!(await repo.resolveDivergence(client, id, status, actor.id, note ?? null))) {
      throw new AppError(409, 'CONFLICT', 'Divergência já resolvida');
    }
    return { id, status };
  });
}

export function approve(pool: pg.Pool, actor: Actor, id: number, key: string) {
  return tx(pool, (client) =>
    runIdempotent(client, { userId: actor.id, key, endpoint: `approve:${id}`, payload: {}, status: 200 }, async () => {
      const receipt = await load(client, id, true);
      if (!REVIEW.includes(receipt.status)) throw wrongState();
      const divergences = await repo.resolvedDivergences(client, id);
      if (divergences.some((d) => d.status === 'PENDENTE')) {
        throw new AppError(409, 'PENDING_DIVERGENCES', 'Há divergências por resolver');
      }
      const plan = planEntries(await repo.countedLines(client, id), divergences as ResolvedDivergence[]);
      // ordem fixa reduz o risco de deadlock entre aprovações concorrentes
      plan.sort((a, b) => a.productId - b.productId || a.lotCode.localeCompare(b.lotCode)
        || a.destination.localeCompare(b.destination));

      const movementId = randomUUID();
      for (const entry of plan) {
        const lot = await repo.upsertLot(client, entry.productId, receipt.invoice_id, entry.lotCode, entry.expiryDate);
        if (!lot.matches) throw invalid(`Lote ${entry.lotCode} já existe com outra validade`);
        const role = entry.destination;
        const locationId = await repo.findDock(client, receipt.warehouse_id, entry.productId, role);
        if (!locationId) throw invalid(`Não há endereço de ${role} ativo na zona do produto`);
        await insertEntry(client, {
          movementId, movementType: 'RECEBIMENTO', productId: entry.productId, lotId: lot.id,
          locationId, quantityBase: entry.quantityBase, referenceType: 'receipt', referenceId: id,
          userId: actor.id,
        });
      }
      await repo.setApproved(client, id, actor.id);
      return { id, status: 'APROVADO', movement_id: movementId, entries: plan.length };
    }));
}

export function reject(pool: pg.Pool, id: number) {
  return tx(pool, async (client) => {
    const receipt = await load(client, id, true);
    if (receipt.status === 'APROVADO' || receipt.status === 'REJEITADO') throw wrongState();
    await repo.setRejected(client, id);
    return { id, status: 'REJEITADO' };
  });
}