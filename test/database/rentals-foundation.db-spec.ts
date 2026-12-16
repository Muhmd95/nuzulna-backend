import type { Client } from 'pg';
import { describe, expect, it } from 'vitest';
import {
  expectSqlError,
  firstRow,
  inRollbackTransaction,
  unique,
  uniqueNationalId,
} from './support/db.js';

interface SeedFixture {
  landlordId: string;
  tenant1Id: string;
  tenant2Id: string;
  aptAId: string;
  aptBId: string;
  wholeListingAId: string;
  room1ListingAId: string;
  room2ListingAId: string;
  wholeListingBId: string;
}

async function seedFixture(db: Client): Promise<SeedFixture> {
  const landlordSuffix = unique('rf_landlord');
  const landlordRow = firstRow(
    await db.query<{ user_id: string }>(
      `INSERT INTO users (user_name, email, national_id, role_type, account_status)
       VALUES ($1, $2, $3, 'landlord', 'active')
       RETURNING user_id::text`,
      [landlordSuffix, `${landlordSuffix}@example.test`, uniqueNationalId()],
    ),
  );
  await db.query(
    `INSERT INTO landlords (landlord_id, owner_type, business_phone)
     VALUES ($1, 'individual', '+201000000001')`,
    [landlordRow.user_id],
  );

  const t1Suffix = unique('rf_tenant1');
  const tenant1Row = firstRow(
    await db.query<{ user_id: string }>(
      `INSERT INTO users (user_name, email, national_id, role_type, account_status)
       VALUES ($1, $2, $3, 'standard', 'active')
       RETURNING user_id::text`,
      [t1Suffix, `${t1Suffix}@example.test`, uniqueNationalId()],
    ),
  );

  const t2Suffix = unique('rf_tenant2');
  const tenant2Row = firstRow(
    await db.query<{ user_id: string }>(
      `INSERT INTO users (user_name, email, national_id, role_type, account_status)
       VALUES ($1, $2, $3, 'standard', 'active')
       RETURNING user_id::text`,
      [t2Suffix, `${t2Suffix}@example.test`, uniqueNationalId()],
    ),
  );

  const aptARow = firstRow(
    await db.query<{ id: string }>(
      `INSERT INTO apartments (
         landlord_id, neighborhood, city, street_address,
         latitude, longitude, floor_number, total_area_m2, bedroom_count, bathroom_count
       )
       VALUES ($1, 'Maadi', 'Cairo', '10 Road 9', 29.96, 31.25, 2, 120, 2, 1)
       RETURNING id::text`,
      [landlordRow.user_id],
    ),
  );

  const aptBRow = firstRow(
    await db.query<{ id: string }>(
      `INSERT INTO apartments (
         landlord_id, neighborhood, city, street_address,
         latitude, longitude, floor_number, total_area_m2, bedroom_count, bathroom_count
       )
       VALUES ($1, 'Zamalek', 'Cairo', '22 Brazil St', 30.06, 31.22, 3, 140, 2, 2)
       RETURNING id::text`,
      [landlordRow.user_id],
    ),
  );

  await db.query(
    `INSERT INTO rooms (apartment_id, room_number, area_m2)
     VALUES ($1, 1, 16), ($1, 2, 18)`,
    [aptARow.id],
  );

  const wholeListingARow = firstRow(
    await db.query<{ id: string }>(
      `INSERT INTO listings (
         apartment_id, room_number, title, rental_mode, description, rent, deposit
       )
       VALUES ($1, NULL, 'Whole Apt A', 'whole', 'Full flat', 12000, 12000)
       RETURNING id::text`,
      [aptARow.id],
    ),
  );

  const room1ListingARow = firstRow(
    await db.query<{ id: string }>(
      `INSERT INTO listings (
         apartment_id, room_number, title, rental_mode, description, rent, deposit
       )
       VALUES ($1, 1, 'Apt A Room 1', 'rooms', 'Room 1', 5000, 5000)
       RETURNING id::text`,
      [aptARow.id],
    ),
  );

  const room2ListingARow = firstRow(
    await db.query<{ id: string }>(
      `INSERT INTO listings (
         apartment_id, room_number, title, rental_mode, description, rent, deposit
       )
       VALUES ($1, 2, 'Apt A Room 2', 'rooms', 'Room 2', 5500, 5500)
       RETURNING id::text`,
      [aptARow.id],
    ),
  );

  const wholeListingBRow = firstRow(
    await db.query<{ id: string }>(
      `INSERT INTO listings (
         apartment_id, room_number, title, rental_mode, description, rent, deposit
       )
       VALUES ($1, NULL, 'Whole Apt B', 'whole', 'Other flat', 15000, 15000)
       RETURNING id::text`,
      [aptBRow.id],
    ),
  );

  return {
    landlordId: landlordRow.user_id,
    tenant1Id: tenant1Row.user_id,
    tenant2Id: tenant2Row.user_id,
    aptAId: aptARow.id,
    aptBId: aptBRow.id,
    wholeListingAId: wholeListingARow.id,
    room1ListingAId: room1ListingARow.id,
    room2ListingAId: room2ListingARow.id,
    wholeListingBId: wholeListingBRow.id,
  };
}

async function createApplication(
  db: Client,
  params: {
    userId: string;
    listingId: string;
    status?: string;
    start?: string;
    end?: string;
  },
): Promise<string> {
  const row = firstRow(
    await db.query<{ id: string }>(
      `INSERT INTO rental_applications (
         user_id, listing_id, status, requested_start, requested_end
       )
       VALUES ($1, $2, $3::rental_application_status, $4::timestamptz, $5::timestamptz)
       RETURNING id::text`,
      [
        params.userId,
        params.listingId,
        params.status ?? 'approved',
        params.start ?? '2027-01-01T00:00:00.000Z',
        params.end ?? '2027-02-01T00:00:00.000Z',
      ],
    ),
  );
  return row.id;
}

async function createContract(
  db: Client,
  params: {
    applicationId: string;
    start: string;
    end: string;
    status?: string;
  },
): Promise<string> {
  const row = firstRow(
    await db.query<{ id: string }>(
      `INSERT INTO contracts (
         rental_application_id, status, planned_start, planned_end,
         deposit_amount, agreed_rent, contract_terms
       )
       VALUES ($1, $2::contract_status, $3::timestamptz, $4::timestamptz, 5000, 5000, 'Standard terms')
       RETURNING id::text`,
      [
        params.applicationId,
        params.status ?? 'active',
        params.start,
        params.end,
      ],
    ),
  );
  return row.id;
}

async function isListingAvailable(
  db: Client,
  listingId: string,
  start: string,
  end: string,
  excludeContractId: string | null = null,
): Promise<boolean> {
  const row = firstRow(
    await db.query<{ available: boolean }>(
      `SELECT is_listing_available($1::bigint, $2::timestamptz, $3::timestamptz, $4::bigint) AS available`,
      [listingId, start, end, excludeContractId],
    ),
  );
  return row.available;
}

async function getUnavailableListingIds(
  db: Client,
  listingIds: string[],
  start: string,
  end: string,
): Promise<string[]> {
  const result = await db.query<{ listing_id: string }>(
    `SELECT listing_id::text
     FROM get_unavailable_listing_ids($1::bigint[], $2::timestamptz, $3::timestamptz)
     ORDER BY listing_id`,
    [listingIds, start, end],
  );
  return result.rows.map((r) => r.listing_id);
}

describe('Rentals Foundation (PostgreSQL)', () => {
  describe('is_listing_available & get_unavailable_listing_ids', () => {
    it('enforces half-open [start, end) boundaries and rejects invalid ranges', async () => {
      await inRollbackTransaction(async (db) => {
        const fx = await seedFixture(db);
        const appId = await createApplication(db, {
          userId: fx.tenant1Id,
          listingId: fx.wholeListingAId,
        });
        await createContract(db, {
          applicationId: appId,
          start: '2027-01-01T00:00:00.000Z',
          end: '2027-02-01T00:00:00.000Z',
        });

        // Adjacent ranges before and after are available
        expect(
          await isListingAvailable(
            db,
            fx.wholeListingAId,
            '2026-12-01T00:00:00.000Z',
            '2027-01-01T00:00:00.000Z',
          ),
        ).toBe(true);
        expect(
          await isListingAvailable(
            db,
            fx.wholeListingAId,
            '2027-02-01T00:00:00.000Z',
            '2027-03-01T00:00:00.000Z',
          ),
        ).toBe(true);

        // Exact, partial, and enclosing overlaps are unavailable
        expect(
          await isListingAvailable(
            db,
            fx.wholeListingAId,
            '2027-01-01T00:00:00.000Z',
            '2027-02-01T00:00:00.000Z',
          ),
        ).toBe(false);
        expect(
          await isListingAvailable(
            db,
            fx.wholeListingAId,
            '2027-01-15T00:00:00.000Z',
            '2027-02-15T00:00:00.000Z',
          ),
        ).toBe(false);
        expect(
          await isListingAvailable(
            db,
            fx.wholeListingAId,
            '2026-12-15T00:00:00.000Z',
            '2027-03-01T00:00:00.000Z',
          ),
        ).toBe(false);

        // Invalid range (start >= end) returns false
        expect(
          await isListingAvailable(
            db,
            fx.wholeListingAId,
            '2027-04-01T00:00:00.000Z',
            '2027-04-01T00:00:00.000Z',
          ),
        ).toBe(false);

        // get_unavailable_listing_ids matches half-open boundaries
        expect(
          await getUnavailableListingIds(
            db,
            [fx.wholeListingAId, fx.wholeListingBId],
            '2027-02-01T00:00:00.000Z',
            '2027-03-01T00:00:00.000Z',
          ),
        ).toEqual([]);
        expect(
          await getUnavailableListingIds(
            db,
            [fx.wholeListingAId, fx.wholeListingBId],
            '2027-01-15T00:00:00.000Z',
            '2027-02-15T00:00:00.000Z',
          ),
        ).toEqual([fx.wholeListingAId]);
      });
    });

    it('enforces Rule B01 (whole vs room mutual exclusion, distinct rooms independent, non-active ignored)', async () => {
      await inRollbackTransaction(async (db) => {
        const fx = await seedFixture(db);
        const start = '2027-03-01T00:00:00.000Z';
        const end = '2027-04-01T00:00:00.000Z';

        // 1. Active contract on Room 1 blocks Room 1 and Whole Apt A, but NOT Room 2 or Apt B
        const room1AppId = await createApplication(db, {
          userId: fx.tenant1Id,
          listingId: fx.room1ListingAId,
        });
        const room1ContractId = await createContract(db, {
          applicationId: room1AppId,
          start,
          end,
          status: 'active',
        });

        expect(
          await isListingAvailable(db, fx.room1ListingAId, start, end),
        ).toBe(false);
        expect(
          await isListingAvailable(db, fx.wholeListingAId, start, end),
        ).toBe(false);
        expect(
          await isListingAvailable(db, fx.room2ListingAId, start, end),
        ).toBe(true);
        expect(
          await isListingAvailable(db, fx.wholeListingBId, start, end),
        ).toBe(true);

        const unavailableFromRoom1 = await getUnavailableListingIds(
          db,
          [
            fx.wholeListingAId,
            fx.room1ListingAId,
            fx.room2ListingAId,
            fx.wholeListingBId,
          ],
          start,
          end,
        );
        expect(unavailableFromRoom1).toEqual(
          [fx.wholeListingAId, fx.room1ListingAId].sort(),
        );

        // 2. Non-active statuses (cancelled, completed, deleted) do not block
        for (const nonActiveStatus of ['cancelled', 'completed', 'deleted']) {
          await db.query(
            `UPDATE contracts SET status = $2::contract_status WHERE id = $1`,
            [room1ContractId, nonActiveStatus],
          );
          expect(
            await isListingAvailable(db, fx.room1ListingAId, start, end),
          ).toBe(true);
          expect(
            await isListingAvailable(db, fx.wholeListingAId, start, end),
          ).toBe(true);
        }

        // 3. Active contract on Whole Apt A blocks Whole Apt A AND all rooms in Apt A
        const wholeAppId = await createApplication(db, {
          userId: fx.tenant2Id,
          listingId: fx.wholeListingAId,
        });
        await createContract(db, {
          applicationId: wholeAppId,
          start,
          end,
          status: 'active',
        });

        const unavailableFromWhole = await getUnavailableListingIds(
          db,
          [
            fx.wholeListingAId,
            fx.room1ListingAId,
            fx.room2ListingAId,
            fx.wholeListingBId,
          ],
          start,
          end,
        );
        expect(unavailableFromWhole).toEqual(
          [fx.wholeListingAId, fx.room1ListingAId, fx.room2ListingAId].sort(),
        );
      });
    });

    it('supports excludeContractId for extension availability checks', async () => {
      await inRollbackTransaction(async (db) => {
        const fx = await seedFixture(db);
        const appId = await createApplication(db, {
          userId: fx.tenant1Id,
          listingId: fx.wholeListingAId,
        });
        const contractId = await createContract(db, {
          applicationId: appId,
          start: '2027-01-01T00:00:00.000Z',
          end: '2027-02-01T00:00:00.000Z',
        });

        // Without exclusion, extending over own window sees itself as a conflict
        expect(
          await isListingAvailable(
            db,
            fx.wholeListingAId,
            '2027-01-01T00:00:00.000Z',
            '2027-03-01T00:00:00.000Z',
          ),
        ).toBe(false);

        // With excludeContractId, extension is allowed when no other contract conflicts
        expect(
          await isListingAvailable(
            db,
            fx.wholeListingAId,
            '2027-01-01T00:00:00.000Z',
            '2027-03-01T00:00:00.000Z',
            contractId,
          ),
        ).toBe(true);

        // If a future adjacent contract exists, extending into it is still blocked even with excludeContractId
        const nextAppId = await createApplication(db, {
          userId: fx.tenant2Id,
          listingId: fx.wholeListingAId,
        });
        await createContract(db, {
          applicationId: nextAppId,
          start: '2027-02-15T00:00:00.000Z',
          end: '2027-03-15T00:00:00.000Z',
        });

        expect(
          await isListingAvailable(
            db,
            fx.wholeListingAId,
            '2027-01-01T00:00:00.000Z',
            '2027-03-01T00:00:00.000Z',
            contractId,
          ),
        ).toBe(false);
      });
    });
  });

  describe('trg_contracts_enforce_availability trigger', () => {
    it('rejects overlapping active INSERT and overlapping planned_end UPDATE with SQLSTATE 23P01', async () => {
      await inRollbackTransaction(async (db) => {
        const fx = await seedFixture(db);

        // Existing active contract on Room 1: [Jan 1, Feb 1)
        const room1AppId = await createApplication(db, {
          userId: fx.tenant1Id,
          listingId: fx.room1ListingAId,
        });
        const room1ContractId = await createContract(db, {
          applicationId: room1AppId,
          start: '2027-01-01T00:00:00.000Z',
          end: '2027-02-01T00:00:00.000Z',
        });

        // Overlapping active INSERT on Whole Apt A must fail with 23P01 (Rule B01)
        const wholeOverlapAppId = await createApplication(db, {
          userId: fx.tenant2Id,
          listingId: fx.wholeListingAId,
        });
        await expectSqlError(
          db,
          '23P01',
          `INSERT INTO contracts (
             rental_application_id, status, planned_start, planned_end,
             deposit_amount, agreed_rent, contract_terms
           )
           VALUES ($1, 'active', '2027-01-15T00:00:00.000Z', '2027-02-15T00:00:00.000Z', 12000, 12000, 'Terms')`,
          [wholeOverlapAppId],
        );

        // Overlapping active INSERT on Room 2 succeeds (distinct room)
        const room2AppId = await createApplication(db, {
          userId: fx.tenant2Id,
          listingId: fx.room2ListingAId,
        });
        await createContract(db, {
          applicationId: room2AppId,
          start: '2027-01-15T00:00:00.000Z',
          end: '2027-02-15T00:00:00.000Z',
        });

        // Adjacent active contract on Room 1: [Feb 15, Mar 15)
        const room1NextAppId = await createApplication(db, {
          userId: fx.tenant2Id,
          listingId: fx.room1ListingAId,
        });
        await createContract(db, {
          applicationId: room1NextAppId,
          start: '2027-02-15T00:00:00.000Z',
          end: '2027-03-15T00:00:00.000Z',
        });

        // Extending Room 1 first contract up to Feb 15 (adjacent) succeeds
        await db.query(
          `UPDATE contracts
           SET planned_end = '2027-02-15T00:00:00.000Z'
           WHERE id = $1`,
          [room1ContractId],
        );

        // Extending Room 1 first contract past Feb 15 (into second contract) fails with 23P01
        await expectSqlError(
          db,
          '23P01',
          `UPDATE contracts
           SET planned_end = '2027-02-20T00:00:00.000Z'
           WHERE id = $1`,
          [room1ContractId],
        );
      });
    });
  });

  describe('partial unique indexes', () => {
    it('enforces uq_rental_applications_open_user_listing', async () => {
      await inRollbackTransaction(async (db) => {
        const fx = await seedFixture(db);

        // First open (pending) application succeeds
        const appId = await createApplication(db, {
          userId: fx.tenant1Id,
          listingId: fx.wholeListingAId,
          status: 'pending',
        });

        // Second open (pending or landlord_approved) application for same user+listing fails with 23505
        await expectSqlError(
          db,
          '23505',
          `INSERT INTO rental_applications (
             user_id, listing_id, status, requested_start, requested_end
           )
           VALUES ($1, $2, 'pending', '2027-04-01T00:00:00.000Z', '2027-05-01T00:00:00.000Z')`,
          [fx.tenant1Id, fx.wholeListingAId],
        );
        await expectSqlError(
          db,
          '23505',
          `INSERT INTO rental_applications (
             user_id, listing_id, status, requested_start, requested_end
           )
           VALUES ($1, $2, 'landlord_approved', '2027-04-01T00:00:00.000Z', '2027-05-01T00:00:00.000Z')`,
          [fx.tenant1Id, fx.wholeListingAId],
        );

        // Refusing allows a new open application; withdrawing that one allows another
        await db.query(
          `UPDATE rental_applications SET status = 'refused' WHERE id = $1`,
          [appId],
        );
        const secondAppId = await createApplication(db, {
          userId: fx.tenant1Id,
          listingId: fx.wholeListingAId,
          status: 'landlord_approved',
        });

        await db.query(
          `UPDATE rental_applications SET status = 'withdrawn' WHERE id = $1`,
          [secondAppId],
        );
        const thirdAppId = await createApplication(db, {
          userId: fx.tenant1Id,
          listingId: fx.wholeListingAId,
          status: 'pending',
        });
        expect(BigInt(thirdAppId)).toBeGreaterThan(BigInt(secondAppId));
      });
    });

    it('enforces uq_extension_requests_open_contract', async () => {
      await inRollbackTransaction(async (db) => {
        const fx = await seedFixture(db);
        const appId = await createApplication(db, {
          userId: fx.tenant1Id,
          listingId: fx.wholeListingAId,
        });
        const contractId = await createContract(db, {
          applicationId: appId,
          start: '2027-01-01T00:00:00.000Z',
          end: '2027-02-01T00:00:00.000Z',
        });

        const ext1 = firstRow(
          await db.query<{ request_id: string }>(
            `INSERT INTO extension_requests (contract_id, requested_end, status)
             VALUES ($1, '2027-03-01T00:00:00.000Z', 'pending')
             RETURNING request_id::text`,
            [contractId],
          ),
        );

        // Second open extension (pending or landlord_approved) on same contract fails with 23505
        await expectSqlError(
          db,
          '23505',
          `INSERT INTO extension_requests (contract_id, requested_end, status)
           VALUES ($1, '2027-03-15T00:00:00.000Z', 'pending')`,
          [contractId],
        );
        await expectSqlError(
          db,
          '23505',
          `INSERT INTO extension_requests (contract_id, requested_end, status)
           VALUES ($1, '2027-03-15T00:00:00.000Z', 'landlord_approved')`,
          [contractId],
        );

        // Refusing allows a new extension; withdrawing allows another
        await db.query(
          `UPDATE extension_requests SET status = 'refused' WHERE request_id = $1`,
          [ext1.request_id],
        );
        const ext2 = firstRow(
          await db.query<{ request_id: string }>(
            `INSERT INTO extension_requests (contract_id, requested_end, status)
             VALUES ($1, '2027-03-15T00:00:00.000Z', 'landlord_approved')
             RETURNING request_id::text`,
            [contractId],
          ),
        );

        await db.query(
          `UPDATE extension_requests SET status = 'withdrawn' WHERE request_id = $1`,
          [ext2.request_id],
        );
        const ext3 = firstRow(
          await db.query<{ request_id: string }>(
            `INSERT INTO extension_requests (contract_id, requested_end, status)
             VALUES ($1, '2027-04-01T00:00:00.000Z', 'pending')
             RETURNING request_id::text`,
            [contractId],
          ),
        );
        expect(BigInt(ext3.request_id)).toBeGreaterThan(
          BigInt(ext2.request_id),
        );
      });
    });

    it('enforces uq_viewing_requests_open_application', async () => {
      await inRollbackTransaction(async (db) => {
        const fx = await seedFixture(db);
        const appId = await createApplication(db, {
          userId: fx.tenant1Id,
          listingId: fx.wholeListingAId,
          status: 'pending',
        });

        const vr1 = firstRow(
          await db.query<{ id: string }>(
            `INSERT INTO viewing_requests (rental_application_id, requested_time, status)
             VALUES ($1, '2026-12-20T14:00:00.000Z', 'pending')
             RETURNING id::text`,
            [appId],
          ),
        );

        // Second open viewing (pending, landlord_approved, approved) fails with 23505
        for (const openStatus of ['pending', 'landlord_approved', 'approved']) {
          await expectSqlError(
            db,
            '23505',
            `INSERT INTO viewing_requests (rental_application_id, requested_time, status)
             VALUES ($1, '2026-12-21T14:00:00.000Z', $2::viewing_request_status)`,
            [appId, openStatus],
          );
        }

        // Refusing allows a new viewing; cancelling allows another
        await db.query(
          `UPDATE viewing_requests SET status = 'refused' WHERE id = $1`,
          [vr1.id],
        );
        const vr2 = firstRow(
          await db.query<{ id: string }>(
            `INSERT INTO viewing_requests (rental_application_id, requested_time, status)
             VALUES ($1, '2026-12-22T14:00:00.000Z', 'approved')
             RETURNING id::text`,
            [appId],
          ),
        );

        await db.query(
          `UPDATE viewing_requests SET status = 'cancelled' WHERE id = $1`,
          [vr2.id],
        );
        const vr3 = firstRow(
          await db.query<{ id: string }>(
            `INSERT INTO viewing_requests (rental_application_id, requested_time, status)
             VALUES ($1, '2026-12-23T14:00:00.000Z', 'landlord_approved')
             RETURNING id::text`,
            [appId],
          ),
        );
        expect(BigInt(vr3.id)).toBeGreaterThan(BigInt(vr2.id));
      });
    });
  });
});
