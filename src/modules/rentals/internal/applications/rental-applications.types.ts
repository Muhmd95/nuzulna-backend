import type {
  contract_status,
  listing_status,
  payment_frequency,
  Prisma,
  rental_application_status,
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

export interface CreateApplicationInput {
  readonly userId: bigint;
  readonly listingId: bigint;
  readonly requestedStart: Date;
  readonly requestedEnd: Date;
  readonly note?: string | undefined;
}

export interface ListMyApplicationsInput {
  readonly userId: bigint;
  readonly status?: rental_application_status | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListLandlordApplicationsInput {
  readonly landlordId: bigint;
  readonly status?: rental_application_status | undefined;
  readonly apartmentId?: bigint | undefined;
  readonly listingId?: bigint | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListModerationApplicationsInput {
  readonly status?: rental_application_status | undefined;
  readonly unassigned?: boolean | undefined;
  readonly listingId?: bigint | undefined;
  readonly createdFrom?: Date | undefined;
  readonly createdTo?: Date | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListStaffApplicationsInput {
  readonly assignmentIds: readonly bigint[];
  readonly status?: rental_application_status | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface TransitionApplicationStatusInput {
  readonly applicationId: bigint;
  readonly expectedStatus:
    rental_application_status | readonly rental_application_status[];
  readonly nextStatus: rental_application_status;
  readonly note?: string | undefined;
}

export interface AssignApplicationInput {
  readonly applicationId: bigint;
  readonly assignmentId: bigint;
}

export interface ApproveApplicationAndCreateContractInput {
  readonly applicationId: bigint;
  readonly agreedRent: number;
  readonly depositAmount: number;
  readonly plannedStart: Date;
  readonly plannedEnd: Date;
  readonly contractTerms: string;
  readonly actorUserId: bigint;
  readonly note?: string | undefined;
}

// =========================================================
// Repository Projected Records (snake_case)
// =========================================================

export interface ApplicationListingRecord {
  readonly id: bigint;
  readonly apartment_id: bigint;
  readonly room_number: number | null;
  readonly title: string;
  readonly rental_mode: rental_mode;
  readonly rent: Prisma.Decimal;
  readonly deposit: Prisma.Decimal;
  readonly payment_frequency: payment_frequency;
  readonly listing_status: listing_status;
  readonly apartments: {
    readonly id: bigint;
    readonly landlord_id: bigint;
    readonly city: string;
    readonly neighborhood: string;
  };
}

export interface ApplicationContractRefRecord {
  readonly id: bigint;
  readonly status: contract_status;
}

export interface ApplicationRecord {
  readonly id: bigint;
  readonly user_id: bigint;
  readonly listing_id: bigint;
  readonly assignment_id: bigint | null;
  readonly status: rental_application_status;
  readonly requested_start: Date;
  readonly requested_end: Date;
  readonly note: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly listings: ApplicationListingRecord;
  readonly contracts: ApplicationContractRefRecord | null;
}

export interface ApplicationAccessRecord {
  readonly id: bigint;
  readonly user_id: bigint;
  readonly listing_id: bigint;
  readonly assignment_id: bigint | null;
  readonly status: rental_application_status;
  readonly requested_start: Date;
  readonly requested_end: Date;
  readonly listings: ApplicationListingRecord;
  readonly staff_assignments: {
    readonly assignment_id: bigint;
    readonly staff_id: bigint;
  } | null;
  readonly contracts: ApplicationContractRefRecord | null;
}

export interface ApplicationForViewingRecord {
  readonly id: bigint;
  readonly user_id: bigint;
  readonly listing_id: bigint;
  readonly status: rental_application_status;
  readonly requested_start: Date;
  readonly requested_end: Date;
  readonly listings: {
    readonly apartment_id: bigint;
    readonly apartments: {
      readonly landlord_id: bigint;
    };
  };
}
