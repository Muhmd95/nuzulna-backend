import type { Client } from 'pg';
import {
  expectSqlError,
  firstRow,
  inRollbackTransaction,
  unique,
  uniqueNationalId,
} from './support/db.js';

describe('profile activation trigger', () => {
  async function insertUser(
    db: Client,
    accountStatus: string,
  ): Promise<string> {
    const suffix = unique('profile_trigger');
    const user = firstRow(
      await db.query<{ user_id: string }>(
        `INSERT INTO users (user_name, email, national_id, role_type, account_status)
         VALUES ($1, $2, $3, 'standard', $4)
         RETURNING user_id::text`,
        [suffix, `${suffix}@example.test`, uniqueNationalId(), accountStatus],
      ),
    );
    return user.user_id;
  }

  it('moves an incomplete_profile user to active on the first profile insert', async () => {
    const result = await inRollbackTransaction(async (db) => {
      const userId = await insertUser(db, 'incomplete_profile');

      await db.query(
        `INSERT INTO profiles (user_id, display_name) VALUES ($1, $2)`,
        [userId, 'Nour'],
      );

      return firstRow(
        await db.query<{ account_status: string }>(
          `SELECT account_status::text FROM users WHERE user_id = $1`,
          [userId],
        ),
      );
    });

    expect(result.account_status).toBe('active');
  });

  it('leaves non-incomplete accounts untouched', async () => {
    const result = await inRollbackTransaction(async (db) => {
      const activeUserId = await insertUser(db, 'active');
      const suspendedUserId = await insertUser(db, 'suspended');

      await db.query(
        `INSERT INTO profiles (user_id, display_name) VALUES ($1, $2), ($3, $4)`,
        [activeUserId, 'Active', suspendedUserId, 'Suspended'],
      );

      const rows = await db.query<{ user_id: string; account_status: string }>(
        `SELECT user_id::text, account_status::text
         FROM users
         WHERE user_id = ANY($1::bigint[])
         ORDER BY user_id`,
        [[activeUserId, suspendedUserId]],
      );
      return rows.rows;
    });

    expect(result.map((row) => row.account_status)).toEqual([
      'active',
      'suspended',
    ]);
  });

  it('rejects a blank display_name at the database boundary', async () => {
    await inRollbackTransaction(async (db) => {
      const userId = await insertUser(db, 'incomplete_profile');

      await expectSqlError(
        db,
        '23514',
        `INSERT INTO profiles (user_id, display_name) VALUES ($1, $2)`,
        [userId, '   '],
      );
    });
  });
});
