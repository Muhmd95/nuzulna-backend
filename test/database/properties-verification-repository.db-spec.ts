import {
  expectSqlError,
  firstRow,
  inRollbackTransaction,
  unique,
  uniqueNationalId,
} from './support/db.js';

describe('verification_requests indexes and uniqueness (PostgreSQL)', () => {
  it('creates partial unique and keyset indexes on verification_requests', async () => {
    await inRollbackTransaction(async (db) => {
      const indexResult = await db.query<{ indexname: string }>(
        `SELECT indexname
         FROM pg_indexes
         WHERE schemaname = 'public' AND tablename = 'verification_requests'
         ORDER BY indexname`,
      );
      const indexNames = indexResult.rows.map((row) => row.indexname);

      expect(indexNames).toContain('uq_verification_requests_open_apartment');
      expect(indexNames).toContain('idx_verification_requests_created_keyset');
      expect(indexNames).toContain('idx_verification_requests_status_created');
      expect(indexNames).toContain(
        'idx_verification_requests_apartment_created',
      );
    });
  });

  it('allows at most one open (pending or assigned) request per apartment while permitting history after completion or cancellation', async () => {
    await inRollbackTransaction(async (db) => {
      const landlordSuffix = unique('ver_landlord');
      const staffSuffix = unique('ver_staff');

      const landlordUser = firstRow(
        await db.query<{ user_id: string }>(
          `INSERT INTO users (user_name, email, national_id, role_type, account_status, email_verified_at)
           VALUES ($1, $2, $3, 'landlord', 'active', now())
           RETURNING user_id::text`,
          [
            landlordSuffix,
            `${landlordSuffix}@nuzulna.test`,
            uniqueNationalId(),
          ],
        ),
      );
      await db.query(
        `INSERT INTO landlords (landlord_id, owner_type, business_phone)
         VALUES ($1, 'individual', '01012345678')`,
        [landlordUser.user_id],
      );

      const apartment = firstRow(
        await db.query<{ id: string }>(
          `INSERT INTO apartments (
             landlord_id, neighborhood, city, street_address,
             latitude, longitude, floor_number, total_area_m2
           )
           VALUES ($1, 'Dokki', 'Giza', '10 Tahrir St', 30.0385, 31.2119, 3, 110.00)
           RETURNING id::text`,
          [landlordUser.user_id],
        ),
      );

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
          `INSERT INTO staff_assignments (staff_id, concern_code, work_status)
           VALUES ($1, 'verification', 'assigned')
           RETURNING assignment_id::text`,
          [staffUser.user_id],
        ),
      );

      const firstReq = firstRow(
        await db.query<{ id: string }>(
          `INSERT INTO verification_requests (apartment_id, status)
           VALUES ($1, 'pending')
           RETURNING id::text`,
          [apartment.id],
        ),
      );

      // Second pending request on the same apartment is rejected by uq_verification_requests_open_apartment.
      await expectSqlError(
        db,
        '23505',
        `INSERT INTO verification_requests (apartment_id, status)
         VALUES ($1, 'pending')`,
        [apartment.id],
      );

      // Transition to assigned keeps it open, so another open request is still rejected.
      await db.query(
        `UPDATE verification_requests
         SET status = 'assigned', assignment_id = $2
         WHERE id = $1`,
        [firstReq.id, assignment.assignment_id],
      );
      await expectSqlError(
        db,
        '23505',
        `INSERT INTO verification_requests (apartment_id, status)
         VALUES ($1, 'pending')`,
        [apartment.id],
      );

      // Cancelling the first request frees the apartment for a new pending request.
      await db.query(
        `UPDATE verification_requests
         SET status = 'cancelled', cancelled_at = now(), cancel_reason = 'Withdrawn'
         WHERE id = $1`,
        [firstReq.id],
      );

      const secondReq = firstRow(
        await db.query<{ id: string }>(
          `INSERT INTO verification_requests (apartment_id, status)
           VALUES ($1, 'pending')
           RETURNING id::text`,
          [apartment.id],
        ),
      );

      // Completing the second request also allows a future re-verification request.
      await db.query(
        `UPDATE verification_requests SET status = 'completed' WHERE id = $1`,
        [secondReq.id],
      );
      const thirdReq = firstRow(
        await db.query<{ id: string }>(
          `INSERT INTO verification_requests (apartment_id, status)
           VALUES ($1, 'pending')
           RETURNING id::text`,
          [apartment.id],
        ),
      );
      expect(thirdReq.id).toBeTruthy();
    });
  });
});
