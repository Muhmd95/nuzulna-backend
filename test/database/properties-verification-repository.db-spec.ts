import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigurationService } from '../../src/platform/configuration/configuration.service.js';
import { PrismaService } from '../../src/platform/database/prisma.service.js';
import { VerificationRepository } from '../../src/modules/properties/internal/verification/verification.repository.js';
import {
  expectSqlError,
  firstRow,
  inRollbackTransaction,
  unique,
  uniqueNationalId,
} from './support/db.js';

class RollbackTransactionSignal extends Error {
  constructor() {
    super('ROLLBACK_TEST_TRANSACTION');
  }
}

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

  describe('VerificationRepository (PostgreSQL)', () => {
    const databaseUrl = process.env.DATABASE_URL;
    if (!databaseUrl) {
      throw new Error('DATABASE_URL must be set to run database tests.');
    }

    const prisma = new PrismaService({
      databaseUrl,
      dbPoolMax: 5,
      dbPoolIdleTimeoutMs: 10_000,
      dbPoolConnectionTimeoutMs: 10_000,
    } as ConfigurationService);

    beforeAll(async () => {
      await prisma.$connect();
    });

    afterAll(async () => {
      await prisma.onModuleDestroy();
    });

    it('persists verification requests, assignment links, rejections, and passed reports inside a rolled-back transaction', async () => {
      try {
        await prisma.$transaction(
          async (tx) => {
            const landlordSuffix = unique('ver_repo_landlord');
            const modSuffix = unique('ver_repo_mod');
            const staffSuffix = unique('ver_repo_staff');

            const landlordUser = await tx.users.create({
              data: {
                user_name: landlordSuffix,
                email: `${landlordSuffix}@example.test`,
                national_id: uniqueNationalId(),
                role_type: 'landlord',
                account_status: 'active',
                email_verified_at: new Date(),
                landlords: {
                  create: {
                    owner_type: 'individual',
                    business_phone: '+201000000010',
                  },
                },
              },
              select: { user_id: true },
            });

            const modUser = await tx.users.create({
              data: {
                user_name: modSuffix,
                email: `${modSuffix}@example.test`,
                national_id: uniqueNationalId(),
                role_type: 'moderator',
                account_status: 'active',
                email_verified_at: new Date(),
                moderators: { create: {} },
              },
              select: { user_id: true },
            });

            const staffUser = await tx.users.create({
              data: {
                user_name: staffSuffix,
                email: `${staffSuffix}@example.test`,
                national_id: uniqueNationalId(),
                role_type: 'staff',
                account_status: 'active',
                email_verified_at: new Date(),
                staff: {
                  create: {
                    job_title: 'Field Inspector',
                    salary: 9500,
                    hire_date: new Date('2026-12-01'),
                    working_hours: 40,
                    status: 'active',
                    staff_type: 'field',
                  },
                },
              },
              select: { user_id: true },
            });

            const apartment = await tx.apartments.create({
              data: {
                landlord_id: landlordUser.user_id,
                neighborhood: 'Maadi',
                city: 'Cairo',
                street_address: '15 Road 9',
                latitude: 29.9602,
                longitude: 31.2569,
                floor_number: 2,
                total_area_m2: 120,
              },
              select: { id: true },
            });

            const verificationRepo = new VerificationRepository(
              tx as unknown as PrismaService,
            );

            // 1. Create pending request + verify duplicate open request maps to 409.
            const req1 = await verificationRepo.createVerificationRequest({
              apartmentId: apartment.id,
              notes: 'Initial inspection',
            });
            expect(req1.status).toBe('pending');

            await tx.$executeRawUnsafe('SAVEPOINT dup_open_req');
            await expect(
              verificationRepo.createVerificationRequest({
                apartmentId: apartment.id,
              }),
            ).rejects.toMatchObject({
              code: 'VERIFICATION_REQUEST_ALREADY_OPEN',
              category: 'CONFLICT',
            });
            await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT dup_open_req');

            // 2. Assign field staff atomically via assign_verification_request(), then reject.
            const assigned1 = await verificationRepo.assignVerificationRequest(
              {
                requestId: req1.id,
                staffId: staffUser.user_id,
                assignedByModId: modUser.user_id,
                actorUserId: modUser.user_id,
                priority: 'high',
                notes: 'Inspect plumbing and rooms',
              },
              tx,
            );
            expect(assigned1.status).toBe('assigned');
            expect(assigned1.assignment_id).not.toBeNull();
            const assignment1Id = assigned1.assignment_id as bigint;

            const createdEvents = await tx.assignment_events.findMany({
              where: { assignment_id: assignment1Id },
              select: {
                event_type: true,
                to_status: true,
                to_staff_id: true,
                actor_user_id: true,
              },
            });
            expect(createdEvents).toEqual([
              {
                event_type: 'created',
                to_status: 'assigned',
                to_staff_id: staffUser.user_id,
                actor_user_id: modUser.user_id,
              },
            ]);

            const rejected1 = await verificationRepo.rejectVerificationRequest(
              {
                requestId: req1.id,
                actorUserId: staffUser.user_id,
                accessMode: 'assigned_staff',
                cancelledAt: new Date(),
                cancelReason: 'Photos mismatch',
              },
              tx,
            );
            expect(rejected1.status).toBe('cancelled');
            expect(rejected1.apartment_verifications).toBeNull();
            const assignment1Row = await tx.staff_assignments.findUnique({
              where: { assignment_id: assignment1Id },
              select: { work_status: true, closure_reason: true },
            });
            expect(assignment1Row).toEqual({
              work_status: 'cancelled',
              closure_reason: 'Photos mismatch',
            });
            const assignment1Events = await tx.assignment_events.findMany({
              where: { assignment_id: assignment1Id },
              orderBy: { event_id: 'asc' },
              select: { event_type: true, to_status: true },
            });
            expect(assignment1Events).toEqual([
              { event_type: 'created', to_status: 'assigned' },
              { event_type: 'cancelled', to_status: 'cancelled' },
            ]);
            expect(
              await verificationRepo.findLatestApartmentVerification(
                apartment.id,
              ),
            ).toBeNull();

            // 3. Submit second request, assign atomically with schedule window, and pass verification.
            const req2 = await verificationRepo.createVerificationRequest({
              apartmentId: apartment.id,
              notes: 'Re-inspection after photo fix',
            });
            const assigned2 = await verificationRepo.assignVerificationRequest(
              {
                requestId: req2.id,
                staffId: staffUser.user_id,
                assignedByModId: modUser.user_id,
                actorUserId: modUser.user_id,
                priority: 'normal',
                scheduledStart: new Date('2026-12-15T10:00:00.000Z'),
                scheduledEnd: new Date('2026-12-15T11:00:00.000Z'),
              },
              tx,
            );
            expect(assigned2.assignment_id).not.toBeNull();
            const assignment2Id = assigned2.assignment_id as bigint;

            // Re-assigning an already-assigned request fails with INVALID_VERIFICATION_TRANSITION.
            await tx.$executeRawUnsafe('SAVEPOINT reassign_non_pending');
            await expect(
              verificationRepo.assignVerificationRequest(
                {
                  requestId: req2.id,
                  staffId: staffUser.user_id,
                  actorUserId: modUser.user_id,
                  priority: 'normal',
                },
                tx,
              ),
            ).rejects.toMatchObject({
              code: 'INVALID_VERIFICATION_TRANSITION',
              category: 'UNPROCESSABLE',
            });
            await tx.$executeRawUnsafe(
              'ROLLBACK TO SAVEPOINT reassign_non_pending',
            );

            // Second apartment pending request tests staff validation & schedule conflict errors.
            const apartment2 = await tx.apartments.create({
              data: {
                landlord_id: landlordUser.user_id,
                neighborhood: 'Zamalek',
                city: 'Cairo',
                street_address: '4 Brazil St',
                latitude: 30.0609,
                longitude: 31.2197,
                floor_number: 1,
                total_area_m2: 95,
              },
              select: { id: true },
            });
            const req3 = await verificationRepo.createVerificationRequest({
              apartmentId: apartment2.id,
            });

            // Overlapping schedule on same field staff -> STAFF_SCHEDULE_CONFLICT (409).
            await tx.$executeRawUnsafe('SAVEPOINT assign_schedule_conflict');
            await expect(
              verificationRepo.assignVerificationRequest(
                {
                  requestId: req3.id,
                  staffId: staffUser.user_id,
                  assignedByModId: modUser.user_id,
                  actorUserId: modUser.user_id,
                  priority: 'normal',
                  scheduledStart: new Date('2026-12-15T10:30:00.000Z'),
                  scheduledEnd: new Date('2026-12-15T11:30:00.000Z'),
                },
                tx,
              ),
            ).rejects.toMatchObject({
              code: 'STAFF_SCHEDULE_CONFLICT',
              category: 'CONFLICT',
            });
            await tx.$executeRawUnsafe(
              'ROLLBACK TO SAVEPOINT assign_schedule_conflict',
            );

            // Non-existent request -> VERIFICATION_REQUEST_NOT_FOUND (404).
            await tx.$executeRawUnsafe('SAVEPOINT assign_missing_req');
            await expect(
              verificationRepo.assignVerificationRequest(
                {
                  requestId: 999999999n,
                  staffId: staffUser.user_id,
                  actorUserId: modUser.user_id,
                  priority: 'normal',
                },
                tx,
              ),
            ).rejects.toMatchObject({
              code: 'VERIFICATION_REQUEST_NOT_FOUND',
              category: 'NOT_FOUND',
            });
            await tx.$executeRawUnsafe(
              'ROLLBACK TO SAVEPOINT assign_missing_req',
            );

            // Non-existent staff -> STAFF_NOT_FOUND (404).
            await tx.$executeRawUnsafe('SAVEPOINT assign_missing_staff');
            await expect(
              verificationRepo.assignVerificationRequest(
                {
                  requestId: req3.id,
                  staffId: 999999999n,
                  actorUserId: modUser.user_id,
                  priority: 'normal',
                },
                tx,
              ),
            ).rejects.toMatchObject({
              code: 'STAFF_NOT_FOUND',
              category: 'NOT_FOUND',
            });
            await tx.$executeRawUnsafe(
              'ROLLBACK TO SAVEPOINT assign_missing_staff',
            );

            // Office staff -> STAFF_TYPE_MISMATCH (400).
            const officeSuffix = unique('ver_office_staff');
            const officeStaff = await tx.users.create({
              data: {
                user_name: officeSuffix,
                email: `${officeSuffix}@example.test`,
                national_id: uniqueNationalId(),
                role_type: 'staff',
                account_status: 'active',
                email_verified_at: new Date(),
                staff: {
                  create: {
                    job_title: 'Office Coordinator',
                    salary: 8000,
                    hire_date: new Date('2026-12-01'),
                    working_hours: 40,
                    status: 'active',
                    staff_type: 'office',
                  },
                },
              },
              select: { user_id: true },
            });
            await tx.$executeRawUnsafe('SAVEPOINT assign_office_staff');
            await expect(
              verificationRepo.assignVerificationRequest(
                {
                  requestId: req3.id,
                  staffId: officeStaff.user_id,
                  actorUserId: modUser.user_id,
                  priority: 'normal',
                },
                tx,
              ),
            ).rejects.toMatchObject({
              code: 'STAFF_TYPE_MISMATCH',
              category: 'VALIDATION',
            });
            await tx.$executeRawUnsafe(
              'ROLLBACK TO SAVEPOINT assign_office_staff',
            );

            // Inactive staff -> STAFF_INACTIVE (400).
            const inactiveSuffix = unique('ver_inactive_staff');
            const inactiveStaff = await tx.users.create({
              data: {
                user_name: inactiveSuffix,
                email: `${inactiveSuffix}@example.test`,
                national_id: uniqueNationalId(),
                role_type: 'staff',
                account_status: 'active',
                email_verified_at: new Date(),
                staff: {
                  create: {
                    job_title: 'Field Inspector',
                    salary: 8000,
                    hire_date: new Date('2026-12-01'),
                    working_hours: 40,
                    status: 'on_leave',
                    staff_type: 'field',
                  },
                },
              },
              select: { user_id: true },
            });
            await tx.$executeRawUnsafe('SAVEPOINT assign_inactive_staff');
            await expect(
              verificationRepo.assignVerificationRequest(
                {
                  requestId: req3.id,
                  staffId: inactiveStaff.user_id,
                  actorUserId: modUser.user_id,
                  priority: 'normal',
                },
                tx,
              ),
            ).rejects.toMatchObject({
              code: 'STAFF_INACTIVE',
              category: 'VALIDATION',
            });
            await tx.$executeRawUnsafe(
              'ROLLBACK TO SAVEPOINT assign_inactive_staff',
            );

            // Non-owner landlord cannot cancel, and unassigned staff cannot verify/reject.
            await tx.$executeRawUnsafe('SAVEPOINT deny_non_owner_cancel');
            await expect(
              verificationRepo.cancelVerificationRequest(
                {
                  requestId: req3.id,
                  actorUserId: modUser.user_id,
                  accessMode: 'owner',
                  cancelledAt: new Date(),
                },
                tx,
              ),
            ).rejects.toMatchObject({
              code: 'VERIFICATION_ACCESS_DENIED',
              category: 'FORBIDDEN',
            });
            await tx.$executeRawUnsafe(
              'ROLLBACK TO SAVEPOINT deny_non_owner_cancel',
            );

            await tx.$executeRawUnsafe(
              'SAVEPOINT deny_unassigned_staff_verify',
            );
            await expect(
              verificationRepo.completeVerificationWithReport(
                {
                  requestId: req2.id,
                  actorUserId: inactiveStaff.user_id,
                  isPrivileged: false,
                  verificationDate: new Date(),
                },
                tx,
              ),
            ).rejects.toMatchObject({
              code: 'VERIFICATION_ACCESS_DENIED',
              category: 'FORBIDDEN',
            });
            await tx.$executeRawUnsafe(
              'ROLLBACK TO SAVEPOINT deny_unassigned_staff_verify',
            );

            await tx.$executeRawUnsafe('SAVEPOINT verify_pending_invalid');
            await expect(
              verificationRepo.completeVerificationWithReport(
                {
                  requestId: req3.id,
                  actorUserId: modUser.user_id,
                  isPrivileged: true,
                  verificationDate: new Date(),
                },
                tx,
              ),
            ).rejects.toMatchObject({
              code: 'INVALID_VERIFICATION_TRANSITION',
              category: 'UNPROCESSABLE',
            });
            await tx.$executeRawUnsafe(
              'ROLLBACK TO SAVEPOINT verify_pending_invalid',
            );

            const completed =
              await verificationRepo.completeVerificationWithReport(
                {
                  requestId: req2.id,
                  actorUserId: staffUser.user_id,
                  isPrivileged: false,
                  verificationDate: new Date('2026-12-11T12:00:00.000Z'),
                  findings: 'Matches rooms and photos',
                },
                tx,
              );

            expect(completed.status).toBe('completed');
            expect(completed.apartment_verifications?.result).toBe('passed');
            const assignment2Row = await tx.staff_assignments.findUnique({
              where: { assignment_id: assignment2Id },
              select: { work_status: true, outcome_summary: true },
            });
            expect(assignment2Row).toEqual({
              work_status: 'completed',
              outcome_summary: 'Matches rooms and photos',
            });
            const assignment2Events = await tx.assignment_events.findMany({
              where: { assignment_id: assignment2Id },
              orderBy: { event_id: 'asc' },
              select: { event_type: true, to_status: true },
            });
            expect(assignment2Events).toEqual([
              { event_type: 'created', to_status: 'assigned' },
              { event_type: 'completed', to_status: 'completed' },
            ]);

            // Cancelling an already-completed request fails with INVALID_VERIFICATION_TRANSITION.
            await tx.$executeRawUnsafe('SAVEPOINT cancel_completed_invalid');
            await expect(
              verificationRepo.cancelVerificationRequest(
                {
                  requestId: req2.id,
                  actorUserId: landlordUser.user_id,
                  accessMode: 'owner',
                  cancelledAt: new Date(),
                },
                tx,
              ),
            ).rejects.toMatchObject({
              code: 'INVALID_VERIFICATION_TRANSITION',
              category: 'UNPROCESSABLE',
            });
            await tx.$executeRawUnsafe(
              'ROLLBACK TO SAVEPOINT cancel_completed_invalid',
            );

            // 4. Keyset & verified record reads.
            const modPage1 =
              await verificationRepo.findModerationVerificationRequestsKeyset({
                apartmentId: apartment.id,
                limit: 1,
              });
            expect(modPage1.items).toHaveLength(1);
            expect(modPage1.nextCursor).not.toBeNull();

            const modPage2 =
              await verificationRepo.findModerationVerificationRequestsKeyset({
                apartmentId: apartment.id,
                cursor: modPage1.nextCursor ?? undefined,
                limit: 1,
              });
            expect(modPage2.items).toHaveLength(1);

            const staffPage =
              await verificationRepo.findStaffVerificationRequestsKeyset({
                staffId: staffUser.user_id,
                status: 'completed',
                limit: 10,
              });
            expect(staffPage.items).toHaveLength(1);
            expect(staffPage.items[0]?.id).toBe(req2.id);

            const accessRow =
              await verificationRepo.findVerificationRequestAccessById(
                req2.id,
                tx,
              );
            expect(accessRow?.apartments.landlord_id).toBe(
              landlordUser.user_id,
            );
            expect(accessRow?.staff_assignments?.staff_id).toBe(
              staffUser.user_id,
            );
            expect(accessRow?.apartment_verifications?.result).toBe('passed');

            const verifications =
              await verificationRepo.findApartmentVerifications(apartment.id);
            expect(verifications).toHaveLength(1);
            expect(verifications[0]?.request_id).toBe(req2.id);

            const latest =
              await verificationRepo.findLatestApartmentVerification(
                apartment.id,
              );
            expect(latest?.request_id).toBe(req2.id);

            throw new RollbackTransactionSignal();
          },
          { maxWait: 10_000, timeout: 30_000 },
        );
      } catch (error: unknown) {
        if (!(error instanceof RollbackTransactionSignal)) {
          throw error;
        }
      }
    });
  });
});
