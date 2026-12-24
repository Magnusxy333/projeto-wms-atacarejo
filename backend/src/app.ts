import Fastify from 'fastify';
import jwt from '@fastify/jwt';
import type pg from 'pg';
import type { AiCopilotProvider } from './ai/AiProvider.js';
import { createAiProvider } from './ai/factory.js';
import type { Env } from './config/env.js';
import { registerErrorHandler } from './http/errors.js';
import { alertRoutes } from './modules/alerts/routes.js';
import { authRoutes } from './modules/auth/routes.js';
import { copilotRoutes } from './modules/copilot/routes.js';
import { invoiceRoutes } from './modules/invoices/routes.js';
import { locationRoutes } from './modules/locations/routes.js';
import { productRoutes } from './modules/products/routes.js';
import { receivingRoutes } from './modules/receiving/routes.js';
import { replenishmentRoutes } from './modules/replenishment/routes.js';
import { stockRoutes } from './modules/stock/routes.js';
import { supplierRoutes } from './modules/suppliers/routes.js';

export async function buildApp(
  { env, pool, aiProvider = createAiProvider(env) }:
  { env: Env; pool: pg.Pool; aiProvider?: AiCopilotProvider },
) {
  const app = Fastify({ logger: { level: env.LOG_LEVEL } });
  registerErrorHandler(app);
  await app.register(jwt, { secret: env.JWT_SECRET, sign: { expiresIn: '8h' } });

  await app.register(async (api) => {
    api.get('/health', async (_request, reply) => {
      try {
        await pool.query('SELECT 1');
        return { status: 'ok', database: 'ok' };
      } catch {
        return reply.status(503).send({ status: 'error', database: 'down' });
      }
    });
    authRoutes(api, pool);
    locationRoutes(api, pool);
    productRoutes(api, pool);
    supplierRoutes(api, pool);
    invoiceRoutes(api, pool);
    receivingRoutes(api, pool);
    stockRoutes(api, pool);
    replenishmentRoutes(api, pool);
    alertRoutes(api, pool);
    copilotRoutes(api, pool, aiProvider, env.AI_TIMEOUT_MS ?? 30_000);
  }, { prefix: '/api/v1' });

  return app;
}
