import type pg from 'pg';
import { tx } from '../../http/context.js';
import * as repo from './repository.js';

export const expiring = (pool: pg.Pool, days: number, warehouseId?: number) =>
  tx(pool, (c) => repo.expiring(c, days, warehouseId));
export const ruptures = (pool: pg.Pool, warehouseId?: number) =>
  tx(pool, (c) => repo.ruptures(c, warehouseId));
export const supplierDivergences = (pool: pg.Pool, warehouseId?: number) =>
  tx(pool, (c) => repo.supplierDivergences(c, warehouseId));
