import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { authorize } from '../../http/auth.js';
import { idempotencyKey } from '../../http/idempotency.js';
import * as service from './service.js';

const id = z.coerce.number().int().positive().safe();
const qty = z.number().int().positive().safe();
const bodyId = z.number().int().positive().safe();
const reason = z.string().trim().min(3).max(300);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const movementType = z.enum(['RECEBIMENTO', 'ARMAZENAGEM', 'RESSUPRIMENTO', 'TRANSFERENCIA',
  'SAIDA_VENDA', 'AJUSTE_POSITIVO', 'AJUSTE_NEGATIVO', 'PERDA_VENCIMENTO', 'PERDA_AVARIA', 'ESTORNO']);

const balancesQuery = z.object({
  warehouse_id: id.optional(), product_id: id.optional(), sku: z.string().optional(),
  location_code: z.string().optional(),
  location_role: z.enum(['ARMAZENAGEM', 'STAGING', 'QUARENTENA']).optional(),
  q: z.string().trim().max(100).optional(),
  zone: z.enum(['SECO', 'RESFRIADO', 'CONGELADO', 'HORTIFRUTI', 'QUIMICOS']).optional(),
  level_type: z.enum(['PISO_PICKING', 'AEREO_PULMAO']).optional(),
  status: z.enum(['LIBERADO', 'BLOQUEADO']).optional(),
  expiring_days: z.coerce.number().int().min(1).max(3650).optional(),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  // 500 porque a tela de Armazenagem carrega o staging inteiro de uma vez
  limit: z.coerce.number().int().min(1).max(500).default(50),
  offset: z.coerce.number().int().min(0).optional(),
});
const ledgerQuery = z.object({
  product_id: id.optional(), sku: z.string().optional(), movement_type: movementType.optional(),
  from: date.optional(), to: date.optional(), before_id: id.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
const moveBody = z.object({
  lot_id: bodyId, from_location_id: bodyId, to_location_code: z.string().min(1), quantity_base: qty,
}).strict();
const issueBody = z.object({
  warehouse_id: bodyId, product_id: bodyId, quantity_base: qty,
  level_type: z.enum(['PISO_PICKING', 'AEREO_PULMAO']).default('PISO_PICKING'),
}).strict();
const adjustBody = z.object({
  lot_id: bodyId, location_id: bodyId, reason,
  quantity_base: z.number().int().safe().refine((n) => n !== 0, 'Quantidade não pode ser zero'),
}).strict();
const lossBody = z.object({
  lot_id: bodyId, location_id: bodyId, quantity_base: qty, reason,
  type: z.enum(['VENCIMENTO', 'AVARIA']),
}).strict();
const reversalBody = z.object({ movement_id: z.string().uuid(), reason }).strict();
const lotBody = z.object({ status: z.enum(['LIBERADO', 'BLOQUEADO']) }).strict();
const params = z.object({ id });

export function stockRoutes(app: FastifyInstance, pool: pg.Pool) {
  const operator = { preHandler: authorize('OPERADOR') };
  const manager = { preHandler: authorize('GERENTE') };

  app.get('/stock/balances', { preHandler: authorize() },
    (req) => service.getBalances(pool, balancesQuery.parse(req.query)));
  app.get('/stock/ledger', manager, (req) => service.getLedger(pool, ledgerQuery.parse(req.query)));

  app.post('/stock/putaway', operator, async (req, reply) => {
    const ctx = { user: req.user, key: idempotencyKey(req) };
    return reply.status(201).send(await service.putaway(pool, ctx, moveBody.parse(req.body)));
  });
  app.post('/stock/transfers', operator, async (req, reply) => {
    const ctx = { user: req.user, key: idempotencyKey(req) };
    return reply.status(201).send(await service.transfer(pool, ctx, moveBody.parse(req.body)));
  });
  app.post('/stock/issues', operator, async (req, reply) => {
    const ctx = { user: req.user, key: idempotencyKey(req) };
    return reply.status(201).send(await service.issue(pool, ctx, issueBody.parse(req.body)));
  });
  app.post('/stock/adjustments', manager, async (req, reply) => {
    const ctx = { user: req.user, key: idempotencyKey(req) };
    return reply.status(201).send(await service.adjust(pool, ctx, adjustBody.parse(req.body)));
  });
  app.post('/stock/losses', manager, async (req, reply) => {
    const ctx = { user: req.user, key: idempotencyKey(req) };
    return reply.status(201).send(await service.loss(pool, ctx, lossBody.parse(req.body)));
  });
  app.post('/stock/reversals', manager, async (req, reply) => {
    const ctx = { user: req.user, key: idempotencyKey(req) };
    return reply.status(201).send(await service.reverse(pool, ctx, reversalBody.parse(req.body)));
  });
  app.patch('/lots/:id/status', manager, (req) =>
    service.changeLotStatus(pool, params.parse(req.params).id, lotBody.parse(req.body).status));
}
