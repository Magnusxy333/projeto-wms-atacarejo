import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type pg from 'pg';
import { withTransaction } from '../../db/withTransaction.js';
import { AppError } from '../../http/errors.js';
import * as repo from './repository.js';

const derive = promisify(scrypt) as (password: string, salt: Buffer, length: number) => Promise<Buffer>;

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = await derive(password, Buffer.from(salt, 'base64'), 64);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

const publicUser = ({ id, name, email, role }: repo.UserRow) => ({ id, name, email, role });
// usado para e-mail inexistente, evitando revelar quais contas existem pelo tempo de resposta
const dummyHash = hashPassword('dummy-password');

export async function login(pool: pg.Pool, email: string, password: string) {
  const user = await withTransaction(pool, (db) => repo.findByEmail(db, email));
  const valid = await verifyPassword(password, user?.password_hash ?? (await dummyHash));
  if (!user || !user.active || !valid) {
    throw new AppError(401, 'UNAUTHENTICATED', 'E-mail ou senha inválidos');
  }
  return publicUser(user);
}

export async function me(pool: pg.Pool, id: number) {
  const user = await withTransaction(pool, (db) => repo.findById(db, id));
  if (!user?.active) throw new AppError(401, 'UNAUTHENTICATED', 'Usuário inativo');
  return publicUser(user);
}