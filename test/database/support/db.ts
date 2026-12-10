import { Client } from 'pg';
import type { QueryResult, QueryResultRow } from 'pg';

let sequence = 0;

/** Deterministic-enough unique suffix for rows created inside a rolled-back test. */
export function unique(prefix: string): string {
  sequence += 1;
  return `${prefix}_${Date.now()}_${sequence}`;
}

/** Generates a unique 14-digit Egyptian national ID for rolled-back test rows. */
export function uniqueNationalId(): string {
  sequence += 1;
  const tail = String((Date.now() % 100_000) * 100 + (sequence % 100)).padStart(
    7,
    '0',
  );
  return `2990101${tail}`;
}

export function databaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      'DATABASE_URL is not set. Add your Neon connection string to .env before running `npm run test:db`.',
    );
  }
  return url;
}

export function createClient(): Client {
  return new Client({ connectionString: databaseUrl() });
}

export function firstRow<T extends QueryResultRow>(result: QueryResult<T>): T {
  const row = result.rows[0];
  if (!row) {
    throw new Error('Expected the query to return at least one row.');
  }
  return row;
}

/**
 * Runs `fn` inside a transaction that is always rolled back.
 *
 * This keeps the integration suite safe to run against a shared Neon database:
 * inserts, updates, deletes and constraint violations never persist.
 */
export async function inRollbackTransaction<T>(
  fn: (db: Client) => Promise<T>,
): Promise<T> {
  const db = createClient();
  await db.connect();
  try {
    await db.query('BEGIN');
    try {
      return await fn(db);
    } finally {
      await db.query('ROLLBACK');
    }
  } finally {
    await db.end();
  }
}

/**
 * Asserts that `sql` fails with a specific PostgreSQL SQLSTATE.
 *
 * A savepoint is used so the surrounding rollback-transaction stays usable
 * after the expected error (Postgres aborts a transaction on any error).
 */
export async function expectSqlError(
  db: Client,
  expectedCode: string,
  sql: string,
  values: unknown[] = [],
): Promise<void> {
  await db.query('SAVEPOINT expected_error');
  try {
    await db.query(sql, values);
  } catch (error) {
    await db.query('ROLLBACK TO SAVEPOINT expected_error');
    const code = (error as { code?: string }).code;
    if (code !== expectedCode) {
      throw error;
    }
    return;
  }

  await db.query('ROLLBACK TO SAVEPOINT expected_error');
  throw new Error(
    `Expected the statement to fail with SQLSTATE ${expectedCode}, but it succeeded.`,
  );
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
