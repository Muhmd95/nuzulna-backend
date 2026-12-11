import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../../../platform/database/prisma.service.js';
import { AssignmentsRepository } from '../assignments.repository.js';

describe('AssignmentsRepository', () => {
  function createSut() {
    const prismaMock = {
      $transaction: vi.fn(
        async (callback: (tx: typeof prismaMock) => Promise<unknown>) =>
          callback(prismaMock),
      ),
      staff: { findUnique: vi.fn() },
      staff_assignments: {
        count: vi.fn(),
        create: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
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

  it('rejects assignment creation when staff specialization does not match concern_code', async () => {
    const { repository, prismaMock } = createSut();
    prismaMock.staff.findUnique.mockResolvedValue({
      staff_id: 18n,
      status: 'active',
      staff_type: 'office',
      users: {
        account_status: 'active',
        user_name: 'sara',
        profiles: null,
      },
    });

    await expect(
      repository.createAssignment({
        staffId: 18n,
        assignedByModId: 10n,
        actorUserId: 10n,
        concernCode: 'verification',
        priority: 'normal',
      }),
    ).rejects.toMatchObject({
      code: 'STAFF_TYPE_MISMATCH',
      category: 'VALIDATION',
    });
    expect(prismaMock.staff_assignments.create).not.toHaveBeenCalled();
  });

  it('rejects assignment creation when staff is inactive', async () => {
    const { repository, prismaMock } = createSut();
    prismaMock.staff.findUnique.mockResolvedValue({
      staff_id: 18n,
      status: 'on_leave',
      staff_type: 'field',
      users: {
        account_status: 'active',
        user_name: 'karim',
        profiles: null,
      },
    });

    await expect(
      repository.createAssignment({
        staffId: 18n,
        concernCode: 'viewing',
        priority: 'normal',
      }),
    ).rejects.toMatchObject({
      code: 'STAFF_INACTIVE',
      category: 'VALIDATION',
    });
  });

  it('rejects conflicting scheduled time slots with 409 STAFF_SCHEDULE_CONFLICT', async () => {
    const { repository, prismaMock } = createSut();
    prismaMock.staff.findUnique.mockResolvedValue({
      staff_id: 18n,
      status: 'active',
      staff_type: 'field',
      users: {
        account_status: 'active',
        user_name: 'karim',
        profiles: null,
      },
    });
    prismaMock.staff_assignments.count.mockResolvedValue(1);

    await expect(
      repository.createAssignment({
        staffId: 18n,
        concernCode: 'verification',
        priority: 'normal',
        scheduledStart: new Date('2026-12-11T10:00:00.000Z'),
        scheduledEnd: new Date('2026-12-11T11:00:00.000Z'),
      }),
    ).rejects.toMatchObject({
      code: 'STAFF_SCHEDULE_CONFLICT',
      category: 'CONFLICT',
    });
  });

  it('creates assignment and initial event in one nested write without opening an extra transaction', async () => {
    const { repository, prismaMock } = createSut();
    prismaMock.staff.findUnique.mockResolvedValue({
      staff_id: 18n,
      status: 'active',
      staff_type: 'field',
      users: { account_status: 'active', user_name: 'karim', profiles: null },
    });
    prismaMock.staff_assignments.create.mockResolvedValue({
      assignment_id: 45n,
    });

    await repository.createAssignment({
      staffId: 18n,
      assignedByModId: 10n,
      actorUserId: 10n,
      concernCode: 'verification',
      priority: 'high',
      notes: 'Inspect kitchen',
    });

    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(prismaMock.staff_assignments.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          staff_id: 18n,
          assigned_by_mod_id: 10n,
          concern_code: 'verification',
          assignment_events: {
            create: expect.objectContaining({
              event_type: 'created',
              to_status: 'assigned',
              to_staff_id: 18n,
              actor_user_id: 10n,
            }),
          },
        }),
      }),
    );
  });

  it('uses $transaction around schedule-conflict check + write when scheduled window is provided', async () => {
    const { repository, prismaMock } = createSut();
    prismaMock.staff.findUnique.mockResolvedValue({
      staff_id: 18n,
      status: 'active',
      staff_type: 'field',
      users: { account_status: 'active', user_name: 'karim', profiles: null },
    });
    prismaMock.staff_assignments.count.mockResolvedValue(0);
    prismaMock.staff_assignments.create.mockResolvedValue({
      assignment_id: 46n,
    });

    await repository.createAssignment({
      staffId: 18n,
      assignedByModId: 10n,
      actorUserId: 10n,
      concernCode: 'viewing',
      priority: 'normal',
      scheduledStart: new Date('2026-12-11T10:00:00.000Z'),
      scheduledEnd: new Date('2026-12-11T11:00:00.000Z'),
    });

    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(prismaMock.staff_assignments.count).toHaveBeenCalledTimes(1);
    expect(prismaMock.staff_assignments.create).toHaveBeenCalledTimes(1);
  });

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

  it('prevents reassigning to the same staff member with 409 SAME_STAFF_REASSIGNMENT', async () => {
    const { repository, prismaMock } = createSut();
    prismaMock.staff_assignments.findUnique.mockResolvedValue({
      assignment_id: 45n,
      concern_code: 'verification',
      work_status: 'declined',
      staff_id: 18n,
      row_version: 2,
      scheduled_start: null,
      scheduled_end: null,
    });
    prismaMock.staff.findUnique.mockResolvedValue({
      staff_id: 18n,
      status: 'active',
      staff_type: 'field',
      users: { account_status: 'active', user_name: 'karim', profiles: null },
    });

    await expect(
      repository.reassignAssignment({
        assignmentId: 45n,
        actorUserId: 10n,
        toStaffId: 18n,
        reason: 'Retry',
        rowVersion: 2,
      }),
    ).rejects.toMatchObject({
      code: 'SAME_STAFF_REASSIGNMENT',
      category: 'CONFLICT',
    });
  });

  it('cancels assignment inside external transaction and stays idempotent when already cancelled via facade', async () => {
    const { repository, prismaMock } = createSut();
    const externalTx = {
      staff_assignments: {
        findUnique: vi.fn(),
        update: vi.fn(),
      },
    };

    externalTx.staff_assignments.findUnique.mockResolvedValueOnce({
      assignment_id: 45n,
      work_status: 'cancelled',
      row_version: 2,
    });
    const alreadyCancelled = await repository.cancelAssignment(
      {
        assignmentId: 45n,
        actorUserId: 10n,
        closureReason: 'Already withdrawn',
        idempotentIfCancelled: true,
      },
      externalTx as never,
    );
    expect(alreadyCancelled.work_status).toBe('cancelled');
    expect(externalTx.staff_assignments.update).not.toHaveBeenCalled();

    externalTx.staff_assignments.findUnique.mockResolvedValueOnce({
      assignment_id: 45n,
      work_status: 'assigned',
      row_version: 2,
    });
    externalTx.staff_assignments.update.mockResolvedValueOnce({
      assignment_id: 45n,
      work_status: 'cancelled',
      row_version: 3,
    });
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
    expect(prismaMock.staff_assignments.findUnique).not.toHaveBeenCalled();
    expect(externalTx.staff_assignments.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { assignment_id: 45n, row_version: 2 },
        data: expect.objectContaining({
          work_status: 'cancelled',
          closure_reason: 'Request cancelled',
        }),
      }),
    );
  });

  it('completes active assignments via facade, treats already completed as idempotent, and rejects closed states', async () => {
    const { repository } = createSut();
    const externalTx = {
      staff_assignments: {
        findUnique: vi.fn(),
        update: vi.fn(),
      },
    };

    externalTx.staff_assignments.findUnique.mockResolvedValueOnce({
      assignment_id: 45n,
      work_status: 'completed',
      row_version: 3,
    });
    const idempotent = await repository.completeAssignmentFromFacade(
      {
        assignmentId: 45n,
        actorUserId: 18n,
        outcomeSummary: 'Passed',
      },
      externalTx as never,
    );
    expect(idempotent.work_status).toBe('completed');
    expect(externalTx.staff_assignments.update).not.toHaveBeenCalled();

    externalTx.staff_assignments.findUnique.mockResolvedValueOnce({
      assignment_id: 45n,
      work_status: 'declined',
      row_version: 2,
    });
    await expect(
      repository.completeAssignmentFromFacade(
        { assignmentId: 45n, actorUserId: 10n },
        externalTx as never,
      ),
    ).rejects.toMatchObject({
      code: 'INVALID_ASSIGNMENT_TRANSITION',
      category: 'CONFLICT',
    });

    externalTx.staff_assignments.findUnique.mockResolvedValueOnce({
      assignment_id: 45n,
      work_status: 'assigned',
      outcome_summary: null,
      row_version: 1,
    });
    externalTx.staff_assignments.update.mockResolvedValueOnce({
      assignment_id: 45n,
      work_status: 'completed',
      row_version: 2,
    });
    const completed = await repository.completeAssignmentFromFacade(
      {
        assignmentId: 45n,
        actorUserId: 10n,
        outcomeSummary: 'Approved by moderator',
      },
      externalTx as never,
    );
    expect(completed.work_status).toBe('completed');
    expect(externalTx.staff_assignments.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { assignment_id: 45n, row_version: 1 },
        data: expect.objectContaining({
          work_status: 'completed',
          outcome_summary: 'Approved by moderator',
          assignment_events: {
            create: expect.objectContaining({
              event_type: 'completed',
              from_status: 'assigned',
              to_status: 'completed',
              actor_user_id: 10n,
              note: 'Approved by moderator',
            }),
          },
        }),
      }),
    );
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
