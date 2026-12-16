import type {
  assignment_priority,
  verification_request_status,
  verification_result,
} from '../../../../generated/prisma/enums.js';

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

export interface CreateVerificationRequestInput {
  readonly apartmentId: bigint;
  readonly requestedDate?: Date | undefined;
  readonly notes?: string | undefined;
}

export interface ListApartmentVerificationRequestsInput {
  readonly apartmentId: bigint;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListModerationVerificationRequestsInput {
  readonly status?: verification_request_status | undefined;
  readonly apartmentId?: bigint | undefined;
  readonly createdFrom?: Date | undefined;
  readonly createdTo?: Date | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListStaffVerificationRequestsInput {
  readonly assignmentIds: readonly bigint[];
  readonly status?: verification_request_status | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface AssignVerificationRequestInput {
  readonly requestId: bigint;
  readonly staffId: bigint;
  readonly assignedByModId?: bigint | undefined;
  readonly actorUserId?: bigint | undefined;
  readonly priority: assignment_priority;
  readonly scheduledStart?: Date | undefined;
  readonly scheduledEnd?: Date | undefined;
  readonly dueAt?: Date | undefined;
  readonly notes?: string | undefined;
}

export type VerificationCancelAccessMode =
  'privileged' | 'owner' | 'assigned_staff';

export interface CancelVerificationRequestInput {
  readonly requestId: bigint;
  readonly actorUserId: bigint;
  readonly accessMode: VerificationCancelAccessMode;
  readonly cancelledAt: Date;
  readonly cancelReason?: string | undefined;
  readonly assignmentClosureReason?: string | undefined;
}

export interface RejectVerificationRequestInput {
  readonly requestId: bigint;
  readonly actorUserId: bigint;
  readonly accessMode: 'privileged' | 'assigned_staff';
  readonly cancelledAt: Date;
  readonly cancelReason: string;
}

export interface CompleteVerificationInput {
  readonly requestId: bigint;
  readonly actorUserId: bigint;
  readonly isPrivileged: boolean;
  readonly verificationDate: Date;
  readonly findings?: string | undefined;
}

// =========================================================
// Repository Projected Records (snake_case)
// =========================================================

export interface ApartmentAccessRecord {
  readonly id: bigint;
  readonly landlord_id: bigint;
}

export interface ApartmentVerificationRecord {
  readonly request_id: bigint;
  readonly verification_date: Date;
  readonly result: verification_result;
  readonly findings: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface VerificationRequestAccessRecord {
  readonly id: bigint;
  readonly apartment_id: bigint;
  readonly assignment_id: bigint | null;
  readonly status: verification_request_status;
  readonly apartments: ApartmentAccessRecord;
}

export interface VerificationRequestRecord {
  readonly id: bigint;
  readonly apartment_id: bigint;
  readonly assignment_id: bigint | null;
  readonly status: verification_request_status;
  readonly requested_date: Date | null;
  readonly notes: string | null;
  readonly cancelled_at: Date | null;
  readonly cancel_reason: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly apartment_verifications: ApartmentVerificationRecord | null;
}
