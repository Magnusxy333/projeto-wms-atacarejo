import type pg from 'pg';

export type Table = 'warehouses' | 'zones' | 'aisles' | 'buildings' | 'locations';

export async function list(db: pg.PoolClient, table: Table) {
  return (await db.query(`SELECT * FROM ${table} ORDER BY id`)).rows;
}

export async function setActive(db: pg.PoolClient, id: number, active: boolean) {
  const { rows } = await db.query('UPDATE locations SET active = $2 WHERE id = $1 RETURNING *', [id, active]);
  return rows[0];
}