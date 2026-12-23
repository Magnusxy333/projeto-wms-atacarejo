import type { FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { UomError } from '../domain/uom.js';

export class AppError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details: object = {}) {
    super(message);
  }
}

const SQLSTATE: Record<string, [number, string]> = {
  WM001: [422, 'SEGREGATION_VIOLATION'],
  WM002: [409, 'INSUFFICIENT_STOCK'],
  WM003: [409, 'LEDGER_IMMUTABLE'],
  WM004: [500, 'DIRECT_BALANCE_WRITE'],
  WM005: [422, 'LOT_EXPIRED_OR_BLOCKED'],
  WM006: [422, 'INVALID_MASTER_DATA'],
  WM007: [500, 'UNBALANCED_MOVEMENT'],
  '23505': [409, 'CONFLICT'],
  '23503': [422, 'INVALID_MASTER_DATA'],
  '23514': [422, 'INVALID_MASTER_DATA'],
};

const body = (code: string, message: string, details: object = {}) => ({ error: { code, message, details } });

export function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((error: unknown, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.status).send(body(error.code, error.message, error.details));
    }
    if (error instanceof ZodError) {
      return reply.status(400).send(body('VALIDATION_ERROR', 'Entrada inválida', { issues: error.issues }));
    }
    if (error instanceof UomError) {
      return reply.status(422).send(body('INVALID_MASTER_DATA', error.message));
    }
    const e = error as { code?: string; statusCode?: number; message?: string };
    const mapped = e.code ? SQLSTATE[e.code] : undefined;
    if (mapped) {
      const [status, code] = mapped;
      if (status >= 500) request.log.error(error);
      // não expõe nomes de constraints nem detalhes internos
      const message = e.code?.startsWith('WM') && status < 500 ? e.message! : 'Operação recusada pelo banco';
      return reply.status(status).send(body(code, message));
    }
    if (e.statusCode && e.statusCode < 500) {
      const code = e.statusCode === 401 ? 'UNAUTHENTICATED' : 'BAD_REQUEST';
      return reply.status(e.statusCode).send(body(code, e.message ?? 'Requisição inválida'));
    }
    request.log.error(error);
    return reply.status(500).send(body('INTERNAL_ERROR', 'Erro interno'));
  });
}