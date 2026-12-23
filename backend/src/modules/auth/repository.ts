import type pg from 'pg';
import type { Role } from '../../http/auth.js';

export interface UserRow {
  id: number; name: string; email: string; role: Role; password_hash: string; active: boolean;
}

export async function findByEmail(db: pg.PoolClient, email: string) {
  const { rows } = await db.query<UserRow>('SELECT * FROM users WHERE lower(email) = lower($1)', [email]);
  return rows[0];
}

export async function findById(db: pg.PoolClient, id: number) {
  const { rows } = await db.query<UserRow>('SELECT * FROM users WHERE id = $1', [id]);
  return rows[0];
}