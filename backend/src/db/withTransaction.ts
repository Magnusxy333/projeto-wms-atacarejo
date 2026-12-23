import type pg from 'pg';

const RETRYABLE = new Set(['40001', '40P01']);

export async function withTransaction<T>(
  pool: pg.Pool,
  work: (db: pg.PoolClient) => Promise<T>,
  maxRetries = 3,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const db = await pool.connect();
    let broken = false;
    try {
      await db.query('BEGIN');
      const result = await work(db);
      await db.query('COMMIT');
      return result;
    } catch (error) {
      await db.query('ROLLBACK').catch(() => { broken = true; });
      const code = (error as { code?: string }).code ?? '';
      if (!RETRYABLE.has(code) || attempt >= maxRetries) throw error;
    } finally {
      db.release(broken);
    }
  }
}