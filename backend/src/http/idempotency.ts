import { createHash } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type pg from 'pg';
import { AppError } from './errors.js';

export function idempotencyKey(request: FastifyRequest): string {
  const key = request.headers['idempotency-key'];
  if (typeof key !== 'string' || key.length < 8 || key.length > 100) {
    throw new AppError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Header Idempotency-Key obrigatório');
  }
  return key;
}

interface Params { userId: number; key: string; endpoint: string; payload: unknown; status: number }

/** Executar dentro da mesma transação do efeito: um rollback também liberta a chave. */
export async function runIdempotent<T extends object>(
  client: pg.PoolClient,
  { userId, key, endpoint, payload, status }: Params,
  work: () => Promise<T>,
): Promise<T> {
  const hash = createHash('sha256').update(JSON.stringify(payload ?? {})).digest('hex');
  const inserted = await client.query(
    `INSERT INTO idempotency_keys (user_id, key, endpoint, request_hash)
     VALUES ($1,$2,$3,$4) ON CONFLICT (user_id, key) DO NOTHING`,
    [userId, key, endpoint, hash],
  );
  if (inserted.rowCount === 0) {
    const { rows } = await client.query<{ endpoint: string; request_hash: string; response_body: T }>(
      'SELECT endpoint, request_hash, response_body FROM idempotency_keys WHERE user_id = $1 AND key = $2',
      [userId, key],
    );
    const previous = rows[0];
    if (!previous || previous.endpoint !== endpoint || previous.request_hash !== hash) {
      throw new AppError(409, 'IDEMPOTENCY_KEY_REUSED', 'Chave já usada noutra requisição');
    }
    return previous.response_body;
  }
  const result = await work();
  await client.query(
    'UPDATE idempotency_keys SET response_status = $3, response_body = $4 WHERE user_id = $1 AND key = $2',
    [userId, key, status, JSON.stringify(result)],
  );
  return result;
}