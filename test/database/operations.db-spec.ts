import {
  expectSqlError,
  firstRow,
  inRollbackTransaction,
  unique,
  uniqueNationalId,
} from './support/db.js';

describe('operations schema, constraints & staff views', () => {
  it('removes moderator scope, handed_over, and note_added, and tracks staff_type + real-time views', async () => {
    await inRollbackTransaction(async (db) => {
      const modSuffix = unique('mod');
      const staffSuffix = unique('staff');

      const modUser = firstRow(
        await db.query<{ user_id: string }>(
          `INSERT INTO users (user_name, email, national_id, role_type, account_status, email_verified_at)
           VALUES ($1, $2, $3, 'moderator', 'active', now())
           RETURNING user_id::text`,
          [modSuffix, `${modSuffix}@nuzulna.test`, uniqueNationalId()],
        ),
      );
      await db.query(`INSERT INTO moderators (moderator_id) VALUES ($1)`, [
        modUser.user_id,
      ]);

      const staffUser = firstRow(
        await db.query<{ user_id: string }>(
          `INSERT INTO users (user_name, email, national_id, role_type, account_status, email_verified_at)
           VALUES ($1, $2, $3, 'staff', 'active', now())
           RETURNING user_id::text`,
          [staffSuffix, `${staffSuffix}@nuzulna.test`, uniqueNationalId()],
        ),
      );
      await db.query(
        `INSERT INTO staff (staff_id, job_title, salary, hire_date, working_hours, status, staff_type)
         VALUES ($1, 'Field Inspector', 9000, DATE '2026-12-01', 40, 'active', 'field')`,
        [staffUser.user_id],
      );

      const assignment = firstRow(
        await db.query<{ assignment_id: string }>(
          `INSERT INTO staff_assignments (staff_id, assigned_by_mod_id, concern_code, work_status)
           VALUES ($1, $2, 'verification', 'in_progress')
           RETURNING assignment_id::text`,
          [staffUser.user_id, modUser.user_id],
        ),
      );

      await db.query(
        `INSERT INTO assignment_events (assignment_id, event_type, to_status, to_staff_id, actor_user_id)
         VALUES ($1, 'created', 'assigned', $2, $3)`,
        [assignment.assignment_id, staffUser.user_id, modUser.user_id],
      );

      // Verify handed_over / note_added are no longer accepted in PostgreSQL enums.
      await expectSqlError(
        db,
        '22P02',
        `INSERT INTO assignment_events (assignment_id, event_type, actor_user_id, note)
         VALUES ($1, 'note_added', $2, 'not allowed')`,
        [assignment.assignment_id, modUser.user_id],
      );
      await expectSqlError(
        db,
        '22P02',
        `INSERT INTO staff_assignments (staff_id, concern_code, work_status)
         VALUES ($1, 'verification', 'handed_over')`,
        [staffUser.user_id],
      );

      // Verify v_moderator_staff_directory computes live workload counts and omits HR fields.
      const modDirRow = firstRow(
        await db.query<{
          staff_id: string;
          staff_type: string;
          active_assignments_count: number;
          in_progress_count: number;
        }>(
          `SELECT staff_id::text, staff_type::text, active_assignments_count, in_progress_count
           FROM v_moderator_staff_directory
           WHERE staff_id = $1`,
          [staffUser.user_id],
        ),
      );
      expect(modDirRow).toEqual({
        staff_id: staffUser.user_id,
        staff_type: 'field',
        active_assignments_count: 1,
        in_progress_count: 1,
      });

      const modColumns = await db.query<{ column_name: string }>(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'v_moderator_staff_directory'`,
      );
      const colNames = modColumns.rows.map((r) => r.column_name);
      expect(colNames).not.toContain('salary');
      expect(colNames).not.toContain('hire_date');
      expect(colNames).not.toContain('national_id');

      // Verify v_admin_staff_overview includes HR fields and totals.
      const adminRow = firstRow(
        await db.query<{
          staff_id: string;
          salary: number;
          active_assignments_count: number;
        }>(
          `SELECT staff_id::text, salary, active_assignments_count
           FROM v_admin_staff_overview
           WHERE staff_id = $1`,
          [staffUser.user_id],
        ),
      );
      expect(adminRow).toEqual({
        staff_id: staffUser.user_id,
        salary: 9000,
        active_assignments_count: 1,
      });
    });
  });
});
