import type pg from 'pg';

export interface ProductRow {
  id: number; sku: string; name: string; base_uom: 'UN' | 'G' | 'ML';
  storage_zone: string; is_chemical: boolean;
}

export async function list(db: pg.PoolClient) {
  return (await db.query('SELECT * FROM products ORDER BY id')).rows;
}

export async function find(db: pg.PoolClient, id: number, lock: '' | 'FOR UPDATE' = '') {
  const { rows } = await db.query<ProductRow>(`SELECT * FROM products WHERE id = $1 ${lock}`, [id]);
  return rows[0];
}

export async function update(db: pg.PoolClient, id: number, data: object) {
  const sets = Object.keys(data).map((column, i) => `${column} = $${i + 2}`);
  const { rows } = await db.query(
    `UPDATE products SET ${sets.join()} WHERE id = $1 RETURNING *`,
    [id, ...Object.values(data)],
  );
  return rows[0];
}

export async function listUoms(db: pg.PoolClient, productId: number) {
  const sql = 'SELECT * FROM product_uoms WHERE product_id = $1 ORDER BY factor_to_base';
  return (await db.query(sql, [productId])).rows;
}

export async function findLocation(db: pg.PoolClient, id: number) {
  const { rows } = await db.query('SELECT * FROM v_location WHERE location_id = $1', [id]);
  return rows[0];
}

export async function upsertSlot(db: pg.PoolClient, productId: number, locationId: number, min: number, max: number) {
  const { rows } = await db.query(
    `INSERT INTO product_picking_slots (product_id, location_id, min_qty_base, max_qty_base)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (product_id, location_id)
     DO UPDATE SET min_qty_base = EXCLUDED.min_qty_base, max_qty_base = EXCLUDED.max_qty_base
     RETURNING *`,
    [productId, locationId, min, max],
  );
  return rows[0];
}

export async function deleteSlot(db: pg.PoolClient, productId: number, locationId: number) {
  const sql = 'DELETE FROM product_picking_slots WHERE product_id = $1 AND location_id = $2';
  return (await db.query(sql, [productId, locationId])).rowCount ?? 0;
}