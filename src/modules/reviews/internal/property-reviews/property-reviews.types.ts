import type { Prisma } from '../../../../generated/prisma/client.js';

export interface PropertyReviewKeysetCursorInput {
  readonly afterCreatedAt: Date;
  readonly afterReviewId: bigint;
}

export interface PropertyReviewKeysetPageResult<TRecord> {
  readonly items: readonly TRecord[];
  readonly nextCursor: PropertyReviewKeysetCursorInput | null;
}

// =========================================================
// Repository Inputs (camelCase)
// =========================================================

export interface CreatePropertyReviewInput {
  readonly contractId: bigint;
  readonly rating: number;
  readonly conditionRating: number;
  readonly accuracyRating: number;
  readonly cleanlinessRating: number;
  readonly noiseRating: number;
  readonly comment?: string | undefined;
}

export interface UpdatePropertyReviewInput {
  readonly reviewId: bigint;
  readonly comment?: string | null | undefined;
  readonly conditionRating?: number | undefined;
  readonly accuracyRating?: number | undefined;
  readonly cleanlinessRating?: number | undefined;
  readonly noiseRating?: number | undefined;
  readonly rating?: number | undefined;
}

export interface ListApartmentPropertyReviewsInput {
  readonly apartmentId: bigint;
  readonly cursor?: PropertyReviewKeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListMyPropertyReviewsInput {
  readonly reviewerUserId: bigint;
  readonly apartmentId?: bigint | undefined;
  readonly cursor?: PropertyReviewKeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListModerationPropertyReviewsInput {
  readonly apartmentId?: bigint | undefined;
  readonly reviewerUserId?: bigint | undefined;
  readonly contractId?: bigint | undefined;
  readonly minRating?: number | undefined;
  readonly maxRating?: number | undefined;
  readonly cursor?: PropertyReviewKeysetCursorInput | undefined;
  readonly limit: number;
}

// =========================================================
// Repository Projected Records (snake_case)
// =========================================================

export interface PropertyReviewContractContextRecord {
  readonly rental_applications: {
    readonly user_id: bigint;
    readonly listing_id: bigint;
    readonly listings: {
      readonly apartment_id: bigint;
    };
  };
}

export interface PropertyReviewRecord {
  readonly review_id: bigint;
  readonly contract_id: bigint;
  readonly rating: Prisma.Decimal;
  readonly comment: string | null;
  readonly condition_rating: number | null;
  readonly accuracy_rating: number | null;
  readonly cleanliness_rating: number | null;
  readonly noise_rating: number | null;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly contracts: PropertyReviewContractContextRecord;
}

export interface ApartmentRatingSummaryRecord {
  readonly average_rating: number | null;
  readonly review_count: number;
  readonly averages: {
    readonly condition: number | null;
    readonly accuracy: number | null;
    readonly cleanliness: number | null;
    readonly noise: number | null;
  };
}

export interface PublicApartmentRatingSummary {
  readonly apartmentId: string;
  readonly averageRating: number | null;
  readonly reviewCount: number;
  readonly averages: {
    readonly condition: number | null;
    readonly accuracy: number | null;
    readonly cleanliness: number | null;
    readonly noise: number | null;
  };
}
