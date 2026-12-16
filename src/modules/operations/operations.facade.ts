import { Inject, Injectable } from '@nestjs/common';
import { AssignmentsService } from './internal/assignments/assignments.service.js';
import { SchedulesService } from './internal/schedules/schedules.service.js';
import type {
  AvailableStaffSummary,
  ListStaffAssignmentsQuery,
  StaffAssignmentSummary,
  StaffAvailabilityQuery,
} from './public/operations.types.js';

/** Public facade for cross-module staff operations and scheduling. */
@Injectable()
export class OperationsFacade {
  constructor(
    @Inject(AssignmentsService)
    private readonly assignments: AssignmentsService,
    @Inject(SchedulesService)
    private readonly schedules: SchedulesService,
  ) {}

  async getAssignmentSummary(
    assignmentId: bigint,
  ): Promise<StaffAssignmentSummary | null> {
    return this.assignments.getAssignmentSummary(assignmentId);
  }

  async listStaffAssignments(
    query: ListStaffAssignmentsQuery,
  ): Promise<readonly StaffAssignmentSummary[]> {
    return this.assignments.listStaffAssignmentsForFacade(query);
  }

  async getStaffAvailability(
    query: StaffAvailabilityQuery,
  ): Promise<readonly AvailableStaffSummary[]> {
    return this.schedules.getStaffAvailability(query);
  }
}
