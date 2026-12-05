import {
  expectSqlError,
  firstRow,
  inRollbackTransaction,
  unique,
  uniqueNationalId,
} from './support/db.js';

describe('identity tables', () => {
  it('contains the deleted-user sentinel at user_id = -1', async () => {
    const row = await inRollbackTransaction(async (db) =>
      firstRow(
        await db.query<{
          user_id: string;
          user_name: string;
          email: string;
          role_type: string;
          account_status: string;
        }>(
          `SELECT user_id::text, user_name, email,
                  role_type::text, account_status::text
           FROM users
           WHERE user_id = -1`,
        ),
      ),
    );

    expect(row).toEqual({
      user_id: '-1',
      user_name: 'deleted_user',
      email: 'deleted@nuzulna.invalid',
      role_type: 'standard',
      account_status: 'deactivated',
    });
  });

  it('stores a user with a profile and reads them back through a join', async () => {
    const row = await inRollbackTransaction(async (db) => {
      const suffix = unique('identity');
      const user = firstRow(
        await db.query<{ user_id: string }>(
          `INSERT INTO users (user_name, email, national_id, phone_number, gender, birth_date)
           VALUES ($1, $2, $3, '0791234567', 'female', DATE '2002-05-10')
           RETURNING user_id::text`,
          [suffix, `${suffix}@example.test`, uniqueNationalId()],
        ),
      );

      await db.query(
        `INSERT INTO profiles (user_id, display_name, languages_spoken)
         VALUES ($1, $2, ARRAY['english', 'arabic']::languages[])`,
        [user.user_id, suffix],
      );

      return firstRow(
        await db.query<{
          user_name: string;
          display_name: string;
          languages_spoken: string[];
          is_public: boolean;
          preferences: Record<string, unknown>;
        }>(
          `SELECT u.user_name, p.display_name,
                  p.languages_spoken::text[] AS languages_spoken,
                  p.is_public, p.preferences
           FROM users u
           JOIN profiles p ON p.user_id = u.user_id
           WHERE u.user_id = $1`,
          [user.user_id],
        ),
      );
    });

    expect(row.display_name).toMatch(/^identity_/);
    expect(row.languages_spoken).toEqual(['english', 'arabic']);
    expect(row.is_public).toBe(true);
    expect(row.preferences).toEqual({});
  });

  it('treats emails as case-insensitive duplicates (citext)', async () => {
    await inRollbackTransaction(async (db) => {
      const suffix = unique('citext');
      await db.query(
        `INSERT INTO users (user_name, email, national_id) VALUES ($1, $2, $3)`,
        [suffix, `${suffix}@Example.test`, uniqueNationalId()],
      );

      await expectSqlError(
        db,
        '23505',
        `INSERT INTO users (user_name, email, national_id) VALUES ($1, $2, $3)`,
        [unique('citext2'), `${suffix}@example.TEST`, uniqueNationalId()],
      );
    });
  });

  it('rejects usernames shorter than three characters', async () => {
    await inRollbackTransaction(async (db) => {
      await expectSqlError(
        db,
        '23514',
        `INSERT INTO users (user_name, email, national_id) VALUES ('ab', $1, $2)`,
        [`${unique('short')}@example.test`, uniqueNationalId()],
      );
    });
  });

  it('prevents a standard user from being inserted into a role subtype', async () => {
    await inRollbackTransaction(async (db) => {
      const suffix = unique('standard');
      const user = firstRow(
        await db.query<{ user_id: string }>(
          `INSERT INTO users (user_name, email, national_id) VALUES ($1, $2, $3)
           RETURNING user_id::text`,
          [suffix, `${suffix}@example.test`, uniqueNationalId()],
        ),
      );

      // users.role_type is 'standard', so trg_landlords_disjoint rejects the insert.
      await expectSqlError(
        db,
        'P0001',
        `INSERT INTO landlords (landlord_id, owner_type, business_phone)
         VALUES ($1, 'individual', '0790000000')`,
        [user.user_id],
      );
    });
  });

  it('stores admin permissions as an enum array', async () => {
    const permissions = await inRollbackTransaction(async (db) => {
      const suffix = unique('admin');
      const user = firstRow(
        await db.query<{ user_id: string }>(
          `INSERT INTO users (user_name, email, national_id, role_type)
           VALUES ($1, $2, $3, 'admin')
           RETURNING user_id::text`,
          [suffix, `${suffix}@example.test`, uniqueNationalId()],
        ),
      );

      await db.query(
        `INSERT INTO admins (admin_id, permissions)
         VALUES ($1, ARRAY['manage_users', 'view_audit_logs']::admin_permission[])`,
        [user.user_id],
      );

      return firstRow(
        await db.query<{ permissions: string[] }>(
          `SELECT permissions::text[] AS permissions
           FROM admins WHERE admin_id = $1`,
          [user.user_id],
        ),
      ).permissions;
    });

    expect(permissions).toEqual(['manage_users', 'view_audit_logs']);
  });
});
