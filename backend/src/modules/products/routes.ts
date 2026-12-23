import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { authorize } from '../../http/auth.js';
import * as service from './service.js';

const text = z.string().trim().min(1).max(160);
const zone = z.enum(['SECO', 'RESFRIADO', 'CONGELADO', 'HORTIFRUTI', 'QUIMICOS']);
const shelfLife = z.number().int().min(0).max(3650);
const qty = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const param = z.coerce.number().int().positive();

const newProduct = z.object({
  sku: text, name: text, category: text,
  base_uom: z.enum(['UN', 'G', 'ML']),
  storage_zone: zone,
  is_chemical: z.boolean().default(false),
  controls_expiry: z.boolean().default(true),
  min_shelf_life_days: shelfLife.default(0),
}).strict();

const patch = z.object({
  name: text, category: text, storage_zone: zone, is_chemical: z.boolean(),
  min_shelf_life_days: shelfLife, active: z.boolean(),
}).partial().strict().refine((data) => Object.keys(data).length > 0, 'Informe ao menos um campo');

const newUom = z.object({
  uom: z.enum(['UN', 'G', 'ML', 'CAIXA_MASTER', 'PALETE']),
  factor_to_base: qty.min(1),
  barcode: text.optional(),
}).strict();

const slot = z.object({ min_qty_base: qty, max_qty_base: qty.min(1) }).strict()
  .refine((s) => s.max_qty_base >= s.min_qty_base, 'Máximo menor que o mínimo');

const productParams = z.object({ id: param });
const slotParams = z.object({ id: param, locationId: param });

export function productRoutes(app: FastifyInstance, pool: pg.Pool) {
  const manager = { preHandler: authorize('GERENTE') };

  app.get('/products', manager, () => service.list(pool));
  app.get('/products/:id', manager, (req) => service.get(pool, productParams.parse(req.params).id));
  app.post('/products', manager, async (req, reply) =>
    reply.status(201).send(await service.create(pool, newProduct.parse(req.body))));
  app.patch('/products/:id', manager, (req) =>
    service.update(pool, productParams.parse(req.params).id, patch.parse(req.body)));

  app.get('/products/:id/uoms', manager, (req) => service.listUoms(pool, productParams.parse(req.params).id));
  app.post('/products/:id/uoms', manager, async (req, reply) => {
    const { id } = productParams.parse(req.params);
    return reply.status(201).send(await service.addUom(pool, id, newUom.parse(req.body)));
  });

  app.put('/products/:id/picking-slots/:locationId', manager, (req) => {
    const { id, locationId } = slotParams.parse(req.params);
    const { min_qty_base, max_qty_base } = slot.parse(req.body);
    return service.putSlot(pool, id, locationId, min_qty_base, max_qty_base);
  });
  app.delete('/products/:id/picking-slots/:locationId', manager, async (req, reply) => {
    const { id, locationId } = slotParams.parse(req.params);
    await service.removeSlot(pool, id, locationId);
    return reply.status(204).send();
  });
}