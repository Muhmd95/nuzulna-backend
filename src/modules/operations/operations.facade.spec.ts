import { describe, expect, it, vi } from 'vitest';
import type { AssignmentsService } from './internal/assignments/assignments.service.js';
import type { SchedulesService } from './internal/schedules/schedules.service.js';
import { OperationsFacade } from './operations.facade.js';

describe('OperationsFacade', () => {
  function createSut() {
    const assignmentsMock = {
      getAssignmentSummary: vi.fn(),
      listStaffAssignmentsForFacade: vi.fn(),
    };
    const schedulesMock = {
      getStaffAvailability: vi.fn(),
    };

    const facade = new OperationsFacade(
      assignmentsMock as unknown as AssignmentsService,
      schedulesMock as unknown as SchedulesService,
    );

    return { facade, assignmentsMock, schedulesMock };
  }

  it('delegates summary, staff assignment list, and availability calls', async () => {
    const { facade, assignmentsMock, schedulesMock } = createSut();
    const summary = {
      assignmentId: 45n,
      concernCode: 'verification' as const,
      workStatus: 'assigned' as const,
      priority: 'high' as const,
      staffId: 18n,
      assignedByModId: 10n,
      scheduledStart: null,
      scheduledEnd: null,
      dueAt: null,
      rowVersion: 1,
    };

    assignmentsMock.getAssignmentSummary.mockResolvedValue(summary);
    assignmentsMock.listStaffAssignmentsForFacade.mockResolvedValue([summary]);
    schedulesMock.getStaffAvailability.mockResolvedValue([]);

    await expect(facade.getAssignmentSummary(45n)).resolves.toEqual(summary);
    expect(assignmentsMock.getAssignmentSummary).toHaveBeenCalledWith(45n);

    await expect(
      facade.listStaffAssignments({
        staffId: 18n,
        concernCode: 'verification',
        workStatuses: ['assigned'],
      }),
    ).resolves.toEqual([summary]);
    expect(assignmentsMock.listStaffAssignmentsForFacade).toHaveBeenCalledWith({
      staffId: 18n,
      concernCode: 'verification',
      workStatuses: ['assigned'],
    });

    const availabilityQuery = {
      concernCode: 'verification' as const,
      availableStart: new Date('2026-12-12T10:00:00.000Z'),
      availableEnd: new Date('2026-12-12T11:00:00.000Z'),
    };
    await expect(
      facade.getStaffAvailability(availabilityQuery),
    ).resolves.toEqual([]);
    expect(schedulesMock.getStaffAvailability).toHaveBeenCalledWith(
      availabilityQuery,
    );
  });
});
