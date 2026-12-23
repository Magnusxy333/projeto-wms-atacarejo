import type pg from 'pg';
import { insertRow } from '../../db/pool.js';
import { withTransaction } from '../../db/withTransaction.js';
import { assertUomAllowed, type UomCode } from '../../domain/uom.js';
import { AppError } from '../../http/errors.js';
import * as repo from './repository.js';

function assertChemicalZone(isChemical: boolean, zone: string) {
  if (isChemical !== (zone === 'QUIMICOS')) {
    throw new AppError(422, 'SEGREGATION_VIOLATION', 'Químicos, e somente eles, pertencem à zona QUIMICOS');
  }
}

async function mustFind(db: pg.PoolClient, id: number, lock: '' | 'FOR UPDATE' = '') {
  const product = await repo.find(db, id, lock);
  if (!product) throw new AppError(404, 'NOT_FOUND', 'Produto não encontrado');
  return product;
}

export const list = (pool: pg.Pool) => withTransaction(pool, repo.list);
export const get = (pool: pg.Pool, id: number) => withTransaction(pool, (db) => mustFind(db, id));

export interface NewProduct {
  base_uom: 'UN' | 'G' | 'ML'; storage_zone: string; is_chemical: boolean;
}

export async function create(pool: pg.Pool, data: NewProduct) {
  assertChemicalZone(data.is_chemical, data.storage_zone);
  return withTransaction(pool, async (db) => {
    const product = await insertRow(db, 'products', data);
    await insertRow(db, 'product_uoms', { product_id: product.id, uom: data.base_uom, factor_to_base: 1 });
    return product;
  });
}

export const update = (pool: pg.Pool, id: number, data: { storage_zone?: string; is_chemical?: boolean }) =>
  withTransaction(pool, async (db) => {
    const current = await mustFind(db, id, 'FOR UPDATE');
    assertChemicalZone(data.is_chemical ?? current.is_chemical, data.storage_zone ?? current.storage_zone);
    return repo.update(db, id, data);
  });

export const listUoms = (pool: pg.Pool, id: number) =>
  withTransaction(pool, async (db) => {
    await mustFind(db, id);
    return repo.listUoms(db, id);
  });

export const addUom = (pool: pg.Pool, id: number, data: { uom: UomCode; factor_to_base: number; barcode?: string }) =>
  withTransaction(pool, async (db) => {
    const product = await mustFind(db, id);
    assertUomAllowed(product.base_uom, data.uom, data.factor_to_base);
    return insertRow(db, 'product_uoms', { ...data, product_id: id });
  });

export const putSlot = (pool: pg.Pool, productId: number, locationId: number, min: number, max: number) =>
  withTransaction(pool, async (db) => {
    const product = await mustFind(db, productId);
    const location = await repo.findLocation(db, locationId);
    if (!location) throw new AppError(404, 'NOT_FOUND', 'Endereço não encontrado');
    if (location.zone_type !== product.storage_zone) {
      throw new AppError(422, 'SEGREGATION_VIOLATION',
        `Produto da zona ${product.storage_zone} não pode ir para a zona ${location.zone_type}`);
    }
    if (location.level_type !== 'PISO_PICKING' || location.role !== 'ARMAZENAGEM' || !location.active) {
      throw new AppError(422, 'INVALID_MASTER_DATA', 'Slot exige endereço de picking ativo');
    }
    return repo.upsertSlot(db, productId, locationId, min, max);
  });

export const removeSlot = (pool: pg.Pool, productId: number, locationId: number) =>
  withTransaction(pool, async (db) => {
    if (!(await repo.deleteSlot(db, productId, locationId))) {
      throw new AppError(404, 'NOT_FOUND', 'Slot não encontrado');
    }
  });