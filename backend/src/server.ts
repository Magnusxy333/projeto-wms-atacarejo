import { buildApp } from './app.js';
import { loadEnv } from './config/env.js';
import { createPool } from './db/pool.js';

const env = loadEnv();
const pool = createPool(env.DATABASE_URL);
pool.on('error', (error) => console.error('Conexão ociosa perdida:', error.message));
const app = await buildApp({ env, pool });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close();
    await pool.end();
  });
}

await app.listen({ host: '0.0.0.0', port: env.PORT });