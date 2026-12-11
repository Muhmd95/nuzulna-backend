import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { AssignmentsService } from './internal/assignments/assignments.service.js';
import { SchedulesService } from './internal/schedules/schedules.service.js';
import type {
  AvailableStaffSummary,
  CreateStaffAssignmentInput,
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

  async createAssignment(
    input: CreateStaffAssignmentInput,
    tx?: Prisma.TransactionClient,
  ): Promise<StaffAssignmentSummary> {
    return this.assignments.createAssignmentFromFacade(input, tx);
  }

  async getAssignmentSummary(
    assignmentId: bigint,
  ): Promise<StaffAssignmentSummary | null> {
    return this.assignments.getAssignmentSummary(assignmentId);
  }

  async getStaffAvailability(
    query: StaffAvailabilityQuery,
  ): Promise<readonly AvailableStaffSummary[]> {
    return this.schedules.getStaffAvailability(query);
  }
}
