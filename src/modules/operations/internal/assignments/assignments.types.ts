import type {
  account_status,
  assignment_event_type,
  assignment_priority,
  assignment_work_status,
  concern_type,
  staff_status,
  staff_type,
} from '../../../../generated/prisma/enums.js';
import type { StaffTransitionAction } from './domain/assignment-rules.js';

export interface KeysetPage<T> {
  readonly items: readonly T[];
  readonly hasMore: boolean;
}

export interface StaffTargetRecord {
  readonly staff_id: bigint;
  readonly status: staff_status;
  readonly staff_type: staff_type;
  readonly users: {
    readonly account_status: account_status;
    readonly user_name: string;
    readonly profiles: {
      readonly display_name: string;
    } | null;
  };
}

export interface AssignmentSummaryRecord {
  readonly assignment_id: bigint;
  readonly concern_code: concern_type;
  readonly work_status: assignment_work_status;
  readonly priority: assignment_priority;
  readonly staff_id: bigint;
  readonly assigned_by_mod_id: bigint | null;
  readonly scheduled_start: Date | null;
  readonly scheduled_end: Date | null;
  readonly due_at: Date | null;
  readonly row_version: number;
}

export interface AssignmentRecord extends AssignmentSummaryRecord {
  readonly assigned_at: Date;
  readonly accepted_at: Date | null;
  readonly started_at: Date | null;
  readonly completed_at: Date | null;
  readonly closed_at: Date | null;
  readonly closure_reason: string | null;
  readonly notes: string | null;
  readonly outcome_summary: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly staff: {
    readonly staff_type: staff_type;
    readonly users: {
      readonly user_name: string;
      readonly profiles: {
        readonly display_name: string;
      } | null;
    };
  };
}

export interface AssignmentEventRecord {
  readonly event_id: bigint;
  readonly assignment_id: bigint;
  readonly event_type: assignment_event_type;
  readonly from_status: assignment_work_status | null;
  readonly to_status: assignment_work_status | null;
  readonly from_staff_id: bigint | null;
  readonly to_staff_id: bigint | null;
  readonly actor_user_id: bigint | null;
  readonly note: string | null;
  readonly occurred_at: Date;
  readonly users: {
    readonly user_name: string;
    readonly profiles: {
      readonly display_name: string;
    } | null;
  } | null;
}

export interface DashboardTaskPreviewRecord {
  readonly assignment_id: bigint;
  readonly concern_code: concern_type;
  readonly work_status: assignment_work_status;
  readonly priority: assignment_priority;
  readonly staff_id: bigint;
  readonly scheduled_start: Date | null;
  readonly due_at: Date | null;
  readonly created_at: Date;
  readonly staff: {
    readonly staff_type: staff_type;
    readonly users: {
      readonly user_name: string;
      readonly profiles: {
        readonly display_name: string;
      } | null;
    };
  };
}

export interface DashboardStaffPreviewRecord {
  readonly staff_id: bigint;
  readonly user_name: string;
  readonly display_name: string | null;
  readonly job_title: string;
  readonly staff_type: staff_type;
  readonly working_hours: number;
  readonly active_assignments_count: number;
  readonly in_progress_count: number;
}

export interface ModeratorDashboardDataRecord {
  readonly activeTasksCount: number;
  readonly activeTasksPreview: readonly DashboardTaskPreviewRecord[];
  readonly activeStaffCounts: {
    readonly total: number;
    readonly field: number;
    readonly office: number;
  };
  readonly activeStaffPreview: readonly DashboardStaffPreviewRecord[];
}

export interface CreateAssignmentRepoInput {
  readonly staffId: bigint;
  readonly assignedByModId?: bigint | undefined;
  readonly actorUserId?: bigint | undefined;
  readonly concernCode: concern_type;
  readonly priority: assignment_priority;
  readonly scheduledStart?: Date | undefined;
  readonly scheduledEnd?: Date | undefined;
  readonly dueAt?: Date | undefined;
  readonly notes?: string | undefined;
}

export interface ListAssignmentsRepoInput {
  readonly concernCode?: concern_type | undefined;
  readonly workStatuses?: readonly assignment_work_status[] | undefined;
  readonly priority?: assignment_priority | undefined;
  readonly staffId?: bigint | undefined;
  readonly assignedByModId?: bigint | undefined;
  readonly scheduledFrom?: Date | undefined;
  readonly scheduledTo?: Date | undefined;
  readonly afterCreatedAt?: Date | undefined;
  readonly afterAssignmentId?: bigint | undefined;
  readonly limit: number;
}

export interface StaffDashboardStaffRecord {
  readonly staff_id: bigint;
  readonly user_name: string;
  readonly display_name: string | null;
  readonly job_title: string;
  readonly staff_type: staff_type;
  readonly working_hours: number;
  readonly staff_status: staff_status;
}

export interface StaffDashboardDataRecord {
  readonly staff: StaffDashboardStaffRecord;
  readonly counts: {
    readonly assigned: number;
    readonly accepted: number;
    readonly in_progress: number;
    readonly completed_today: number;
  };
  readonly pendingAcceptancePreview: readonly AssignmentRecord[];
  readonly upcomingSchedulePreview: readonly AssignmentRecord[];
}

export interface UpdateAssignmentRepoInput {
  readonly assignmentId: bigint;
  readonly rowVersion: number;
  readonly priority?: assignment_priority | undefined;
  readonly scheduledStart?: Date | null | undefined;
  readonly scheduledEnd?: Date | null | undefined;
  readonly dueAt?: Date | null | undefined;
  readonly notes?: string | null | undefined;
}

export interface ReassignAssignmentRepoInput {
  readonly assignmentId: bigint;
  readonly actorUserId: bigint;
  readonly toStaffId: bigint;
  readonly reason: string;
  readonly rowVersion: number;
  readonly scheduledStart?: Date | null | undefined;
  readonly scheduledEnd?: Date | null | undefined;
  readonly dueAt?: Date | null | undefined;
}

export interface CancelAssignmentRepoInput {
  readonly assignmentId: bigint;
  readonly actorUserId?: bigint | undefined;
  readonly closureReason: string;
  readonly rowVersion?: number | undefined;
  readonly idempotentIfCancelled?: boolean | undefined;
}

export interface CompleteAssignmentFromFacadeRepoInput {
  readonly assignmentId: bigint;
  readonly actorUserId?: bigint | undefined;
  readonly outcomeSummary?: string | undefined;
}

export interface ListStaffAssignmentsSummaryRepoInput {
  readonly staffId: bigint;
  readonly concernCode?: concern_type | undefined;
  readonly workStatuses?: readonly assignment_work_status[] | undefined;
}

export interface StaffTransitionRepoInput {
  readonly assignmentId: bigint;
  readonly staffId: bigint;
  readonly action: StaffTransitionAction;
  readonly rowVersion: number;
  readonly closureReason?: string | undefined;
  readonly outcomeSummary?: string | undefined;
}

export interface ListAssignmentEventsRepoInput {
  readonly assignmentId: bigint;
  readonly requireStaffId?: bigint | undefined;
  readonly afterOccurredAt?: Date | undefined;
  readonly afterEventId?: bigint | undefined;
  readonly limit: number;
}
