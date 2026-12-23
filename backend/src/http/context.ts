import type { FastifyRequest } from 'fastify';
import type pg from 'pg';
import { withTransaction } from '../db/withTransaction.js';
import { AppError } from './errors.js';

export type Role = 'ADMIN' | 'GERENTE' | 'CONFERENTE' | 'OPERADOR';
export interface Actor { id: number; role: Role }

export function tx<T>(pool: pg.Pool, fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  return withTransaction(pool, fn);
}

const actors = new WeakMap<FastifyRequest, Actor>();

export function allow(pool: pg.Pool, ...roles: Role[]) {
  return async (request: FastifyRequest): Promise<void> => {
    await request.jwtVerify();
    const claims = request.user as { sub?: unknown; id?: unknown; userId?: unknown };
    const id = Number(claims.sub ?? claims.id ?? claims.userId);
    if (!Number.isSafeInteger(id)) throw new AppError(401, 'UNAUTHENTICATED', 'Token inválido');
    // o perfil vem do banco: utilizador desativado perde o acesso de imediato
    const { rows } = await pool.query<{ role: Role }>('SELECT role FROM users WHERE id = $1 AND active', [id]);
    const user = rows[0];
    if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'Utilizador inativo ou inexistente');
    if (user.role !== 'ADMIN' && !roles.includes(user.role)) {
      throw new AppError(403, 'FORBIDDEN', 'Perfil sem permissão');
    }
    actors.set(request, { id, role: user.role });
  };
}

export function actorOf(request: FastifyRequest): Actor {
  const actor = actors.get(request);
  if (!actor) throw new AppError(401, 'UNAUTHENTICATED', 'Não autenticado');
  return actor;
}