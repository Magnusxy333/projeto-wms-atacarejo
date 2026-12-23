import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { allow } from '../../http/context.js';
import { createSupplier, listSuppliers } from './service.js';

const schema = z.object({
  cnpj: z.string().regex(/^[0-9A-Z]{12}[0-9]{2}$/),
  name: z.string().trim().min(2).max(200),
});

export function supplierRoutes(api: FastifyInstance, pool: pg.Pool) {
  const preHandler = allow(pool, 'GERENTE');
  api.get('/suppliers', { preHandler }, async () => listSuppliers(pool));
  api.post('/suppliers', { preHandler }, async (request, reply) =>
    reply.status(201).send(await createSupplier(pool, schema.parse(request.body))));
}