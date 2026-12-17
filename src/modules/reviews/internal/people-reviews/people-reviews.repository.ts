import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { parsePrismaError } from '../../../../platform/database/prisma-error.mapper.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type {
  CreatePersonReviewInput,
  ListModerationPersonReviewsInput,
  ListMyPersonReviewsInput,
  ListUserPersonReviewsInput,
  PersonReviewKeysetCursorInput,
  PersonReviewKeysetPageResult,
  PersonReviewRecord,
  UpdatePersonReviewInput,
  UserRatingSummaryRecord,
} from './people-reviews.types.js';

const PERSON_REVIEW_SELECT = {
  review_id: true,
  reviewed_user_id: true,
  contract_id: true,
  rating: true,
  comment: true,
  communication_rating: true,
  respect_rating: true,
  cleanliness_rating: true,
  rules_adherence_rating: true,
  created_at: true,
  updated_at: true,
  contracts: {
    select: {
      rental_applications: {
        select: {
          user_id: true,
          listings: {
            select: {
              apartment_id: true,
            },
          },
        },
      },
    },
  },
} as const satisfies Prisma.person_reviewsSelect;

/** Persistence layer for `person_reviews`. */
@Injectable()
export class PeopleReviewsRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  async createPersonReview(
    input: CreatePersonReviewInput,
  ): Promise<PersonReviewRecord> {
    try {
      return await this.prisma.person_reviews.create({
        data: {
          reviewed_user_id: input.reviewedUserId,
          contract_id: input.contractId,
          rating: input.rating,
          communication_rating: input.communicationRating,
          respect_rating: input.respectRating,
          cleanliness_rating: input.cleanlinessRating,
          rules_adherence_rating: input.rulesAdherenceRating,
          ...(input.comment !== undefined ? { comment: input.comment } : {}),
        },
        select: PERSON_REVIEW_SELECT,
      });
    } catch (error: unknown) {
      mapPeopleReviewsPersistenceError(error);
    }
  }

  async findPersonReviewById(
    reviewId: bigint,
  ): Promise<PersonReviewRecord | null> {
    try {
      return await this.prisma.person_reviews.findUnique({
        where: { review_id: reviewId },
        select: PERSON_REVIEW_SELECT,
      });
    } catch (error: unknown) {
      mapPeopleReviewsPersistenceError(error);
    }
  }

  async findUserPersonReviewsKeyset(
    input: ListUserPersonReviewsInput,
  ): Promise<PersonReviewKeysetPageResult<PersonReviewRecord>> {
    try {
      const filters: Prisma.person_reviewsWhereInput[] = [
        { reviewed_user_id: input.reviewedUserId },
      ];

      if (input.cursor) {
        filters.push(buildCreatedAtKeysetWhere(input.cursor));
      }

      const rows = await this.prisma.person_reviews.findMany({
        where: { AND: filters },
        orderBy: [{ created_at: 'desc' }, { review_id: 'desc' }],
        take: input.limit + 1,
        select: PERSON_REVIEW_SELECT,
      });

      return toCreatedAtKeysetPageResult(rows, input.limit);
    } catch (error: unknown) {
      mapPeopleReviewsPersistenceError(error);
    }
  }

  async findMyPersonReviewsKeyset(
    input: ListMyPersonReviewsInput,
  ): Promise<PersonReviewKeysetPageResult<PersonReviewRecord>> {
    try {
      const filters: Prisma.person_reviewsWhereInput[] = [
        {
          contracts: {
            rental_applications: {
              user_id: input.authorUserId,
            },
          },
        },
      ];

      if (input.reviewedUserId !== undefined) {
        filters.push({ reviewed_user_id: input.reviewedUserId });
      }
      if (input.cursor) {
        filters.push(buildCreatedAtKeysetWhere(input.cursor));
      }

      const rows = await this.prisma.person_reviews.findMany({
        where: { AND: filters },
        orderBy: [{ created_at: 'desc' }, { review_id: 'desc' }],
        take: input.limit + 1,
        select: PERSON_REVIEW_SELECT,
      });

      return toCreatedAtKeysetPageResult(rows, input.limit);
    } catch (error: unknown) {
      mapPeopleReviewsPersistenceError(error);
    }
  }

  async findModerationPersonReviewsKeyset(
    input: ListModerationPersonReviewsInput,
  ): Promise<PersonReviewKeysetPageResult<PersonReviewRecord>> {
    try {
      const filters: Prisma.person_reviewsWhereInput[] = [];

      if (input.reviewedUserId !== undefined) {
        filters.push({ reviewed_user_id: input.reviewedUserId });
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
      if (input.cursor) {
        filters.push(buildCreatedAtKeysetWhere(input.cursor));
      }

      const rows = await this.prisma.person_reviews.findMany({
        ...(filters.length > 0 ? { where: { AND: filters } } : {}),
        orderBy: [{ created_at: 'desc' }, { review_id: 'desc' }],
        take: input.limit + 1,
        select: PERSON_REVIEW_SELECT,
      });

      return toCreatedAtKeysetPageResult(rows, input.limit);
    } catch (error: unknown) {
      mapPeopleReviewsPersistenceError(error);
    }
  }

  async updatePersonReview(
    input: UpdatePersonReviewInput,
  ): Promise<PersonReviewRecord> {
    try {
      return await this.prisma.person_reviews.update({
        where: { review_id: input.reviewId },
        data: {
          rating: input.rating,
          ...(input.comment !== undefined ? { comment: input.comment } : {}),
          ...(input.communicationRating !== undefined
            ? { communication_rating: input.communicationRating }
            : {}),
          ...(input.respectRating !== undefined
            ? { respect_rating: input.respectRating }
            : {}),
          ...(input.cleanlinessRating !== undefined
            ? { cleanliness_rating: input.cleanlinessRating }
            : {}),
          ...(input.rulesAdherenceRating !== undefined
            ? { rules_adherence_rating: input.rulesAdherenceRating }
            : {}),
        },
        select: PERSON_REVIEW_SELECT,
      });
    } catch (error: unknown) {
      mapPeopleReviewsPersistenceError(error);
    }
  }

  async deletePersonReview(reviewId: bigint): Promise<void> {
    try {
      await this.prisma.person_reviews.delete({
        where: { review_id: reviewId },
      });
    } catch (error: unknown) {
      mapPeopleReviewsPersistenceError(error);
    }
  }

  async getUserRatingSummary(
    reviewedUserId: bigint,
  ): Promise<UserRatingSummaryRecord> {
    try {
      const aggregate = await this.prisma.person_reviews.aggregate({
        where: { reviewed_user_id: reviewedUserId },
        _count: { review_id: true },
        _avg: {
          rating: true,
          communication_rating: true,
          respect_rating: true,
          cleanliness_rating: true,
          rules_adherence_rating: true,
        },
      });

      return {
        user_id: reviewedUserId,
        average_rating: aggregate._avg.rating,
        review_count: aggregate._count.review_id,
        communication: aggregate._avg.communication_rating,
        respect: aggregate._avg.respect_rating,
        cleanliness: aggregate._avg.cleanliness_rating,
        rules_adherence: aggregate._avg.rules_adherence_rating,
      };
    } catch (error: unknown) {
      mapPeopleReviewsPersistenceError(error);
    }
  }
}

function buildCreatedAtKeysetWhere(cursor: PersonReviewKeysetCursorInput): {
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

function toCreatedAtKeysetPageResult<
  TRecord extends { readonly created_at: Date; readonly review_id: bigint },
>(
  rows: readonly TRecord[],
  limit: number,
): PersonReviewKeysetPageResult<TRecord> {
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

function mapPeopleReviewsPersistenceError(error: unknown): never {
  if (error instanceof DomainError) {
    throw error;
  }

  const dbError = parsePrismaError(error);
  if (!dbError) {
    throw error;
  }

  if (dbError.kind === 'NOT_FOUND') {
    throw DomainError.notFound(
      'PERSON_REVIEW_NOT_FOUND',
      'Person review not found.',
    );
  }

  if (dbError.kind === 'UNIQUE') {
    if (
      dbError.target.includes('uq_person_reviews_target_contract') ||
      (dbError.target.includes('reviewed_user_id') &&
        dbError.target.includes('contract_id'))
    ) {
      throw DomainError.conflict(
        'PERSON_REVIEW_ALREADY_EXISTS',
        'A review for this co-tenant and contract already exists.',
      );
    }
    throw DomainError.conflict(
      'PERSON_REVIEW_CONFLICT',
      'Person review conflicts with an existing record.',
    );
  }

  if (dbError.kind === 'FOREIGN_KEY') {
    if (dbError.target.includes('fk_person_reviews_target')) {
      throw DomainError.notFound('USER_NOT_FOUND', 'Reviewed user not found.');
    }
    if (dbError.target.includes('fk_person_reviews_contract')) {
      throw DomainError.notFound('CONTRACT_NOT_FOUND', 'Contract not found.');
    }
    throw DomainError.notFound(
      'RESOURCE_NOT_FOUND',
      'Referenced record was not found.',
    );
  }

  if (dbError.kind === 'CHECK') {
    throw DomainError.validation(
      'INVALID_REVIEW_RATING',
      'Review rating values violate database range constraints.',
    );
  }

  throw error;
}
