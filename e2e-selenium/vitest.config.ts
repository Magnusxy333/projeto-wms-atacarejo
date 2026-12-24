import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.e2e.test.ts'],
    // todos os arquivos usam o mesmo banco e o mesmo navegador remoto
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
