import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { planReplenishment, usableInFefoOrder } from '../../domain/fefo.js';
import type { Claims } from '../../http/auth.js';
import { tx } from '../../http/context.js';
import { AppError } from '../../http/errors.js';
import { lockFefo, today } from '../stock/balances.repository.js';
import { insertEntry } from '../stock/ledger.repository.js';
import { idempotentMovement, retryTx, type Request } from '../stock/service.js';
import * as repo from './repository.js';

export const generate = (pool: pg.Pool, user: Claims, warehouseId: number) =>
  retryTx(pool, async (client) => {
    let created = 0;
    let cancelled = 0;
    const date = await today(client);
    for (const r of await repo.ruptures(client, warehouseId)) {
      // tarefa antes dos saldos: mesma ordem de travas da execução
      const open = await repo.openTask(client, r.productId, r.locationId);
      const aerial = (await lockFefo(client, r.productId, 'AEREO_PULMAO'))
        .filter((b) => b.warehouseId === warehouseId);
      const plan = planReplenishment(aerial, r.floorQty, r.maxQty, date);
      if (!plan) continue;
      if (open) {
        const current = open.lot_id === plan.source.lotId
          && open.from_location_id === plan.source.locationId && open.quantity_base === plan.quantityBase;
        if (current || open.status !== 'PENDENTE') continue;
        await repo.cancelTask(client, open.id);
        cancelled++;
      }
      const inserted = await repo.insertTask(client, {
        product_id: r.productId, lot_id: plan.source.lotId, from_location_id: plan.source.locationId,
        to_location_id: r.locationId, quantity_base: plan.quantityBase,
      }, user.userId);
      if (inserted) created++;
    }
    return { created, cancelled };
  });

const outdated = (message: string) => new AppError(409, 'TASK_OUTDATED', message);

export const execute = (pool: pg.Pool, req: Request, id: number) =>
  idempotentMovement(pool, req, `replenishment:execute:${id}`, {}, 200, async (client) => {
    const task = await repo.findTask(client, id);
    if (!task) throw new AppError(404, 'NOT_FOUND', 'Tarefa não encontrada');
    if (task.status !== 'PENDENTE') throw new AppError(409, 'INVALID_TASK_STATUS', 'Tarefa já encerrada');

    const aerial = await lockFefo(client, task.product_id, 'AEREO_PULMAO');
    const floor = await lockFefo(client, task.product_id, 'PISO_PICKING');
    const { rows } = await client.query(
      'SELECT warehouse_id FROM v_location WHERE location_id = $1', [task.to_location_id]);
    const warehouseId = Number(rows[0]?.warehouse_id);
    const date = await today(client);

    const first = usableInFefoOrder(aerial.filter((b) => b.warehouseId === warehouseId), date)[0];
    if (!first || first.lotId !== task.lot_id || first.locationId !== task.from_location_id
      || first.quantityBase < task.quantity_base) {
      throw outdated('O FEFO mudou; peça ao gerente para gerar as tarefas novamente');
    }
    const max = await repo.slotMax(client, task.product_id, task.to_location_id);
    const inSlot = usableInFefoOrder(floor.filter((b) => b.locationId === task.to_location_id), date)
      .reduce((sum, b) => sum + b.quantityBase, 0);
    if (max === null || inSlot + task.quantity_base > max) {
      throw outdated('O piso já não comporta a tarefa; gere as tarefas novamente');
    }

    const movementId = randomUUID();
    const base = {
      movementId, movementType: 'RESSUPRIMENTO' as const, productId: task.product_id, lotId: task.lot_id,
      referenceType: 'replenishment_task', referenceId: id, userId: req.user.userId,
    };
    await insertEntry(client, { ...base, locationId: task.from_location_id, quantityBase: -task.quantity_base });
    await insertEntry(client, { ...base, locationId: task.to_location_id, quantityBase: task.quantity_base });
    await repo.completeTask(client, id, movementId, req.user.userId);
    return { id, status: 'CONCLUIDA', movement_id: movementId };
  });

export const cancel = (pool: pg.Pool, id: number) =>
  retryTx(pool, async (client) => {
    const task = await repo.findTask(client, id);
    if (!task) throw new AppError(404, 'NOT_FOUND', 'Tarefa não encontrada');
    if (task.status === 'CONCLUIDA' || task.status === 'CANCELADA') {
      throw new AppError(409, 'INVALID_TASK_STATUS', 'Tarefa já encerrada');
    }
    await repo.cancelTask(client, id);
    return { id, status: 'CANCELADA' };
  });

export const list = (pool: pg.Pool, status: repo.Task['status'], warehouseId?: number) =>
  tx(pool, (c) => repo.listTasks(c, status, warehouseId));
