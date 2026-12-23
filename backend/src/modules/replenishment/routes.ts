import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { authorize } from '../../http/auth.js';
import { idempotencyKey } from '../../http/idempotency.js';
import * as service from './service.js';

const id = z.coerce.number().int().positive().safe();
const generateBody = z.object({ warehouse_id: z.number().int().positive().safe() }).strict();
const query = z.object({
  status: z.enum(['PENDENTE', 'EM_EXECUCAO', 'CONCLUIDA', 'CANCELADA']).default('PENDENTE'),
  warehouse_id: id.optional(),
});
const params = z.object({ id });

export function replenishmentRoutes(app: FastifyInstance, pool: pg.Pool) {
  app.post('/replenishment/tasks/generate', { preHandler: authorize('GERENTE') }, (req) =>
    service.generate(pool, req.user, generateBody.parse(req.body).warehouse_id));
  app.get('/replenishment/tasks', { preHandler: authorize('OPERADOR', 'GERENTE') }, (req) => {
    const q = query.parse(req.query);
    return service.list(pool, q.status, q.warehouse_id);
  });
  app.post('/replenishment/tasks/:id/execute', { preHandler: authorize('OPERADOR') }, (req) =>
    service.execute(pool, { user: req.user, key: idempotencyKey(req) }, params.parse(req.params).id));
  app.post('/replenishment/tasks/:id/cancel', { preHandler: authorize('GERENTE') }, (req) =>
    service.cancel(pool, params.parse(req.params).id));
}
