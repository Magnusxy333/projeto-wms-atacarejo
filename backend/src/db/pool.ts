import pg from 'pg';

// BIGINT (20) vira number somente dentro do intervalo seguro (RN03)
pg.types.setTypeParser(20, (value) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new RangeError(`BIGINT fora do intervalo seguro: ${value}`);
  return n;
});
// DATE permanece 'YYYY-MM-DD', sem conversão de fuso
pg.types.setTypeParser(1082, (value) => value);

export const createPool = (connectionString: string) => new pg.Pool({ connectionString, max: 10 });

/** Tabela e colunas devem vir do código ou de um schema Zod strict, nunca do texto do usuário. */
export async function insertRow(db: pg.PoolClient, table: string, data: object) {
  const columns = Object.keys(data);
  const params = columns.map((_, i) => `$${i + 1}`);
  const { rows } = await db.query(
    `INSERT INTO ${table} (${columns.join()}) VALUES (${params.join()}) RETURNING *`,
    Object.values(data),
  );
  return rows[0];
}