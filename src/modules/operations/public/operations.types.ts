import type {
  assignment_priority,
  assignment_work_status,
  concern_type,
  staff_status,
  staff_type,
} from '../../../generated/prisma/enums.js';

export type ConcernCode = concern_type;
export type AssignmentWorkStatus = assignment_work_status;
export type AssignmentPriority = assignment_priority;
export type StaffSpecialization = staff_type;
export type StaffStatus = staff_status;

export interface CreateStaffAssignmentInput {
  readonly staffId: bigint;
  readonly concernCode: ConcernCode;
  readonly assignedByModId?: bigint | undefined;
  readonly actorUserId?: bigint | undefined;
  readonly priority?: AssignmentPriority | undefined;
  readonly scheduledStart?: Date | undefined;
  readonly scheduledEnd?: Date | undefined;
  readonly dueAt?: Date | undefined;
  readonly notes?: string | undefined;
}

export interface CancelStaffAssignmentInput {
  readonly assignmentId: bigint;
  readonly actorUserId?: bigint | undefined;
  readonly closureReason: string;
}

export interface CompleteStaffAssignmentInput {
  readonly assignmentId: bigint;
  readonly actorUserId?: bigint | undefined;
  readonly outcomeSummary?: string | undefined;
}

export interface ListStaffAssignmentsQuery {
  readonly staffId: bigint;
  readonly concernCode?: ConcernCode | undefined;
  readonly workStatuses?: readonly AssignmentWorkStatus[] | undefined;
}

export interface StaffAssignmentSummary {
  readonly assignmentId: bigint;
  readonly concernCode: ConcernCode;
  readonly workStatus: AssignmentWorkStatus;
  readonly priority: AssignmentPriority;
  readonly staffId: bigint;
  readonly assignedByModId: bigint | null;
  readonly scheduledStart: Date | null;
  readonly scheduledEnd: Date | null;
  readonly dueAt: Date | null;
  readonly rowVersion: number;
}

export interface StaffAvailabilityQuery {
  readonly concernCode?: ConcernCode | undefined;
  readonly staffType?: StaffSpecialization | undefined;
  readonly availableStart: Date;
  readonly availableEnd: Date;
  readonly limit?: number | undefined;
}

export interface AvailableStaffSummary {
  readonly staffId: bigint;
  readonly userName: string;
  readonly displayName: string | null;
  readonly staffType: StaffSpecialization;
  readonly workingHours: number;
  readonly activeAssignmentsCount: number;
  readonly conflictingSlotsCount: number;
  readonly isAvailableInWindow: boolean;
}
