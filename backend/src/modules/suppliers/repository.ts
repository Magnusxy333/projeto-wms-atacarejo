import type pg from 'pg';

export async function list(client: pg.PoolClient) {
  const { rows } = await client.query('SELECT id::int, cnpj, name, active FROM suppliers ORDER BY name');
  return rows;
}

export async function insert(client: pg.PoolClient, cnpj: string, name: string) {
  const { rows } = await client.query(
    'INSERT INTO suppliers (cnpj, name) VALUES ($1,$2) RETURNING id::int, cnpj, name, active', [cnpj, name]);
  return rows[0];
}