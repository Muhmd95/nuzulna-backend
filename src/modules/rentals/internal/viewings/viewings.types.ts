import type {
  appointment_outcome,
  rental_application_status,
  viewing_request_status,
} from '../../../../generated/prisma/client.js';

// =========================================================
// Shared Pagination Types
// =========================================================

export interface KeysetCursorInput {
  readonly afterCreatedAt: Date;
  readonly afterId: bigint;
}

export interface KeysetPageResult<TRecord> {
  readonly items: readonly TRecord[];
  readonly nextCursor: KeysetCursorInput | null;
}

// =========================================================
// Repository Inputs (camelCase)
// =========================================================

export interface CreateViewingRequestInput {
  readonly rentalApplicationId: bigint;
  readonly requestedTime: Date;
  readonly note?: string | undefined;
}

export interface ListMyViewingsInput {
  readonly userId: bigint;
  readonly status?: viewing_request_status | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListLandlordViewingsInput {
  readonly landlordId: bigint;
  readonly status?: viewing_request_status | undefined;
  readonly apartmentId?: bigint | undefined;
  readonly listingId?: bigint | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListModerationViewingsInput {
  readonly unassigned?: boolean | undefined;
  readonly listingId?: bigint | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListStaffViewingsInput {
  readonly assignmentIds: readonly bigint[];
  readonly status?: viewing_request_status | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface TransitionViewingStatusInput {
  readonly requestId: bigint;
  readonly expectedStatus:
    viewing_request_status | readonly viewing_request_status[];
  readonly nextStatus: viewing_request_status;
  readonly note?: string | undefined;
}

export interface AssignViewingInput {
  readonly requestId: bigint;
  readonly assignmentId: bigint;
}

export interface ScheduleViewingAppointmentInput {
  readonly requestId: bigint;
  readonly scheduledStart: Date;
  readonly scheduledEnd: Date;
  readonly note?: string | undefined;
}

export interface RecordViewingOutcomeInput {
  readonly requestId: bigint;
  readonly outcome: appointment_outcome;
  readonly note?: string | undefined;
}

// =========================================================
// Repository Projected Records (snake_case)
// =========================================================

export interface ViewingAppointmentRecord {
  readonly request_id: bigint;
  readonly scheduled_start: Date;
  readonly scheduled_end: Date;
  readonly outcome: appointment_outcome | null;
  readonly note: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface ViewingApplicationRefRecord {
  readonly id: bigint;
  readonly user_id: bigint;
  readonly listing_id: bigint;
  readonly listings: {
    readonly apartment_id: bigint;
    readonly apartments: {
      readonly landlord_id: bigint;
    };
  };
}

export interface ViewingRequestRecord {
  readonly id: bigint;
  readonly assignment_id: bigint | null;
  readonly status: viewing_request_status;
  readonly rental_application_id: bigint;
  readonly requested_time: Date;
  readonly note: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly rental_applications: ViewingApplicationRefRecord;
  readonly viewing_appointments: ViewingAppointmentRecord | null;
}

export interface ViewingAccessRecord {
  readonly id: bigint;
  readonly assignment_id: bigint | null;
  readonly status: viewing_request_status;
  readonly rental_application_id: bigint;
  readonly rental_applications: ViewingApplicationRefRecord;
  readonly staff_assignments: {
    readonly assignment_id: bigint;
    readonly staff_id: bigint;
  } | null;
  readonly viewing_appointments: {
    readonly request_id: bigint;
    readonly outcome: appointment_outcome | null;
  } | null;
}

export interface OpenViewingCancellationRecord {
  readonly id: bigint;
  readonly assignment_id: bigint | null;
  readonly status: viewing_request_status;
  readonly viewing_appointments: {
    readonly request_id: bigint;
    readonly outcome: appointment_outcome | null;
  } | null;
}

export interface ApplicationForViewingRefRecord {
  readonly id: bigint;
  readonly user_id: bigint;
  readonly status: rental_application_status;
}
