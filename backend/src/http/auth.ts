import type { FastifyRequest } from 'fastify';
import '@fastify/jwt';
import { AppError } from './errors.js';

export type Role = 'ADMIN' | 'GERENTE' | 'CONFERENTE' | 'OPERADOR';
export interface Claims { userId: number; role: Role }

declare module '@fastify/jwt' {
  interface FastifyJWT { payload: Claims; user: Claims }
}

/** Sem perfis informados: qualquer usuário autenticado. ADMIN acessa tudo. */
export const authorize = (...roles: Role[]) => async (request: FastifyRequest) => {
  await request.jwtVerify();
  const { role } = request.user;
  if (role !== 'ADMIN' && roles.length > 0 && !roles.includes(role)) {
    throw new AppError(403, 'FORBIDDEN', 'Perfil sem permissão');
  }
};