import type pg from 'pg';
import { insertRow } from '../../db/pool.js';
import { withTransaction } from '../../db/withTransaction.js';
import { AppError } from '../../http/errors.js';
import * as repo from './repository.js';

export const list = (pool: pg.Pool, table: repo.Table) =>
  withTransaction(pool, (db) => repo.list(db, table));

export const create = (pool: pg.Pool, table: repo.Table, data: object) =>
  withTransaction(pool, (db) => insertRow(db, table, data));

export const setActive = (pool: pg.Pool, id: number, active: boolean) =>
  withTransaction(pool, async (db) => {
    const location = await repo.setActive(db, id, active);
    if (!location) throw new AppError(404, 'NOT_FOUND', 'Endereço não encontrado');
    return location;
  });