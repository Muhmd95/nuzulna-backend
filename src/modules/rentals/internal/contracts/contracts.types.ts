import type {
  contract_event_type,
  contract_status,
  payment_frequency,
  Prisma,
  rental_mode,
} from '../../../../generated/prisma/client.js';

// =========================================================
// Shared Pagination Types
// =========================================================

export interface KeysetCursorInput {
  readonly afterCreatedAt: Date;
  readonly afterId: bigint;
}

export interface EventKeysetCursorInput {
  readonly afterEventTime: Date;
  readonly afterEventId: bigint;
}

export interface KeysetPageResult<TRecord, TCursor = KeysetCursorInput> {
  readonly items: readonly TRecord[];
  readonly nextCursor: TCursor | null;
}

// =========================================================
// Repository Inputs (camelCase)
// =========================================================

export interface CheckAvailabilityInput {
  readonly listingId: bigint;
  readonly start: Date;
  readonly end: Date;
  readonly excludeContractId?: bigint | undefined;
}

export interface CreateContractTxInput {
  readonly rentalApplicationId: bigint;
  readonly plannedStart: Date;
  readonly plannedEnd: Date;
  readonly depositAmount: number;
  readonly agreedRent: number;
  readonly contractTerms: string;
  readonly actorUserId: bigint;
  readonly note?: string | undefined;
}

export interface UpdateContractPlannedEndTxInput {
  readonly contractId: bigint;
  readonly plannedEnd: Date;
}

export interface ListMyContractsInput {
  readonly callerUserId: bigint;
  readonly status?: contract_status | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListContractsInput {
  readonly status?: contract_status | undefined;
  readonly apartmentId?: bigint | undefined;
  readonly listingId?: bigint | undefined;
  readonly tenantUserId?: bigint | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListContractEventsInput {
  readonly contractId: bigint;
  readonly cursor?: EventKeysetCursorInput | undefined;
  readonly limit: number;
}

export interface TransitionContractStatusInput {
  readonly contractId: bigint;
  readonly actorUserId: bigint;
  readonly note?: string | undefined;
}

export interface SoftDeleteContractInput {
  readonly contractId: bigint;
}

export interface InsertContractEventInput {
  readonly contractId: bigint;
  readonly eventType: contract_event_type;
  readonly actorUserId?: bigint | undefined;
  readonly note?: string | undefined;
}

// =========================================================
// Repository Projected Records (snake_case)
// =========================================================

export interface ContractListingRecord {
  readonly id: bigint;
  readonly apartment_id: bigint;
  readonly room_number: number | null;
  readonly title: string;
  readonly rental_mode: rental_mode;
  readonly payment_frequency: payment_frequency;
  readonly apartments: {
    readonly id: bigint;
    readonly landlord_id: bigint;
    readonly city: string;
    readonly neighborhood: string;
  };
}

export interface ContractSummaryRecord {
  readonly id: bigint;
  readonly status: contract_status;
  readonly rental_application_id: bigint;
  readonly planned_start: Date;
  readonly planned_end: Date;
  readonly deposit_amount: Prisma.Decimal;
  readonly agreed_rent: Prisma.Decimal;
  readonly confirmed_at: Date;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly rental_applications: {
    readonly id: bigint;
    readonly user_id: bigint;
    readonly listing_id: bigint;
    readonly listings: ContractListingRecord;
  };
}

export interface ContractDetailRecord extends ContractSummaryRecord {
  readonly contract_terms: string;
}

export interface ContractAccessRecord {
  readonly id: bigint;
  readonly status: contract_status;
  readonly rental_application_id: bigint;
  readonly planned_start: Date;
  readonly planned_end: Date;
  readonly rental_applications: {
    readonly user_id: bigint;
    readonly listing_id: bigint;
    readonly listings: {
      readonly apartment_id: bigint;
      readonly apartments: {
        readonly landlord_id: bigint;
      };
    };
  };
}

export interface ContractEventRecord {
  readonly event_id: bigint;
  readonly contract_id: bigint;
  readonly event_type: contract_event_type;
  readonly event_time: Date;
  readonly note: string | null;
  readonly actor_user_id: bigint | null;
}

export interface TransitionContractResult {
  readonly contract: ContractDetailRecord;
  readonly cancelledExtensionAssignmentIds: readonly bigint[];
}

export interface ContractReviewContextRecord {
  readonly id: bigint;
  readonly status: contract_status;
  readonly planned_start: Date;
  readonly planned_end: Date;
  readonly rental_applications: {
    readonly user_id: bigint;
    readonly listing_id: bigint;
    readonly listings: {
      readonly apartment_id: bigint;
      readonly apartments: {
        readonly landlord_id: bigint;
      };
    };
  };
}
