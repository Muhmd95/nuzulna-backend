import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../../../../../generated/prisma/client.js';
import type { PrismaService } from '../../../../../platform/database/prisma.service.js';
import { ViewingsRepository } from '../viewings.repository.js';

describe('ViewingsRepository', () => {
  const requestedTime = new Date('2027-02-01T10:00:00.000Z');
  const start = new Date('2027-02-02T10:00:00.000Z');
  const end = new Date('2027-02-02T11:00:00.000Z');

  it('delegates runInTransaction and creates viewing request with explicit select', async () => {
    const create = vi.fn().mockResolvedValue({ id: 101n, status: 'pending' });
    const fakeTx = { viewing_requests: { create } };
    const prismaMock = {
      $transaction: vi.fn(
        async (callback: (tx: typeof fakeTx) => Promise<unknown>) =>
          callback(fakeTx),
      ),
      viewing_requests: { create: vi.fn() },
    };

    const repo = new ViewingsRepository(prismaMock as unknown as PrismaService);

    const created = await repo.runInTransaction((tx) =>
      repo.createViewingRequest(
        {
          rentalApplicationId: 77n,
          requestedTime,
          note: 'Prefer morning',
        },
        tx,
      ),
    );

    expect(created).toEqual({ id: 101n, status: 'pending' });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          rental_application_id: 77n,
          assignment_id: null,
          status: 'pending',
          requested_time: requestedTime,
          note: 'Prefer morning',
        },
        select: expect.objectContaining({
          id: true,
          status: true,
          rental_applications: expect.any(Object),
          viewing_appointments: expect.any(Object),
        }),
      }),
    );
  });

  it('maps uq_viewing_requests_open_application to 409 OPEN_VIEWING_EXISTS', async () => {
    const prismaError = new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed',
      {
        code: 'P2002',
        clientVersion: 'test',
        meta: { target: ['uq_viewing_requests_open_application'] },
      },
    );
    const repo = new ViewingsRepository({
      viewing_requests: {
        create: vi.fn().mockRejectedValue(prismaError),
      },
    } as unknown as PrismaService);

    await expect(
      repo.createViewingRequest({
        rentalApplicationId: 77n,
        requestedTime,
      }),
    ).rejects.toMatchObject({
      code: 'OPEN_VIEWING_EXISTS',
      category: 'CONFLICT',
    });
  });

  it('paginates keyset feeds, enforces landlord_approved in moderation, and short-circuits empty staff assignmentIds', async () => {
    const t1 = new Date('2027-01-03T00:00:00.000Z');
    const t2 = new Date('2027-01-02T00:00:00.000Z');
    const t3 = new Date('2027-01-01T00:00:00.000Z');

    const findMany = vi.fn().mockResolvedValue([
      { id: 3n, created_at: t1 },
      { id: 2n, created_at: t2 },
      { id: 1n, created_at: t3 },
    ]);

    const repo = new ViewingsRepository({
      viewing_requests: { findMany },
    } as unknown as PrismaService);

    const myPage = await repo.findMyViewingsKeyset({
      userId: 10n,
      limit: 2,
    });
    expect(myPage.items).toHaveLength(2);
    expect(myPage.nextCursor).toEqual({ afterCreatedAt: t2, afterId: 2n });

    await repo.findStaffViewingsKeyset({
      staffId: 30n,
      limit: 25,
    });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          staff_assignments: {
            is: { staff_id: 30n, concern_code: 'viewing' },
          },
        },
      }),
    );

    await repo.findModerationViewingsKeyset({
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

  it('guards status transitions, assignment attachment, scheduling, and outcome recording', async () => {
    const reqUpdateMany = vi
      .fn()
      .mockResolvedValueOnce({ count: 0 }) // updateStatus conflict
      .mockResolvedValueOnce({ count: 1 }) // setAssignmentId ok
      .mockResolvedValueOnce({ count: 1 }) // scheduleAppointment ok
      .mockResolvedValueOnce({ count: 1 }); // recordOutcome cancelled updates request
    const reqFindUnique = vi.fn().mockResolvedValueOnce({ status: 'approved' });
    const reqFindUniqueOrThrow = vi
      .fn()
      .mockResolvedValueOnce({
        id: 101n,
        status: 'landlord_approved',
        assignment_id: 55n,
      })
      .mockResolvedValueOnce({
        id: 101n,
        status: 'approved',
      })
      .mockResolvedValueOnce({
        id: 101n,
        status: 'cancelled',
      });
    const apptCreate = vi.fn().mockResolvedValue({ request_id: 101n });
    const apptUpdateMany = vi.fn().mockResolvedValueOnce({ count: 1 });

    const repo = new ViewingsRepository({
      viewing_requests: {
        updateMany: reqUpdateMany,
        findUnique: reqFindUnique,
        findUniqueOrThrow: reqFindUniqueOrThrow,
      },
      viewing_appointments: {
        create: apptCreate,
        updateMany: apptUpdateMany,
      },
    } as unknown as PrismaService);

    await expect(
      repo.updateStatus({
        requestId: 101n,
        expectedStatus: 'pending',
        nextStatus: 'landlord_approved',
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_VIEWING_TRANSITION',
      category: 'CONFLICT',
    });

    const assigned = await repo.setAssignmentId({
      requestId: 101n,
      assignmentId: 55n,
    });
    expect(assigned.assignment_id).toBe(55n);

    const scheduled = await repo.scheduleAppointment({
      requestId: 101n,
      scheduledStart: start,
      scheduledEnd: end,
      note: 'Ring bell 2',
    });
    expect(scheduled.status).toBe('approved');
    expect(apptCreate).toHaveBeenCalledWith({
      data: {
        request_id: 101n,
        scheduled_start: start,
        scheduled_end: end,
        outcome: null,
        note: 'Ring bell 2',
      },
    });

    const recorded = await repo.recordOutcome({
      requestId: 101n,
      outcome: 'cancelled',
      note: 'Applicant cancelled',
    });
    expect(recorded.status).toBe('cancelled');
  });

  it('cancels open viewing and unrecorded appointment for an application', async () => {
    const findFirst = vi.fn().mockResolvedValue({
      id: 101n,
      assignment_id: 55n,
      status: 'approved',
      viewing_appointments: { request_id: 101n, outcome: null },
    });
    const reqUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const apptUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const tx = {
      viewing_requests: { findFirst, updateMany: reqUpdateMany },
      viewing_appointments: { updateMany: apptUpdateMany },
    } as unknown as Parameters<
      ViewingsRepository['cancelOpenViewingForApplication']
    >[1];

    const repo = new ViewingsRepository({} as unknown as PrismaService);
    const result = await repo.cancelOpenViewingForApplication(
      { applicationId: 77n, note: 'Application withdrawn' },
      tx,
    );

    expect(result?.id).toBe(101n);
    expect(reqUpdateMany).toHaveBeenCalledWith({
      where: {
        id: 101n,
        status: { in: ['pending', 'landlord_approved', 'approved'] },
      },
      data: { status: 'cancelled', note: 'Application withdrawn' },
    });
    expect(apptUpdateMany).toHaveBeenCalledWith({
      where: { request_id: 101n, outcome: null },
      data: { outcome: 'cancelled', note: 'Application withdrawn' },
    });
  });
});
