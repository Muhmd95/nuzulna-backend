import type {
  account_status,
  assignment_priority,
  assignment_work_status,
  concern_type,
  staff_status,
  staff_type,
} from '../../../../generated/prisma/enums.js';

export interface ListOperationsStaffInput {
  readonly status: staff_status;
  readonly staffType?: staff_type | undefined;
  readonly search?: string | undefined;
  readonly availableStart?: Date | undefined;
  readonly availableEnd?: Date | undefined;
  readonly afterCreatedAt?: Date | undefined;
  readonly afterStaffId?: bigint | undefined;
  readonly limit: number;
}

export interface ModeratorStaffDirectoryRecord {
  readonly staff_id: bigint;
  readonly user_name: string;
  readonly email: string;
  readonly phone_number: string | null;
  readonly display_name: string | null;
  readonly profile_picture_url: string | null;
  readonly job_title: string;
  readonly staff_type: staff_type;
  readonly working_hours: number;
  readonly staff_status: staff_status;
  readonly account_status: account_status;
  readonly active_assignments_count: number;
  readonly in_progress_count: number;
  readonly completed_today_count: number;
  readonly created_at: Date;
}

export interface StaffDirectoryWithAvailabilityRecord extends ModeratorStaffDirectoryRecord {
  readonly is_available_in_window?: boolean | undefined;
  readonly conflicting_slots_count?: number | undefined;
}

export interface StaffScheduleSlotRecord {
  readonly assignment_id: bigint;
  readonly concern_code: concern_type;
  readonly work_status: assignment_work_status;
  readonly priority: assignment_priority;
  readonly scheduled_start: Date;
  readonly scheduled_end: Date;
}

export interface StaffScheduleHeaderRecord {
  readonly staff_id: bigint;
  readonly display_name: string | null;
  readonly user_name: string;
  readonly staff_type: staff_type;
  readonly working_hours: number;
  readonly staff_status: staff_status;
}

export interface StaffScheduleRecord {
  readonly staff: StaffScheduleHeaderRecord;
  readonly slots: readonly StaffScheduleSlotRecord[];
}
