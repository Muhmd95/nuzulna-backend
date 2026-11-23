import {
  expectSqlError,
  firstRow,
  inRollbackTransaction,
} from './support/db.js';
import { createContractGraph } from './support/fixtures.js';

describe('rental application, contract and viewing tables', () => {
  it('stores an application and an active contract and reads the chain back', async () => {
    const row = await inRollbackTransaction(async (db) => {
      const graph = await createContractGraph(db);

      return firstRow(
        await db.query<{
          applicant_id: string;
          listing_title: string;
          application_status: string;
          contract_status: string;
          deposit_amount: string;
        }>(
          `SELECT ra.user_id::text AS applicant_id,
                  l.title AS listing_title,
                  ra.status::text AS application_status,
                  c.status::text AS contract_status,
                  c.deposit_amount::text
           FROM contracts c
           JOIN rental_applications ra ON ra.id = c.rental_application_id
           JOIN listings l ON l.id = ra.listing_id
           WHERE c.id = $1`,
          [graph.contractId],
        ),
      );
    });

    expect(row.applicant_id).toMatch(/^\d+$/);
    expect(row.application_status).toBe('pending');
    expect(row.contract_status).toBe('active');
    expect(row.deposit_amount).toBe('500.00');
    expect(row.listing_title).toMatch(/^landlord_/);
  });

  it('allows only one contract per rental application', async () => {
    await inRollbackTransaction(async (db) => {
      const graph = await createContractGraph(db);

      await expectSqlError(
        db,
        '23505',
        `INSERT INTO contracts
           (rental_application_id, planned_start, planned_end, deposit_amount,
            agreed_rent, contract_terms)
         VALUES ($1, now() + interval '10 days', now() + interval '40 days',
                 500, 500, '{}')`,
        [graph.applicationId],
      );
    });
  });

  it('requires the requested rental window to be a real interval', async () => {
    await inRollbackTransaction(async (db) => {
      const graph = await createContractGraph(db);

      await expectSqlError(
        db,
        '23514',
        `INSERT INTO rental_applications
           (user_id, listing_id, requested_start, requested_end)
         VALUES ($1, $2, now() + interval '10 days', now() + interval '5 days')`,
        [graph.applicantUserId, graph.listingId],
      );
    });
  });

  it('stores a viewing request and appointment, one per application', async () => {
    const row = await inRollbackTransaction(async (db) => {
      const graph = await createContractGraph(db);

      const request = firstRow(
        await db.query<{ id: string }>(
          `INSERT INTO viewing_requests (rental_application_id, requested_time)
           VALUES ($1, now() + interval '5 days')
           RETURNING id::text`,
          [graph.applicationId],
        ),
      );

      await db.query(
        `INSERT INTO viewing_appointments (request_id, scheduled_start, scheduled_end)
         VALUES ($1, now() + interval '5 days', now() + interval '5 days 1 hour')`,
        [request.id],
      );

      await expectSqlError(
        db,
        '23505',
        `INSERT INTO viewing_requests (rental_application_id, requested_time)
         VALUES ($1, now() + interval '6 days')`,
        [graph.applicationId],
      );

      return firstRow(
        await db.query<{
          status: string;
          outcome: string | null;
          duration_minutes: number;
        }>(
          `SELECT vr.status::text,
                  va.outcome::text,
                  EXTRACT(EPOCH FROM (va.scheduled_end - va.scheduled_start))::int / 60
                    AS duration_minutes
           FROM viewing_requests vr
           JOIN viewing_appointments va ON va.request_id = vr.id
           WHERE vr.id = $1`,
          [request.id],
        ),
      );
    });

    expect(row.status).toBe('pending');
    expect(row.outcome).toBeNull();
    expect(row.duration_minutes).toBe(60);
  });

  it('requires the appointment start to be before its end', async () => {
    await inRollbackTransaction(async (db) => {
      const graph = await createContractGraph(db);
      const request = firstRow(
        await db.query<{ id: string }>(
          `INSERT INTO viewing_requests (rental_application_id, requested_time)
           VALUES ($1, now() + interval '5 days')
           RETURNING id::text`,
          [graph.applicationId],
        ),
      );

      await expectSqlError(
        db,
        '23514',
        `INSERT INTO viewing_appointments (request_id, scheduled_start, scheduled_end)
         VALUES ($1, now() + interval '5 days 1 hour', now() + interval '5 days')`,
        [request.id],
      );
    });
  });

  it('keeps a reviewed contract through soft delete instead of removal', async () => {
    const status = await inRollbackTransaction(async (db) => {
      const graph = await createContractGraph(db);

      await db.query(`UPDATE contracts SET status = 'deleted' WHERE id = $1`, [
        graph.contractId,
      ]);

      return firstRow(
        await db.query<{ status: string }>(
          `SELECT status::text FROM contracts WHERE id = $1`,
          [graph.contractId],
        ),
      ).status;
    });

    expect(status).toBe('deleted');
  });
});
