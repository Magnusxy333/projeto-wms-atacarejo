import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { authorize } from '../../http/auth.js';
import * as service from './service.js';

const id = z.number().int().positive();
const code = z.string().trim().min(1).max(40);

const schemas = {
  warehouses: z.object({ code, name: z.string().trim().min(1).max(120) }).strict(),
  zones: z.object({
    warehouse_id: id, code,
    type: z.enum(['SECO', 'RESFRIADO', 'CONGELADO', 'HORTIFRUTI', 'QUIMICOS']),
  }).strict(),
  aisles: z.object({ zone_id: id, code }).strict(),
  buildings: z.object({ aisle_id: id, code }).strict(),
  locations: z.object({
    building_id: id, code,
    level_number: z.number().int().min(0).max(32767),
    level_type: z.enum(['PISO_PICKING', 'AEREO_PULMAO']),
    role: z.enum(['ARMAZENAGEM', 'STAGING', 'QUARENTENA']).default('ARMAZENAGEM'),
  }).strict(),
};

export function locationRoutes(app: FastifyInstance, pool: pg.Pool) {
  const admin = { preHandler: authorize('ADMIN') };

  for (const table of Object.keys(schemas) as (keyof typeof schemas)[]) {
    app.get(`/${table}`, admin, () => service.list(pool, table));
    app.post(`/${table}`, admin, async (request, reply) => {
      const created = await service.create(pool, table, schemas[table].parse(request.body));
      return reply.status(201).send(created);
    });
  }

  app.patch('/locations/:id', admin, (request) => {
    const params = z.object({ id: z.coerce.number().int().positive() }).parse(request.params);
    const { active } = z.object({ active: z.boolean() }).strict().parse(request.body);
    return service.setActive(pool, params.id, active);
  });
}