import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { actorOf, allow } from '../../http/context.js';
import { idempotencyKey } from '../../http/idempotency.js';
import * as service from './service.js';

const id = z.coerce.number().int().positive();
const params = z.object({ id });
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v), 'Data inválida');
const openSchema = z.object({ invoice_id: id, warehouse_id: id });
const countSchema = z.object({
  code: z.string().trim().min(1).max(60),
  uom: z.enum(['UN', 'G', 'ML', 'CAIXA_MASTER', 'PALETE']).optional(),
  quantity: z.number().int().positive().max(1_000_000_000),
  lot_code: z.string().trim().min(1).max(60).transform((v) => v.toUpperCase()),
  manufacture_date: date.optional(),
  expiry_date: date.optional(),
  damaged: z.boolean().default(false),
});
const resolveSchema = z.object({ status: z.enum(['ACEITA', 'RECUSADA']), note: z.string().max(500).optional() });

export function receivingRoutes(api: FastifyInstance, pool: pg.Pool) {
  const manager = { preHandler: allow(pool, 'GERENTE') };
  const checker = { preHandler: allow(pool, 'CONFERENTE') };
  const both = { preHandler: allow(pool, 'CONFERENTE', 'GERENTE') };
  const idOf = (value: unknown) => params.parse(value).id;

  api.post('/receipts', manager, async (req, reply) => {
    const body = openSchema.parse(req.body);
    return reply.status(201).send(await service.openReceipt(pool, body.invoice_id, body.warehouse_id));
  });
  api.get('/receipts', both, async (req) => service.listReceipts(pool, actorOf(req)));
  api.get('/receipts/:id', both, async (req) => service.getReceipt(pool, actorOf(req), idOf(req.params)));
  api.post('/receipts/:id/counts', checker, async (req, reply) => {
    const result = await service.addCount(
      pool, actorOf(req), idOf(req.params), countSchema.parse(req.body), idempotencyKey(req));
    return reply.status(201).send(result);
  });
  api.post('/receipts/:id/finish', checker, async (req) =>
    service.finishReceipt(pool, actorOf(req), idOf(req.params)));
  api.get('/receipts/:id/divergences', manager, async (req) => service.getDivergences(pool, idOf(req.params)));
  api.post('/divergences/:id/resolve', manager, async (req) => {
    const body = resolveSchema.parse(req.body);
    return service.resolve(pool, actorOf(req), idOf(req.params), body.status, body.note);
  });
  api.post('/receipts/:id/approve', manager, async (req) =>
    service.approve(pool, actorOf(req), idOf(req.params), idempotencyKey(req)));
  api.post('/receipts/:id/reject', manager, async (req) => service.reject(pool, idOf(req.params)));
}