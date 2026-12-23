import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { allow } from '../../http/context.js';
import { importInvoice } from './service.js';

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v), 'Data inválida');

const schema = z.object({
  supplier_cnpj: z.string().regex(/^[0-9A-Z]{12}[0-9]{2}$/),
  access_key: z.string().regex(/^[0-9A-Z]{44}$/),
  number: z.string().min(1).max(20),
  series: z.string().min(1).max(10),
  issued_at: z.string().refine((v) => !Number.isNaN(Date.parse(v)), 'Data inválida'),
  items: z.array(z.object({
    line_number: z.number().int().positive(),
    sku: z.string().min(1),
    uom: z.enum(['UN', 'G', 'ML', 'CAIXA_MASTER', 'PALETE']),
    quantity: z.number().positive().max(99_999_999_999),
    lot_code: z.string().trim().min(1).max(60).transform((v) => v.toUpperCase()).optional(),
    expiry_date: date.optional(),
  })).min(1).max(500),
});

export function invoiceRoutes(api: FastifyInstance, pool: pg.Pool) {
  api.post('/inbound-invoices', { preHandler: allow(pool, 'GERENTE') }, async (request, reply) =>
    reply.status(201).send(await importInvoice(pool, schema.parse(request.body))));
}