import type {
  contract_status,
  extension_request_status,
  rental_mode,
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

export interface CreateExtensionInput {
  readonly contractId: bigint;
  readonly requestedEnd: Date;
  readonly actorUserId: bigint;
  readonly note?: string | undefined;
}

export interface ListMyExtensionsInput {
  readonly userId: bigint;
  readonly status?: extension_request_status | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListLandlordExtensionsInput {
  readonly landlordId: bigint;
  readonly status?: extension_request_status | undefined;
  readonly contractId?: bigint | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListModerationExtensionsInput {
  readonly status?: extension_request_status | undefined;
  readonly unassigned?: boolean | undefined;
  readonly contractId?: bigint | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListStaffExtensionsInput {
  readonly assignmentIds: readonly bigint[];
  readonly status?: extension_request_status | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface TransitionExtensionStatusInput {
  readonly requestId: bigint;
  readonly expectedStatus:
    extension_request_status | readonly extension_request_status[];
  readonly nextStatus: extension_request_status;
  readonly note?: string | undefined;
}

export interface AssignExtensionInput {
  readonly requestId: bigint;
  readonly assignmentId: bigint;
}

// =========================================================
// Repository Projected Records (snake_case)
// =========================================================

export interface ExtensionContractRecord {
  readonly id: bigint;
  readonly status: contract_status;
  readonly planned_start: Date;
  readonly planned_end: Date;
  readonly rental_applications: {
    readonly id: bigint;
    readonly user_id: bigint;
    readonly listing_id: bigint;
    readonly listings: {
      readonly id: bigint;
      readonly apartment_id: bigint;
      readonly room_number: number | null;
      readonly title: string;
      readonly rental_mode: rental_mode;
      readonly apartments: {
        readonly id: bigint;
        readonly landlord_id: bigint;
        readonly city: string;
        readonly neighborhood: string;
      };
    };
  };
}

export interface ExtensionRequestRecord {
  readonly request_id: bigint;
  readonly contract_id: bigint;
  readonly requested_end: Date;
  readonly status: extension_request_status;
  readonly note: string | null;
  readonly assignment_id: bigint | null;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly contracts: ExtensionContractRecord;
}

export interface ExtensionAccessRecord {
  readonly request_id: bigint;
  readonly contract_id: bigint;
  readonly requested_end: Date;
  readonly status: extension_request_status;
  readonly assignment_id: bigint | null;
  readonly contracts: ExtensionContractRecord;
  readonly staff_assignments: {
    readonly assignment_id: bigint;
    readonly staff_id: bigint;
  } | null;
}
