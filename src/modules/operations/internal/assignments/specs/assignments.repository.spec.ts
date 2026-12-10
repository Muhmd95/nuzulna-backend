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
});
