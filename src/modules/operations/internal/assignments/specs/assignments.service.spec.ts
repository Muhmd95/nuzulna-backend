import type { Logger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import { AssignmentsRepository } from '../assignments.repository.js';
import { AssignmentsService } from '../assignments.service.js';
import type { AssignmentRecord } from '../assignments.types.js';

const MOD_ACTOR: AuthenticatedUser = {
  userId: '10',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'moderator',
  roles: ['moderator'],
};

const STAFF_ACTOR: AuthenticatedUser = {
  userId: '18',
  sessionId: '22222222-2222-4222-8222-222222222222',
  roleType: 'staff',
  roles: ['staff'],
};

function makeAssignmentRecord(
  overrides: Partial<AssignmentRecord> = {},
): AssignmentRecord {
  const now = new Date('2026-12-10T18:00:00.000Z');
  return {
    assignment_id: 45n,
    concern_code: 'verification',
    work_status: 'assigned',
    priority: 'high',
    staff_id: 18n,
    assigned_by_mod_id: 10n,
    scheduled_start: null,
    scheduled_end: null,
    due_at: null,
    assigned_at: now,
    accepted_at: null,
    started_at: null,
    completed_at: null,
    closed_at: null,
    closure_reason: null,
    notes: 'Check kitchen',
    outcome_summary: null,
    row_version: 1,
    created_at: now,
    updated_at: now,
    staff: {
      staff_type: 'field',
      users: {
        user_name: 'karim_h',
        profiles: { display_name: 'Karim Hassan' },
      },
    },
    ...overrides,
  };
}

describe('AssignmentsService', () => {
  function createSut() {
    const repositoryMock = {
      getModeratorDashboardData: vi.fn(),
      createAssignment: vi.fn(),
      findAssignments: vi.fn(),
      findAssignmentSummariesByStaff: vi.fn(),
      findAssignmentById: vi.fn(),
      updateAssignment: vi.fn(),
      reassignAssignment: vi.fn(),
      cancelAssignment: vi.fn(),
      completeAssignmentFromFacade: vi.fn(),
      transitionAssignmentByStaff: vi.fn(),
      findAssignmentEvents: vi.fn(),
    };
    const loggerMock = { log: vi.fn(), debug: vi.fn(), warn: vi.fn() };
    const service = new AssignmentsService(
      repositoryMock as unknown as AssignmentsRepository,
      loggerMock as unknown as Logger,
    );
    return { service, repositoryMock, loggerMock };
  }

  it('builds moderator dashboard payload from repository data', async () => {
    const { service, repositoryMock } = createSut();
    const createdAt = new Date('2026-12-10T18:45:00.000Z');
    repositoryMock.getModeratorDashboardData.mockResolvedValue({
      activeTasksCount: 9,
      activeTasksPreview: [
        {
          assignment_id: 45n,
          concern_code: 'verification',
          work_status: 'assigned',
          priority: 'high',
          staff_id: 18n,
          scheduled_start: null,
          due_at: null,
          created_at: createdAt,
          staff: {
            staff_type: 'field',
            users: {
              user_name: 'karim_h',
              profiles: { display_name: 'Karim Hassan' },
            },
          },
        },
      ],
      activeStaffCounts: { total: 6, field: 4, office: 2 },
      activeStaffPreview: [
        {
          staff_id: 18n,
          user_name: 'karim_h',
          display_name: 'Karim Hassan',
          job_title: 'Field Inspector',
          staff_type: 'field',
          working_hours: 40,
          active_assignments_count: 1,
          in_progress_count: 0,
        },
      ],
    });

    const result = await service.getDashboard(MOD_ACTOR);

    expect(repositoryMock.getModeratorDashboardData).toHaveBeenCalledWith(10n);
    expect(result).toEqual({
      active_tasks_count: 9,
      active_tasks_preview: [
        {
          assignment_id: '45',
          concern_code: 'verification',
          work_status: 'assigned',
          priority: 'high',
          staff_id: '18',
          staff_name: 'Karim Hassan',
          staff_type: 'field',
          scheduled_start: null,
          due_at: null,
          created_at: createdAt.toISOString(),
        },
      ],
      active_staff_counts: { total: 6, field: 4, office: 2 },
      active_staff_preview: [
        {
          staff_id: '18',
          user_name: 'karim_h',
          display_name: 'Karim Hassan',
          job_title: 'Field Inspector',
          staff_type: 'field',
          working_hours: 40,
          active_assignments_count: 1,
          in_progress_count: 0,
        },
      ],
    });
  });

  it('creates an assignment and maps string IDs and ISO dates', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.createAssignment.mockResolvedValue(makeAssignmentRecord());

    const created = await service.createAssignment(MOD_ACTOR, {
      staff_id: '18',
      concern_code: 'verification',
      priority: 'high',
      notes: 'Check kitchen',
    });

    expect(repositoryMock.createAssignment).toHaveBeenCalledWith({
      staffId: 18n,
      assignedByModId: 10n,
      actorUserId: 10n,
      concernCode: 'verification',
      priority: 'high',
      notes: 'Check kitchen',
    });
    expect(created.assignment_id).toBe('45');
    expect(created.staff_name).toBe('Karim Hassan');
    expect(created.assigned_by_mod_id).toBe('10');
  });

  it('blocks staff members from viewing assignments belonging to another staff member', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.findAssignmentById.mockResolvedValue({
      assignment: makeAssignmentRecord({ staff_id: 99n }),
      latestEvent: null,
    });

    await expect(
      service.getAssignmentById(STAFF_ACTOR, '45'),
    ).rejects.toMatchObject({
      code: 'ASSIGNMENT_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });
  });

  it('combines active and work_status filters cleanly when listing assignments', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.findAssignments.mockResolvedValue({
      items: [],
      hasMore: false,
    });

    await service.listAssignments(MOD_ACTOR, {
      mine: true,
      active: true,
      limit: 20,
    });

    expect(repositoryMock.findAssignments).toHaveBeenCalledWith({
      limit: 20,
      assignedByModId: 10n,
      workStatuses: ['assigned', 'accepted', 'in_progress'],
    });
  });

  it('executes staff lifecycle actions through repository', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.transitionAssignmentByStaff.mockResolvedValue(
      makeAssignmentRecord({ work_status: 'completed', row_version: 4 }),
    );

    const completed = await service.completeAssignment(STAFF_ACTOR, '45', {
      row_version: 3,
      outcome_summary: 'Inspection passed',
    });

    expect(repositoryMock.transitionAssignmentByStaff).toHaveBeenCalledWith({
      assignmentId: 45n,
      staffId: 18n,
      action: 'complete',
      rowVersion: 3,
      outcomeSummary: 'Inspection passed',
    });
    expect(completed.work_status).toBe('completed');
    expect(completed.row_version).toBe(4);
  });

  it('cancels, completes, and lists staff assignments for OperationsFacade', async () => {
    const { service, repositoryMock } = createSut();
    const fakeTx = {} as never;

    repositoryMock.cancelAssignment.mockResolvedValue(
      makeAssignmentRecord({ work_status: 'cancelled', row_version: 2 }),
    );
    const cancelled = await service.cancelAssignmentFromFacade(
      {
        assignmentId: 45n,
        actorUserId: 10n,
        closureReason: 'Verification request withdrawn',
      },
      fakeTx,
    );
    expect(repositoryMock.cancelAssignment).toHaveBeenCalledWith(
      {
        assignmentId: 45n,
        actorUserId: 10n,
        closureReason: 'Verification request withdrawn',
        idempotentIfCancelled: true,
      },
      fakeTx,
    );
    expect(cancelled.workStatus).toBe('cancelled');

    repositoryMock.completeAssignmentFromFacade.mockResolvedValue(
      makeAssignmentRecord({ work_status: 'completed', row_version: 3 }),
    );
    const completed = await service.completeAssignmentFromFacade(
      {
        assignmentId: 45n,
        actorUserId: 18n,
        outcomeSummary: 'Verification passed',
      },
      fakeTx,
    );
    expect(repositoryMock.completeAssignmentFromFacade).toHaveBeenCalledWith(
      {
        assignmentId: 45n,
        actorUserId: 18n,
        outcomeSummary: 'Verification passed',
      },
      fakeTx,
    );
    expect(completed.workStatus).toBe('completed');

    repositoryMock.findAssignmentSummariesByStaff.mockResolvedValue([
      makeAssignmentRecord({ assignment_id: 45n, work_status: 'assigned' }),
    ]);
    const list = await service.listStaffAssignmentsForFacade({
      staffId: 18n,
      concernCode: 'verification',
      workStatuses: ['assigned', 'in_progress'],
    });
    expect(repositoryMock.findAssignmentSummariesByStaff).toHaveBeenCalledWith({
      staffId: 18n,
      concernCode: 'verification',
      workStatuses: ['assigned', 'in_progress'],
    });
    expect(list).toHaveLength(1);
    expect(list[0]?.assignmentId).toBe(45n);
  });
});
