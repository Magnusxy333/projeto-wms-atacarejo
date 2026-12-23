import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { authorize } from '../../http/auth.js';
import * as service from './service.js';

const base = z.object({ warehouse_id: z.coerce.number().int().positive().safe().optional() });
const expiringQuery = base.extend({ days: z.enum(['7', '15']).default('15').transform(Number) });

export function alertRoutes(app: FastifyInstance, pool: pg.Pool) {
  app.get('/alerts/expiring', { preHandler: authorize('GERENTE') }, (req) => {
    const q = expiringQuery.parse(req.query);
    return service.expiring(pool, q.days, q.warehouse_id);
  });
  app.get('/alerts/ruptures', { preHandler: authorize('GERENTE', 'OPERADOR') }, (req) =>
    service.ruptures(pool, base.parse(req.query).warehouse_id));
  app.get('/alerts/supplier-divergences', { preHandler: authorize('GERENTE') }, (req) =>
    service.supplierDivergences(pool, base.parse(req.query).warehouse_id));
}
