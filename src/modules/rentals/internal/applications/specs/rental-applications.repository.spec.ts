import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../../../platform/database/prisma.service.js';
import { RentalApplicationsRepository } from '../rental-applications.repository.js';

describe('RentalApplicationsRepository', () => {
  const start = new Date('2027-02-01T00:00:00.000Z');
  const end = new Date('2027-07-01T00:00:00.000Z');

  it('delegates runInTransaction and creates application with explicit select', async () => {
    const create = vi.fn().mockResolvedValue({ id: 77n, status: 'pending' });
    const fakeTx = { rental_applications: { create } };
    const prismaMock = {
      $transaction: vi.fn(
        async (callback: (tx: typeof fakeTx) => Promise<unknown>) =>
          callback(fakeTx),
      ),
      rental_applications: { create: vi.fn() },
    };

    const repo = new RentalApplicationsRepository(
      prismaMock as unknown as PrismaService,
    );

    const created = await repo.runInTransaction((tx) =>
      repo.createApplication(
        {
          userId: 10n,
          listingId: 50n,
          requestedStart: start,
          requestedEnd: end,
          note: 'Looking for 5 months',
        },
        tx,
      ),
    );

    expect(created).toEqual({ id: 77n, status: 'pending' });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          user_id: 10n,
          listing_id: 50n,
          assignment_id: null,
          status: 'pending',
          requested_start: start,
          requested_end: end,
          note: 'Looking for 5 months',
        },
        select: expect.objectContaining({
          id: true,
          status: true,
          listings: expect.any(Object),
        }),
      }),
    );
  });

  it('paginates keyset feeds with take + 1 and short-circuits empty staff assignmentIds', async () => {
    const t1 = new Date('2027-01-03T00:00:00.000Z');
    const t2 = new Date('2027-01-02T00:00:00.000Z');
    const t3 = new Date('2027-01-01T00:00:00.000Z');

    const findMany = vi.fn().mockResolvedValue([
      { id: 3n, created_at: t1 },
      { id: 2n, created_at: t2 },
      { id: 1n, created_at: t3 },
    ]);

    const repo = new RentalApplicationsRepository({
      rental_applications: { findMany },
    } as unknown as PrismaService);

    const myPage = await repo.findMyApplicationsKeyset({
      userId: 10n,
      limit: 2,
    });
    expect(myPage.items).toHaveLength(2);
    expect(myPage.nextCursor).toEqual({ afterCreatedAt: t2, afterId: 2n });

    await repo.findStaffApplicationsKeyset({
      staffId: 30n,
      limit: 25,
    });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          staff_assignments: {
            is: { staff_id: 30n, concern_code: 'application' },
          },
        },
      }),
    );

    await repo.findModerationApplicationsKeyset({
      unassigned: true,
      limit: 25,
    });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          AND: [{ status: 'landlord_approved' }, { assignment_id: null }],
        },
      }),
    );
    expect(findMany).toHaveBeenCalledTimes(3);
  });

  it('guards status transitions and assignment attachment atomically', async () => {
    const updateMany = vi
      .fn()
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    const findUnique = vi
      .fn()
      .mockResolvedValueOnce({ status: 'approved' })
      .mockResolvedValueOnce({ status: 'pending', assignment_id: null });
    const findUniqueOrThrow = vi
      .fn()
      .mockResolvedValue({ id: 77n, status: 'landlord_approved' });

    const repo = new RentalApplicationsRepository({
      rental_applications: { updateMany, findUnique, findUniqueOrThrow },
    } as unknown as PrismaService);

    await expect(
      repo.updateStatus({
        applicationId: 77n,
        expectedStatus: 'pending',
        nextStatus: 'landlord_approved',
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_APPLICATION_TRANSITION',
      category: 'CONFLICT',
    });

    await expect(
      repo.updateStatus({
        applicationId: 77n,
        expectedStatus: 'pending',
        nextStatus: 'landlord_approved',
      }),
    ).resolves.toMatchObject({ id: 77n, status: 'landlord_approved' });

    await expect(
      repo.setAssignmentId({ applicationId: 77n, assignmentId: 90n }),
    ).rejects.toMatchObject({
      code: 'APPLICATION_NOT_LANDLORD_APPROVED',
      category: 'CONFLICT',
    });
  });

  it('maps P2002 unique, P2003 foreign key, 23514 check, and P2025 not-found Prisma errors', async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce({
        code: 'P2002',
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23505',
              constraint: 'uq_rental_applications_open_user_listing',
            },
          },
        },
      })
      .mockRejectedValueOnce({
        code: 'P2003',
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23503',
              constraint: 'fk_rental_applications_listing',
            },
          },
        },
      })
      .mockRejectedValueOnce({
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23514',
              constraint: 'chk_rental_applications_window',
            },
          },
        },
      });

    const updateMany = vi.fn().mockRejectedValueOnce({ code: 'P2025' });

    const repo = new RentalApplicationsRepository({
      rental_applications: { create, updateMany },
    } as unknown as PrismaService);

    const input = {
      userId: 10n,
      listingId: 50n,
      requestedStart: start,
      requestedEnd: end,
    };

    await expect(repo.createApplication(input)).rejects.toMatchObject({
      code: 'OPEN_APPLICATION_EXISTS',
      category: 'CONFLICT',
    });
    await expect(repo.createApplication(input)).rejects.toMatchObject({
      code: 'LISTING_NOT_FOUND',
      category: 'NOT_FOUND',
    });
    await expect(repo.createApplication(input)).rejects.toMatchObject({
      code: 'INVALID_APPLICATION_WINDOW',
      category: 'VALIDATION',
    });
    await expect(
      repo.setAssignmentId({ applicationId: 77n, assignmentId: 90n }),
    ).rejects.toMatchObject({
      code: 'APPLICATION_NOT_FOUND',
      category: 'NOT_FOUND',
    });
  });
});
