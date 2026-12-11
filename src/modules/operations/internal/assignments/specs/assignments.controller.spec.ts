import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import { AssignmentsController } from '../assignments.controller.js';
import type { AssignmentsService } from '../assignments.service.js';
import type {
  CancelAssignmentDto,
  CreateAssignmentDto,
  ListAssignmentEventsQueryDto,
  ListAssignmentsQueryDto,
  ListMyAssignmentsQueryDto,
  ReassignAssignmentDto,
  StaffCompleteAssignmentDto,
  StaffNoShowAssignmentDto,
  StaffTransitionReasonDto,
  StaffTransitionVersionDto,
  UpdateAssignmentDto,
} from '../dto/assignments.dto.js';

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

describe('AssignmentsController', () => {
  function createSut() {
    const serviceMock = {
      getDashboard: vi.fn(),
      getStaffDashboard: vi.fn(),
      listMyAssignments: vi.fn(),
      createAssignment: vi.fn(),
      listAssignments: vi.fn(),
      getAssignmentById: vi.fn(),
      updateAssignment: vi.fn(),
      reassignAssignment: vi.fn(),
      cancelAssignment: vi.fn(),
      listAssignmentEvents: vi.fn(),
      acceptAssignment: vi.fn(),
      declineAssignment: vi.fn(),
      startAssignment: vi.fn(),
      completeAssignment: vi.fn(),
      markNoShow: vi.fn(),
    };
    const controller = new AssignmentsController(
      serviceMock as unknown as AssignmentsService,
    );
    return { controller, serviceMock };
  }

  it('delegates moderator dashboard and dispatch endpoints to AssignmentsService', async () => {
    const { controller, serviceMock } = createSut();
    const createDto = {
      staff_id: '18',
      concern_code: 'verification',
      priority: 'normal',
    } as CreateAssignmentDto;
    const listQuery = { limit: 20 } as ListAssignmentsQueryDto;
    const updateDto = {
      row_version: 1,
      priority: 'high',
    } as UpdateAssignmentDto;
    const reassignDto = {
      to_staff_id: '22',
      reason: 'Unavailable',
      row_version: 1,
    } as ReassignAssignmentDto;
    const cancelDto = {
      closure_reason: 'Withdrawn',
      row_version: 2,
    } as CancelAssignmentDto;
    const eventsQuery = { limit: 20 } as ListAssignmentEventsQueryDto;

    await controller.getDashboard(MOD_ACTOR);
    await controller.getStaffDashboard(STAFF_ACTOR);
    await controller.createAssignment(MOD_ACTOR, createDto);
    await controller.listAssignments(MOD_ACTOR, listQuery);
    await controller.getAssignmentById(MOD_ACTOR, { assignmentId: '45' });
    await controller.updateAssignment(
      MOD_ACTOR,
      { assignmentId: '45' },
      updateDto,
    );
    await controller.reassignAssignment(
      MOD_ACTOR,
      { assignmentId: '45' },
      reassignDto,
    );
    await controller.cancelAssignment(
      MOD_ACTOR,
      { assignmentId: '45' },
      cancelDto,
    );
    await controller.listAssignmentEvents(
      MOD_ACTOR,
      { assignmentId: '45' },
      eventsQuery,
    );

    expect(serviceMock.getDashboard).toHaveBeenCalledWith(MOD_ACTOR);
    expect(serviceMock.createAssignment).toHaveBeenCalledWith(
      MOD_ACTOR,
      createDto,
    );
    expect(serviceMock.listAssignments).toHaveBeenCalledWith(
      MOD_ACTOR,
      listQuery,
    );
    expect(serviceMock.getAssignmentById).toHaveBeenCalledWith(MOD_ACTOR, '45');
    expect(serviceMock.updateAssignment).toHaveBeenCalledWith(
      MOD_ACTOR,
      '45',
      updateDto,
    );
    expect(serviceMock.reassignAssignment).toHaveBeenCalledWith(
      MOD_ACTOR,
      '45',
      reassignDto,
    );
    expect(serviceMock.cancelAssignment).toHaveBeenCalledWith(
      MOD_ACTOR,
      '45',
      cancelDto,
    );
    expect(serviceMock.listAssignmentEvents).toHaveBeenCalledWith(
      MOD_ACTOR,
      '45',
      eventsQuery,
    );
  });

  it('delegates staff work queue and lifecycle transition endpoints', async () => {
    const { controller, serviceMock } = createSut();
    const myQuery = { limit: 20 } as ListMyAssignmentsQueryDto;
    const versionDto = { row_version: 1 } as StaffTransitionVersionDto;
    const reasonDto = {
      row_version: 1,
      closure_reason: 'Busy',
    } as StaffTransitionReasonDto;
    const completeDto = {
      row_version: 3,
      outcome_summary: 'Verified OK',
    } as StaffCompleteAssignmentDto;
    const noShowDto = {
      row_version: 2,
      closure_reason: 'Landlord absent',
    } as StaffNoShowAssignmentDto;

    await controller.listMyAssignments(STAFF_ACTOR, myQuery);
    await controller.acceptAssignment(
      STAFF_ACTOR,
      { assignmentId: '45' },
      versionDto,
    );
    await controller.declineAssignment(
      STAFF_ACTOR,
      { assignmentId: '45' },
      reasonDto,
    );
    await controller.startAssignment(
      STAFF_ACTOR,
      { assignmentId: '45' },
      versionDto,
    );
    await controller.completeAssignment(
      STAFF_ACTOR,
      { assignmentId: '45' },
      completeDto,
    );
    await controller.markNoShow(STAFF_ACTOR, { assignmentId: '45' }, noShowDto);

    expect(serviceMock.listMyAssignments).toHaveBeenCalledWith(
      STAFF_ACTOR,
      myQuery,
    );
    expect(serviceMock.acceptAssignment).toHaveBeenCalledWith(
      STAFF_ACTOR,
      '45',
      versionDto,
    );
    expect(serviceMock.declineAssignment).toHaveBeenCalledWith(
      STAFF_ACTOR,
      '45',
      reasonDto,
    );
    expect(serviceMock.startAssignment).toHaveBeenCalledWith(
      STAFF_ACTOR,
      '45',
      versionDto,
    );
    expect(serviceMock.completeAssignment).toHaveBeenCalledWith(
      STAFF_ACTOR,
      '45',
      completeDto,
    );
    expect(serviceMock.markNoShow).toHaveBeenCalledWith(
      STAFF_ACTOR,
      '45',
      noShowDto,
    );
  });
});
