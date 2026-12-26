import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { allocateFefo, isUsable } from '../../domain/fefo.js';
import type { Claims } from '../../http/auth.js';
import { tx } from '../../http/context.js';
import { AppError } from '../../http/errors.js';
import { runIdempotent } from '../../http/idempotency.js';
import * as repo from './balances.repository.js';
import { insertEntry } from './ledger.repository.js';

/** Deadlock (40P01) e falha de serialização (40001): repete até 3 vezes. */
export async function retryTx<T>(pool: pg.Pool, work: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await tx(pool, work);
    } catch (error) {
      const { code } = error as { code?: string };
      if (attempt >= 3 || (code !== '40P01' && code !== '40001')) throw error;
    }
  }
}

export interface Request { user: Claims; key: string }

export function idempotentMovement<T extends object>(
  pool: pg.Pool, { user, key }: Request, endpoint: string, payload: unknown, status: number,
  work: (c: pg.PoolClient) => Promise<T>,
): Promise<T> {
  return retryTx(pool, (client) =>
    runIdempotent(client, { userId: user.userId, key, endpoint, payload, status }, () => work(client)));
}

const invalid = (message: string) => new AppError(422, 'INVALID_MASTER_DATA', message);
const insufficient = () => new AppError(409, 'INSUFFICIENT_STOCK', 'Saldo insuficiente');

async function requireBalance(client: pg.PoolClient, locationId: number, lotId: number, qty: number) {
  const balance = await repo.lockBalance(client, locationId, lotId);
  if (!balance || balance.quantity_base < qty) throw insufficient();
  return balance;
}

export interface MoveInput {
  lot_id: number; from_location_id: number; to_location_code: string; quantity_base: number;
}

async function move(
  client: pg.PoolClient, user: Claims, type: 'ARMAZENAGEM' | 'TRANSFERENCIA', input: MoveInput,
) {
  const target = await repo.findLocationByCode(client, input.to_location_code);
  if (!target || !target.active) throw invalid('Endereço de destino inexistente ou inativo');
  // trava origem e destino sempre na mesma ordem: transferências cruzadas não entram em deadlock
  let source: repo.BalanceView | null = null;
  for (const locationId of [input.from_location_id, target.id].sort((a, b) => a - b)) {
    const balance = await repo.lockBalance(client, locationId, input.lot_id);
    if (locationId === input.from_location_id) source = balance;
  }
  if (!source || source.quantity_base < input.quantity_base) throw insufficient();
  if (target.id === source.location_id) throw invalid('Origem e destino são iguais');
  if (target.warehouseId !== source.warehouse_id) throw invalid('Destino pertence a outro depósito');
  if (target.zoneType !== source.storage_zone) {
    throw new AppError(422, 'SEGREGATION_VIOLATION',
      `Produto de ${source.storage_zone} não pode ir para zona ${target.zoneType}`);
  }
  if (type === 'ARMAZENAGEM') {
    if (source.location_role !== 'STAGING') throw invalid('Armazenagem parte do staging');
    if (target.role !== 'ARMAZENAGEM') throw invalid('Destino deve ser um endereço de armazenagem');
  } else {
    if (source.location_role === 'STAGING') throw invalid('Use a armazenagem para sair do staging');
    if (target.role === 'STAGING') throw invalid('Não se transfere para o staging');
    if (source.location_role === 'QUARENTENA' && user.role === 'OPERADOR') {
      throw new AppError(403, 'FORBIDDEN', 'Só o gerente retira da quarentena');
    }
  }
  const usable = isUsable({ expiryDate: source.expiry_date, lotStatus: source.lot_status },
    await repo.today(client));
  if (!usable && target.role === 'ARMAZENAGEM' && target.levelType === 'PISO_PICKING') {
    throw new AppError(422, 'LOT_EXPIRED_OR_BLOCKED', 'Lote vencido ou bloqueado não vai para o piso');
  }

  const movementId = randomUUID();
  const base = {
    movementId, movementType: type, productId: source.product_id, lotId: source.lot_id,
    userId: user.userId,
  };
  await insertEntry(client, { ...base, locationId: source.location_id, quantityBase: -input.quantity_base });
  await insertEntry(client, { ...base, locationId: target.id, quantityBase: input.quantity_base });
  return { movement_id: movementId };
}

export const putaway = (pool: pg.Pool, req: Request, input: MoveInput) =>
  idempotentMovement(pool, req, 'stock:putaway', input, 201,
    (c) => move(c, req.user, 'ARMAZENAGEM', input));

export const transfer = (pool: pg.Pool, req: Request, input: MoveInput) =>
  idempotentMovement(pool, req, 'stock:transfer', input, 201,
    (c) => move(c, req.user, 'TRANSFERENCIA', input));

export interface IssueInput {
  warehouse_id: number; product_id: number; quantity_base: number; level_type: repo.LevelType;
}

export const issue = (pool: pg.Pool, req: Request, input: IssueInput) =>
  idempotentMovement(pool, req, 'stock:issue', input, 201, async (client) => {
    const locked = await repo.lockFefo(client, input.product_id, input.level_type);
    const { allocations, missing } = allocateFefo(
      locked.filter((b) => b.warehouseId === input.warehouse_id), input.quantity_base,
      await repo.today(client));
    if (missing > 0) throw insufficient();
    const movementId = randomUUID();
    for (const a of allocations) {
      await insertEntry(client, {
        movementId, movementType: 'SAIDA_VENDA', productId: input.product_id, lotId: a.balance.lotId,
        locationId: a.balance.locationId, quantityBase: -a.quantityBase, userId: req.user.userId,
      });
    }
    return {
      movement_id: movementId,
      allocations: allocations.map((a) => ({
        lot_id: a.balance.lotId, location_id: a.balance.locationId, quantity_base: a.quantityBase,
      })),
    };
  });

export interface AdjustInput { lot_id: number; location_id: number; quantity_base: number; reason: string }

export const adjust = (pool: pg.Pool, req: Request, input: AdjustInput) =>
  idempotentMovement(pool, req, 'stock:adjustment', input, 201, async (client) => {
    let productId: number;
    if (input.quantity_base < 0) {
      productId = (await requireBalance(client, input.location_id, input.lot_id, -input.quantity_base))
        .product_id;
    } else {
      const { rows } = await client.query('SELECT product_id FROM lots WHERE id = $1', [input.lot_id]);
      if (!rows[0]) throw invalid('Lote inexistente');
      productId = repo.num(rows[0].product_id);
    }
    const movementId = randomUUID();
    await insertEntry(client, {
      movementId, movementType: input.quantity_base > 0 ? 'AJUSTE_POSITIVO' : 'AJUSTE_NEGATIVO',
      productId, lotId: input.lot_id, locationId: input.location_id,
      quantityBase: input.quantity_base, reason: input.reason, userId: req.user.userId,
    });
    return { movement_id: movementId };
  });

export interface LossInput extends AdjustInput { type: 'VENCIMENTO' | 'AVARIA' }

export const loss = (pool: pg.Pool, req: Request, input: LossInput) =>
  idempotentMovement(pool, req, 'stock:loss', input, 201, async (client) => {
    const balance = await requireBalance(client, input.location_id, input.lot_id, input.quantity_base);
    if (input.type === 'VENCIMENTO'
      && (balance.expiry_date === null || balance.expiry_date >= await repo.today(client))) {
      throw invalid('O lote ainda não venceu');
    }
    const movementId = randomUUID();
    await insertEntry(client, {
      movementId, movementType: input.type === 'VENCIMENTO' ? 'PERDA_VENCIMENTO' : 'PERDA_AVARIA',
      productId: balance.product_id, lotId: input.lot_id, locationId: input.location_id,
      quantityBase: -input.quantity_base, reason: input.reason, userId: req.user.userId,
    });
    return { movement_id: movementId };
  });

export interface ReversalInput { movement_id: string; reason: string }

/** Estorna o movimento inteiro, para que as duas pontas continuem fechando. */
export const reverse = (pool: pg.Pool, req: Request, input: ReversalInput) =>
  idempotentMovement(pool, req, 'stock:reversal', input, 201, async (client) => {
    const lines = await repo.movementLines(client, input.movement_id);
    if (lines.length === 0) throw new AppError(404, 'NOT_FOUND', 'Movimento não encontrado');
    if (lines.some((l) => l.movementType === 'ESTORNO')) throw invalid('Um estorno não pode ser estornado');
    if (lines.some((l) => l.reversed)) throw new AppError(409, 'CONFLICT', 'Movimento já estornado');
    // primeiro as baixas (lançamentos originalmente positivos)
    lines.sort((a, b) => b.quantityBase - a.quantityBase || a.locationId - b.locationId || a.lotId - b.lotId);
    const movementId = randomUUID();
    for (const l of lines) {
      await insertEntry(client, {
        movementId, movementType: 'ESTORNO', productId: l.productId, lotId: l.lotId,
        locationId: l.locationId, quantityBase: -l.quantityBase, reversedLedgerId: l.id,
        referenceType: 'ledger', referenceId: l.id, reason: input.reason, userId: req.user.userId,
      });
    }
    return { movement_id: movementId };
  });

export const getBalances = (pool: pg.Pool, filters: repo.BalanceFilters) =>
  tx(pool, async (c) => {
    const today = await repo.today(c);
    const items = await repo.listBalances(c, filters);
    const total = await repo.countBalances(c, filters);
    const { limit, offset } = filters;
    const page = offset === undefined ? filters.page : Math.floor(offset / limit) + 1;
    return { today, items, total, page, limit, total_pages: Math.ceil(total / limit) };
  });

export const getLedger = (pool: pg.Pool, filters: repo.LedgerFilters) =>
  tx(pool, async (c) => {
    const items = await repo.listLedger(c, filters);
    return { items, next_before_id: items.length === filters.limit ? items[items.length - 1]!.id : null };
  });

export const changeLotStatus = (pool: pg.Pool, id: number, status: 'LIBERADO' | 'BLOQUEADO') =>
  tx(pool, async (c) => {
    if (!(await repo.setLotStatus(c, id, status))) throw new AppError(404, 'NOT_FOUND', 'Lote não encontrado');
    return { id, status };
  });
