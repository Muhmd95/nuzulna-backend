import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { parsePrismaError } from '../../../../platform/database/prisma-error.mapper.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type {
  ApartmentRatingSummaryRecord,
  CreatePropertyReviewInput,
  ListApartmentPropertyReviewsInput,
  ListModerationPropertyReviewsInput,
  ListMyPropertyReviewsInput,
  PropertyReviewKeysetCursorInput,
  PropertyReviewKeysetPageResult,
  PropertyReviewRecord,
  UpdatePropertyReviewInput,
} from './property-reviews.types.js';

export const PROPERTY_REVIEW_SELECT = {
  review_id: true,
  contract_id: true,
  rating: true,
  comment: true,
  condition_rating: true,
  accuracy_rating: true,
  cleanliness_rating: true,
  noise_rating: true,
  created_at: true,
  updated_at: true,
  contracts: {
    select: {
      rental_applications: {
        select: {
          user_id: true,
          listing_id: true,
          listings: {
            select: {
              apartment_id: true,
            },
          },
        },
      },
    },
  },
} as const satisfies Prisma.property_reviewsSelect;

/** Persistence layer for `property_reviews`. */
@Injectable()
export class PropertyReviewsRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  async createPropertyReview(
    input: CreatePropertyReviewInput,
  ): Promise<PropertyReviewRecord> {
    try {
      return await this.prisma.property_reviews.create({
        data: {
          contract_id: input.contractId,
          rating: input.rating,
          condition_rating: input.conditionRating,
          accuracy_rating: input.accuracyRating,
          cleanliness_rating: input.cleanlinessRating,
          noise_rating: input.noiseRating,
          ...(input.comment !== undefined ? { comment: input.comment } : {}),
        },
        select: PROPERTY_REVIEW_SELECT,
      });
    } catch (error: unknown) {
      mapPropertyReviewsPersistenceError(error);
    }
  }

  async findPropertyReviewById(
    reviewId: bigint,
  ): Promise<PropertyReviewRecord | null> {
    try {
      return await this.prisma.property_reviews.findUnique({
        where: { review_id: reviewId },
        select: PROPERTY_REVIEW_SELECT,
      });
    } catch (error: unknown) {
      mapPropertyReviewsPersistenceError(error);
    }
  }

  async findApartmentPropertyReviewsKeyset(
    input: ListApartmentPropertyReviewsInput,
  ): Promise<PropertyReviewKeysetPageResult<PropertyReviewRecord>> {
    const filters: Prisma.property_reviewsWhereInput[] = [
      {
        contracts: {
          rental_applications: {
            listings: {
              apartment_id: input.apartmentId,
            },
          },
        },
      },
    ];

    return this.findKeysetPage(filters, input.cursor, input.limit);
  }

  async findMyPropertyReviewsKeyset(
    input: ListMyPropertyReviewsInput,
  ): Promise<PropertyReviewKeysetPageResult<PropertyReviewRecord>> {
    const filters: Prisma.property_reviewsWhereInput[] = [
      {
        contracts: {
          rental_applications: {
            user_id: input.reviewerUserId,
          },
        },
      },
    ];

    if (input.apartmentId !== undefined) {
      filters.push({
        contracts: {
          rental_applications: {
            listings: {
              apartment_id: input.apartmentId,
            },
          },
        },
      });
    }

    return this.findKeysetPage(filters, input.cursor, input.limit);
  }

  async findModerationPropertyReviewsKeyset(
    input: ListModerationPropertyReviewsInput,
  ): Promise<PropertyReviewKeysetPageResult<PropertyReviewRecord>> {
    const filters: Prisma.property_reviewsWhereInput[] = [];

    if (input.apartmentId !== undefined) {
      filters.push({
        contracts: {
          rental_applications: {
            listings: {
              apartment_id: input.apartmentId,
            },
          },
        },
      });
    }

    if (input.reviewerUserId !== undefined) {
      filters.push({
        contracts: {
          rental_applications: {
            user_id: input.reviewerUserId,
          },
        },
      });
    }

    if (input.contractId !== undefined) {
      filters.push({ contract_id: input.contractId });
    }

    if (input.minRating !== undefined || input.maxRating !== undefined) {
      filters.push({
        rating: {
          ...(input.minRating !== undefined ? { gte: input.minRating } : {}),
          ...(input.maxRating !== undefined ? { lte: input.maxRating } : {}),
        },
      });
    }

    return this.findKeysetPage(filters, input.cursor, input.limit);
  }

  async updatePropertyReview(
    input: UpdatePropertyReviewInput,
  ): Promise<PropertyReviewRecord> {
    try {
      return await this.prisma.property_reviews.update({
        where: { review_id: input.reviewId },
        data: {
          ...(input.comment !== undefined ? { comment: input.comment } : {}),
          ...(input.conditionRating !== undefined
            ? { condition_rating: input.conditionRating }
            : {}),
          ...(input.accuracyRating !== undefined
            ? { accuracy_rating: input.accuracyRating }
            : {}),
          ...(input.cleanlinessRating !== undefined
            ? { cleanliness_rating: input.cleanlinessRating }
            : {}),
          ...(input.noiseRating !== undefined
            ? { noise_rating: input.noiseRating }
            : {}),
          ...(input.rating !== undefined ? { rating: input.rating } : {}),
        },
        select: PROPERTY_REVIEW_SELECT,
      });
    } catch (error: unknown) {
      mapPropertyReviewsPersistenceError(error);
    }
  }

  async deletePropertyReview(reviewId: bigint): Promise<void> {
    try {
      await this.prisma.property_reviews.delete({
        where: { review_id: reviewId },
      });
    } catch (error: unknown) {
      mapPropertyReviewsPersistenceError(error);
    }
  }

  async getApartmentRatingSummary(
    apartmentId: bigint,
  ): Promise<ApartmentRatingSummaryRecord> {
    try {
      const aggregate = await this.prisma.property_reviews.aggregate({
        where: {
          contracts: {
            rental_applications: {
              listings: {
                apartment_id: apartmentId,
              },
            },
          },
        },
        _count: { _all: true },
        _avg: {
          rating: true,
          condition_rating: true,
          accuracy_rating: true,
          cleanliness_rating: true,
          noise_rating: true,
        },
      });

      return {
        average_rating: roundNullableMetric(aggregate._avg.rating),
        review_count: aggregate._count._all,
        averages: {
          condition: roundNullableMetric(aggregate._avg.condition_rating),
          accuracy: roundNullableMetric(aggregate._avg.accuracy_rating),
          cleanliness: roundNullableMetric(aggregate._avg.cleanliness_rating),
          noise: roundNullableMetric(aggregate._avg.noise_rating),
        },
      };
    } catch (error: unknown) {
      mapPropertyReviewsPersistenceError(error);
    }
  }

  private async findKeysetPage(
    filters: Prisma.property_reviewsWhereInput[],
    cursor: PropertyReviewKeysetCursorInput | undefined,
    limit: number,
  ): Promise<PropertyReviewKeysetPageResult<PropertyReviewRecord>> {
    try {
      const allFilters = cursor
        ? [...filters, buildCreatedAtKeysetWhere(cursor)]
        : filters;

      const rows = await this.prisma.property_reviews.findMany({
        ...(allFilters.length > 0 ? { where: { AND: allFilters } } : {}),
        orderBy: [{ created_at: 'desc' }, { review_id: 'desc' }],
        take: limit + 1,
        select: PROPERTY_REVIEW_SELECT,
      });

      return toCreatedAtKeysetPageResult(rows, limit);
    } catch (error: unknown) {
      mapPropertyReviewsPersistenceError(error);
    }
  }
}

function buildCreatedAtKeysetWhere(cursor: PropertyReviewKeysetCursorInput): {
  readonly OR: [
    { readonly created_at: { readonly lt: Date } },
    { readonly created_at: Date; readonly review_id: { readonly lt: bigint } },
  ];
} {
  return {
    OR: [
      { created_at: { lt: cursor.afterCreatedAt } },
      {
        created_at: cursor.afterCreatedAt,
        review_id: { lt: cursor.afterReviewId },
      },
    ],
  };
}

function toCreatedAtKeysetPageResult(
  rows: readonly PropertyReviewRecord[],
  limit: number,
): PropertyReviewKeysetPageResult<PropertyReviewRecord> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const lastItem = items[items.length - 1];

  return {
    items,
    nextCursor:
      hasMore && lastItem
        ? {
            afterCreatedAt: lastItem.created_at,
            afterReviewId: lastItem.review_id,
          }
        : null,
  };
}

function roundNullableMetric(
  value: Prisma.Decimal | number | null,
): number | null {
  if (value === null) {
    return null;
  }
  return Math.round(Number(value) * 100) / 100;
}

function mapPropertyReviewsPersistenceError(error: unknown): never {
  if (error instanceof DomainError) {
    throw error;
  }

  const dbError = parsePrismaError(error);
  if (!dbError) {
    throw error;
  }

  if (dbError.kind === 'NOT_FOUND') {
    throw DomainError.notFound(
      'PROPERTY_REVIEW_NOT_FOUND',
      'Property review not found.',
    );
  }

  if (dbError.kind === 'UNIQUE') {
    if (
      dbError.target.includes('uq_property_reviews_contract') ||
      dbError.target.includes('contract_id')
    ) {
      throw DomainError.conflict(
        'PROPERTY_REVIEW_ALREADY_EXISTS',
        'A property review already exists for this contract.',
      );
    }
    throw DomainError.conflict(
      'PROPERTY_REVIEW_CONFLICT',
      'Property review conflicts with an existing record.',
    );
  }

  if (dbError.kind === 'FOREIGN_KEY') {
    if (dbError.target.includes('fk_property_reviews_contract')) {
      throw DomainError.notFound('CONTRACT_NOT_FOUND', 'Contract not found.');
    }
    throw DomainError.notFound(
      'RESOURCE_NOT_FOUND',
      'Referenced record was not found.',
    );
  }

  if (dbError.kind === 'CHECK') {
    if (dbError.target.includes('chk_property_reviews_rating')) {
      throw DomainError.validation(
        'INVALID_RATING',
        'Overall rating must be between 1.0 and 5.0.',
        { field: 'rating' },
      );
    }
    if (dbError.target.includes('chk_property_reviews_condition')) {
      throw DomainError.validation(
        'INVALID_CONDITION_RATING',
        'Condition rating must be between 1 and 5.',
        { field: 'condition_rating' },
      );
    }
    if (dbError.target.includes('chk_property_reviews_accuracy')) {
      throw DomainError.validation(
        'INVALID_ACCURACY_RATING',
        'Accuracy rating must be between 1 and 5.',
        { field: 'accuracy_rating' },
      );
    }
    if (dbError.target.includes('chk_property_reviews_cleanliness')) {
      throw DomainError.validation(
        'INVALID_CLEANLINESS_RATING',
        'Cleanliness rating must be between 1 and 5.',
        { field: 'cleanliness_rating' },
      );
    }
    if (dbError.target.includes('chk_property_reviews_noise')) {
      throw DomainError.validation(
        'INVALID_NOISE_RATING',
        'Noise rating must be between 1 and 5.',
        { field: 'noise_rating' },
      );
    }
    throw DomainError.validation(
      'CONSTRAINT_VIOLATION',
      'Input violates database constraints.',
    );
  }

  throw error;
}
