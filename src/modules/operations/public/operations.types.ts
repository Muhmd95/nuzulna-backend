export type StaffTaskType =
  | 'verification'
  | 'viewing'
  | 'application'
  | 'extension'
  | 'maintenance';

export type StaffWorkStatus =
  | 'pending'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export interface CreateStaffAssignmentInput {
  readonly taskType: StaffTaskType;
  readonly referenceId: string;
  readonly scheduledStart?: Date;
  readonly scheduledEnd?: Date;
  readonly notes?: string;
  readonly assignedStaffId?: string;
}

export interface StaffAssignmentSummary {
  readonly assignmentId: string;
  readonly taskType: StaffTaskType;
  readonly workStatus: StaffWorkStatus;
  readonly assignedStaffId?: string;
  readonly scheduledStart?: Date;
  readonly scheduledEnd?: Date;
}
