import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../../../platform/database/prisma.service.js';
import { AssignmentsRepository } from '../assignments.repository.js';

describe('AssignmentsRepository', () => {
  function createSut() {
    const prismaMock = {
      $queryRaw: vi.fn(),
      $transaction: vi.fn(
        async (callback: (tx: typeof prismaMock) => Promise<unknown>) =>
          callback(prismaMock),
      ),
      staff_assignments: {
        count: vi.fn(),
        create: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
        findUniqueOrThrow: vi.fn(),
        update: vi.fn(),
      },
      assignment_events: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
      },
      v_moderator_staff_directory: {
        groupBy: vi.fn(),
        findMany: vi.fn(),
      },
    };

    const repository = new AssignmentsRepository(
      prismaMock as unknown as PrismaService,
    );
    return { repository, prismaMock };
  }

  it('rejects stale row_version on staff transition with 409 ASSIGNMENT_VERSION_CONFLICT', async () => {
    const { repository, prismaMock } = createSut();
    prismaMock.staff_assignments.findUnique.mockResolvedValue({
      assignment_id: 45n,
      concern_code: 'verification',
      work_status: 'assigned',
      staff_id: 18n,
      row_version: 2,
      scheduled_start: null,
      scheduled_end: null,
    });

    await expect(
      repository.transitionAssignmentByStaff({
        assignmentId: 45n,
        staffId: 18n,
        action: 'accept',
        rowVersion: 1,
      }),
    ).rejects.toMatchObject({
      code: 'ASSIGNMENT_VERSION_CONFLICT',
      category: 'CONFLICT',
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('maps concurrent P2025 on atomic update to 409 ASSIGNMENT_VERSION_CONFLICT', async () => {
    const { repository, prismaMock } = createSut();
    prismaMock.staff_assignments.findUnique.mockResolvedValue({
      assignment_id: 45n,
      concern_code: 'verification',
      work_status: 'assigned',
      staff_id: 18n,
      row_version: 1,
      scheduled_start: null,
      scheduled_end: null,
    });
    prismaMock.staff_assignments.update.mockRejectedValue({ code: 'P2025' });

    await expect(
      repository.transitionAssignmentByStaff({
        assignmentId: 45n,
        staffId: 18n,
        action: 'accept',
        rowVersion: 1,
      }),
    ).rejects.toMatchObject({
      code: 'ASSIGNMENT_VERSION_CONFLICT',
      category: 'CONFLICT',
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('cancels assignment via ops_cancel_staff_assignment inside external transaction and maps P0001 errors', async () => {
    const { repository, prismaMock } = createSut();
    const externalTx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockRejectedValueOnce({
          meta: {
            driverAdapterError: {
              cause: {
                originalCode: 'P0001',
                originalMessage: 'ASSIGNMENT_VERSION_CONFLICT',
              },
            },
          },
        }),
      staff_assignments: {
        findUniqueOrThrow: vi.fn().mockResolvedValueOnce({
          assignment_id: 45n,
          work_status: 'cancelled',
          row_version: 3,
        }),
      },
    };

    const updated = await repository.cancelAssignment(
      {
        assignmentId: 45n,
        actorUserId: 10n,
        closureReason: 'Request cancelled',
        idempotentIfCancelled: true,
      },
      externalTx as never,
    );
    expect(updated.work_status).toBe('cancelled');
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
    expect(externalTx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(externalTx.staff_assignments.findUniqueOrThrow).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { assignment_id: 45n },
      }),
    );

    await expect(
      repository.cancelAssignment(
        {
          assignmentId: 45n,
          actorUserId: 10n,
          closureReason: 'Stale',
          rowVersion: 1,
        },
        externalTx as never,
      ),
    ).rejects.toMatchObject({
      code: 'ASSIGNMENT_VERSION_CONFLICT',
      category: 'CONFLICT',
    });
  });

  it('lists staff assignment summaries filtered by staff, concern_code, and work_statuses', async () => {
    const { repository, prismaMock } = createSut();

    const empty = await repository.findAssignmentSummariesByStaff({
      staffId: 18n,
      workStatuses: [],
    });
    expect(empty).toEqual([]);
    expect(prismaMock.staff_assignments.findMany).not.toHaveBeenCalled();

    prismaMock.staff_assignments.findMany.mockResolvedValueOnce([
      { assignment_id: 45n, concern_code: 'verification' },
    ]);
    const rows = await repository.findAssignmentSummariesByStaff({
      staffId: 18n,
      concernCode: 'verification',
      workStatuses: ['assigned', 'in_progress'],
    });
    expect(rows).toHaveLength(1);
    expect(prismaMock.staff_assignments.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          staff_id: 18n,
          concern_code: 'verification',
          work_status: { in: ['assigned', 'in_progress'] },
        },
        orderBy: [{ created_at: 'desc' }, { assignment_id: 'desc' }],
      }),
    );
  });
});
