import type pg from 'pg';
import { tx } from '../../http/context.js';
import * as repo from './repository.js';

export const listSuppliers = (pool: pg.Pool) => tx(pool, (c) => repo.list(c));
export const createSupplier = (pool: pg.Pool, data: { cnpj: string; name: string }) =>
  tx(pool, (c) => repo.insert(c, data.cnpj, data.name));