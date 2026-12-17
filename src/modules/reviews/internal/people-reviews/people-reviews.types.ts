import type { Prisma } from '../../../../generated/prisma/client.js';

export interface PersonReviewKeysetCursorInput {
  readonly afterCreatedAt: Date;
  readonly afterReviewId: bigint;
}

export interface PersonReviewKeysetPageResult<TRecord> {
  readonly items: readonly TRecord[];
  readonly nextCursor: PersonReviewKeysetCursorInput | null;
}

// =========================================================
// Repository Inputs (camelCase)
// =========================================================

export interface CreatePersonReviewInput {
  readonly reviewedUserId: bigint;
  readonly contractId: bigint;
  readonly rating: number;
  readonly communicationRating: number;
  readonly respectRating: number;
  readonly cleanlinessRating: number;
  readonly rulesAdherenceRating: number;
  readonly comment?: string | undefined;
}

export interface UpdatePersonReviewInput {
  readonly reviewId: bigint;
  readonly rating: number;
  readonly comment?: string | null | undefined;
  readonly communicationRating?: number | undefined;
  readonly respectRating?: number | undefined;
  readonly cleanlinessRating?: number | undefined;
  readonly rulesAdherenceRating?: number | undefined;
}

export interface ListUserPersonReviewsInput {
  readonly reviewedUserId: bigint;
  readonly cursor?: PersonReviewKeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListMyPersonReviewsInput {
  readonly authorUserId: bigint;
  readonly reviewedUserId?: bigint | undefined;
  readonly cursor?: PersonReviewKeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListModerationPersonReviewsInput {
  readonly reviewedUserId?: bigint | undefined;
  readonly reviewerUserId?: bigint | undefined;
  readonly contractId?: bigint | undefined;
  readonly minRating?: number | undefined;
  readonly maxRating?: number | undefined;
  readonly cursor?: PersonReviewKeysetCursorInput | undefined;
  readonly limit: number;
}

// =========================================================
// Repository Projected Records (snake_case)
// =========================================================

export interface PersonReviewRecord {
  readonly review_id: bigint;
  readonly reviewed_user_id: bigint;
  readonly contract_id: bigint;
  readonly rating: Prisma.Decimal;
  readonly comment: string | null;
  readonly communication_rating: number | null;
  readonly respect_rating: number | null;
  readonly cleanliness_rating: number | null;
  readonly rules_adherence_rating: number | null;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly contracts: {
    readonly rental_applications: {
      readonly user_id: bigint;
      readonly listings: {
        readonly apartment_id: bigint;
      };
    };
  };
}

export interface UserRatingSummaryRecord {
  readonly user_id: bigint;
  readonly average_rating: Prisma.Decimal | null;
  readonly review_count: number;
  readonly communication: number | null;
  readonly respect: number | null;
  readonly cleanliness: number | null;
  readonly rules_adherence: number | null;
}

// =========================================================
// Facade Output Contract (camelCase)
// =========================================================

export interface UserRatingSummaryResult {
  readonly userId: string;
  readonly averageRating: number | null;
  readonly reviewCount: number;
  readonly averages: {
    readonly communication: number | null;
    readonly respect: number | null;
    readonly cleanliness: number | null;
    readonly rulesAdherence: number | null;
  };
}
