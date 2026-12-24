import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import type { AiCopilotProvider } from '../../ai/AiProvider.js';
import { authorize } from '../../http/auth.js';
import * as service from './service.js';

const id = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const horizon = z.union([z.literal(7), z.literal(15)]);

const reportBody = z.object({ warehouse_id: id, horizon_days: horizon }).strict();
const snapshotQuery = z.object({ warehouse_id: id, horizon_days: z.coerce.number().pipe(horizon) });
const listQuery = z.object({
  warehouse_id: id.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export function copilotRoutes(
  api: FastifyInstance, pool: pg.Pool, provider: AiCopilotProvider, timeoutMs: number,
) {
  const preHandler = authorize('GERENTE');

  api.get('/copilot/warehouses', { preHandler }, async () => service.warehouses(pool));

  api.get('/copilot/snapshot', { preHandler }, async (request) => {
    const q = snapshotQuery.parse(request.query);
    return service.snapshot(pool, q.warehouse_id, q.horizon_days);
  });

  api.post('/copilot/reports', { preHandler }, async (request, reply) => {
    const body = reportBody.parse(request.body);
    const report = await service.generate(pool, provider, timeoutMs, request.user.userId, body);
    return reply.status(201).send(report);
  });

  api.get('/copilot/reports', { preHandler }, async (request) => {
    const q = listQuery.parse(request.query);
    return service.list(pool, { warehouseId: q.warehouse_id, limit: q.limit, offset: q.offset });
  });

  api.get('/copilot/reports/:id', { preHandler }, async (request) =>
    service.get(pool, id.parse((request.params as { id: string }).id)));
}
