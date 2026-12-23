import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import { authorize } from '../../http/auth.js';
import * as service from './service.js';

const credentials = z.object({ email: z.string().email(), password: z.string().min(1).max(200) }).strict();

export function authRoutes(app: FastifyInstance, pool: pg.Pool) {
  app.post('/auth/login', async (request) => {
    const { email, password } = credentials.parse(request.body);
    const user = await service.login(pool, email, password);
    return { token: app.jwt.sign({ userId: user.id, role: user.role }), user };
  });

  app.get('/auth/me', { preHandler: authorize() }, (request) => service.me(pool, request.user.userId));
}