import 'dotenv/config';
import { defineConfig } from 'vitest/config';

// Database integration tests. They load DATABASE_URL from .env (Neon) and are
// deliberately excluded from `npm test`, which must stay DB-free.
//
// Every test body runs inside a transaction that is rolled back, so the shared
// development database is not mutated.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/database/**/*.db-spec.ts'],
    // One physical database: never run files concurrently.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
