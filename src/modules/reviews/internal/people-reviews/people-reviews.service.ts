import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { NOTIFICATION_EVENTS } from '../../../../platform/notifications/notification-events.types.js';
import { NotificationEventPublisher } from '../../../../platform/notifications/notification-event.publisher.js';
import { DomainError } from '../../../../shared/errors/index.js';
import { IdentityFacade } from '../../../identity/identity.facade.js';
import type {
  AuthenticatedUser,
  AuthUserRole,
} from '../../../identity/public/auth.types.js';
import type { PublicUserSummary } from '../../../identity/public/identity.types.js';
import { RentalsFacade } from '../../../rentals/rentals.facade.js';
import {
  ListPersonReviewsResponseDto,
  PersonReviewResponseDto,
  UserRatingSummaryResponseDto,
  type CreatePersonReviewDto,
  type ListModerationPersonReviewsQueryDto,
  type ListMyPersonReviewsQueryDto,
  type ListUserPersonReviewsQueryDto,
  type UpdatePersonReviewDto,
} from './dto/people-reviews.dto.js';
import { PeopleReviewsRepository } from './people-reviews.repository.js';
import type {
  PersonReviewKeysetCursorInput,
  PersonReviewRecord,
  UserRatingSummaryRecord,
  UserRatingSummaryResult,
} from './people-reviews.types.js';

/** Co-tenant review service enforcing stay overlap, anti-self-review, ownership, and privacy rules. */
@Injectable()
export class PeopleReviewsService {
  constructor(
    @Inject(PeopleReviewsRepository)
    private readonly repository: PeopleReviewsRepository,
    @Inject(RentalsFacade)
    private readonly rentalsFacade: RentalsFacade,
    @Inject(IdentityFacade)
    private readonly identityFacade: IdentityFacade,
    @Inject(Logger)
    private readonly logger: Logger,
    @Inject(NotificationEventPublisher)
    private readonly notificationEvents: NotificationEventPublisher,
  ) {}

  async createPersonReview(
    actor: AuthenticatedUser,
    dto: CreatePersonReviewDto,
  ): Promise<PersonReviewResponseDto> {
    assertRole(actor, ['standard']);
    const contractId = parseBigIntId(dto.contract_id, 'contract_id');
    const reviewedUserId = parseBigIntId(
      dto.reviewed_user_id,
      'reviewed_user_id',
    );

    if (actor.userId === dto.reviewed_user_id) {
      throw DomainError.unprocessable(
        'SELF_REVIEW_FORBIDDEN',
        'You cannot submit a review about yourself.',
      );
    }

    const contract = await this.rentalsFacade.getContractForReview(
      dto.contract_id,
    );
    if (!contract) {
      throw DomainError.notFound('CONTRACT_NOT_FOUND', 'Contract not found.');
    }

    if (contract.tenantUserId !== actor.userId) {
      throw DomainError.forbidden(
        'CONTRACT_ACCESS_DENIED',
        'You do not have permission to review this contract.',
      );
    }

    if (contract.status !== 'completed') {
      throw DomainError.unprocessable(
        'CONTRACT_NOT_COMPLETED',
        'Only completed contracts can be reviewed.',
      );
    }

    const hasOverlap = await this.rentalsFacade.hasOverlappingCompletedContract(
      dto.contract_id,
      dto.reviewed_user_id,
    );
    if (!hasOverlap) {
      throw DomainError.unprocessable(
        'NO_OVERLAPPING_COMPLETED_STAY',
        'Reviewed user does not have an overlapping completed stay in this apartment.',
      );
    }

    const rating = computeOverallRating(
      dto.communication_rating,
      dto.respect_rating,
      dto.cleanliness_rating,
      dto.rules_adherence_rating,
    );

    const created = await this.repository.createPersonReview({
      reviewedUserId,
      contractId,
      rating,
      communicationRating: dto.communication_rating,
      respectRating: dto.respect_rating,
      cleanlinessRating: dto.cleanliness_rating,
      rulesAdherenceRating: dto.rules_adherence_rating,
      ...(dto.comment !== undefined ? { comment: dto.comment } : {}),
    });

    const usersMap = await this.loadUsersMap([created]);

    this.logger.log(
      {
        reviewId: created.review_id.toString(),
        contractId: dto.contract_id,
        authorUserId: actor.userId,
        reviewedUserId: dto.reviewed_user_id,
      },
      'Person review created',
    );

    await this.notificationEvents.publish(
      NOTIFICATION_EVENTS.PERSON_REVIEW_RECEIVED,
      {
        reviewId: created.review_id.toString(),
        reviewedUserId: dto.reviewed_user_id,
        rating: Number(created.rating),
      },
    );

    return toPersonReviewResponseDto(created, usersMap);
  }

  async listMyPersonReviews(
    actor: AuthenticatedUser,
    query: ListMyPersonReviewsQueryDto,
  ): Promise<ListPersonReviewsResponseDto> {
    const authorUserId = assertRole(actor, ['standard']);
    const cursor = parseKeysetCursor(query);
    const reviewedUserId =
      query.reviewed_user_id !== undefined
        ? parseBigIntId(query.reviewed_user_id, 'reviewed_user_id')
        : undefined;

    const page = await this.repository.findMyPersonReviewsKeyset({
      authorUserId,
      ...(reviewedUserId !== undefined ? { reviewedUserId } : {}),
      ...(cursor !== undefined ? { cursor } : {}),
      limit: query.limit,
    });

    const usersMap = await this.loadUsersMap(page.items);
    return toListPersonReviewsResponseDto(page, usersMap);
  }

  async listUserPersonReviews(
    userIdRaw: string,
    query: ListUserPersonReviewsQueryDto,
  ): Promise<ListPersonReviewsResponseDto> {
    const reviewedUserId = parseBigIntId(userIdRaw, 'userId');
    const targetSummaries = await this.identityFacade.getPublicUserSummaries([
      userIdRaw,
    ]);
    if (!targetSummaries.has(userIdRaw)) {
      throw DomainError.notFound('USER_NOT_FOUND', 'User not found.');
    }

    const cursor = parseKeysetCursor(query);
    const page = await this.repository.findUserPersonReviewsKeyset({
      reviewedUserId,
      ...(cursor !== undefined ? { cursor } : {}),
      limit: query.limit,
    });

    const usersMap = await this.loadUsersMap(page.items, targetSummaries);
    return toListPersonReviewsResponseDto(page, usersMap);
  }

  async getUserRatingSummary(
    userIdRaw: string,
  ): Promise<UserRatingSummaryResponseDto> {
    const reviewedUserId = parseBigIntId(userIdRaw, 'userId');
    const targetSummaries = await this.identityFacade.getPublicUserSummaries([
      userIdRaw,
    ]);
    if (!targetSummaries.has(userIdRaw)) {
      throw DomainError.notFound('USER_NOT_FOUND', 'User not found.');
    }

    const summary = await this.repository.getUserRatingSummary(reviewedUserId);
    return toUserRatingSummaryResponseDto(summary);
  }

  async listModerationPersonReviews(
    actor: AuthenticatedUser,
    query: ListModerationPersonReviewsQueryDto,
  ): Promise<ListPersonReviewsResponseDto> {
    assertRole(actor, ['moderator', 'admin']);
    const cursor = parseKeysetCursor(query);

    const reviewedUserId =
      query.reviewed_user_id !== undefined
        ? parseBigIntId(query.reviewed_user_id, 'reviewed_user_id')
        : undefined;
    const reviewerUserId =
      query.reviewer_user_id !== undefined
        ? parseBigIntId(query.reviewer_user_id, 'reviewer_user_id')
        : undefined;
    const contractId =
      query.contract_id !== undefined
        ? parseBigIntId(query.contract_id, 'contract_id')
        : undefined;

    const page = await this.repository.findModerationPersonReviewsKeyset({
      ...(reviewedUserId !== undefined ? { reviewedUserId } : {}),
      ...(reviewerUserId !== undefined ? { reviewerUserId } : {}),
      ...(contractId !== undefined ? { contractId } : {}),
      ...(query.min_rating !== undefined
        ? { minRating: query.min_rating }
        : {}),
      ...(query.max_rating !== undefined
        ? { maxRating: query.max_rating }
        : {}),
      ...(cursor !== undefined ? { cursor } : {}),
      limit: query.limit,
    });

    const usersMap = await this.loadUsersMap(page.items);
    return toListPersonReviewsResponseDto(page, usersMap);
  }

  async getPersonReviewById(
    reviewIdRaw: string,
  ): Promise<PersonReviewResponseDto> {
    const reviewId = parseBigIntId(reviewIdRaw, 'reviewId');
    const review = await this.repository.findPersonReviewById(reviewId);
    if (!review) {
      throw DomainError.notFound(
        'PERSON_REVIEW_NOT_FOUND',
        'Person review not found.',
      );
    }

    const usersMap = await this.loadUsersMap([review]);
    return toPersonReviewResponseDto(review, usersMap);
  }

  async updatePersonReview(
    actor: AuthenticatedUser,
    reviewIdRaw: string,
    dto: UpdatePersonReviewDto,
  ): Promise<PersonReviewResponseDto> {
    const callerId = assertRole(actor, ['standard']);
    const reviewId = parseBigIntId(reviewIdRaw, 'reviewId');
    const existing = await this.repository.findPersonReviewById(reviewId);
    if (!existing) {
      throw DomainError.notFound(
        'PERSON_REVIEW_NOT_FOUND',
        'Person review not found.',
      );
    }

    if (existing.contracts.rental_applications.user_id !== callerId) {
      throw DomainError.forbidden(
        'REVIEW_ACCESS_DENIED',
        'You do not have permission to modify this person review.',
      );
    }

    const nextCommunication =
      dto.communication_rating ?? existing.communication_rating;
    const nextRespect = dto.respect_rating ?? existing.respect_rating;
    const nextCleanliness =
      dto.cleanliness_rating ?? existing.cleanliness_rating;
    const nextRulesAdherence =
      dto.rules_adherence_rating ?? existing.rules_adherence_rating;

    const hasSubRatingUpdate =
      dto.communication_rating !== undefined ||
      dto.respect_rating !== undefined ||
      dto.cleanliness_rating !== undefined ||
      dto.rules_adherence_rating !== undefined;

    const subRatings = [
      nextCommunication,
      nextRespect,
      nextCleanliness,
      nextRulesAdherence,
    ].filter((value): value is number => value !== null);

    const nextRating =
      hasSubRatingUpdate && subRatings.length > 0
        ? Math.round(
            (subRatings.reduce((sum, value) => sum + value, 0) /
              subRatings.length) *
              10,
          ) / 10
        : Number(existing.rating);

    const updated = await this.repository.updatePersonReview({
      reviewId,
      rating: nextRating,
      ...(dto.comment !== undefined ? { comment: dto.comment } : {}),
      ...(dto.communication_rating !== undefined
        ? { communicationRating: dto.communication_rating }
        : {}),
      ...(dto.respect_rating !== undefined
        ? { respectRating: dto.respect_rating }
        : {}),
      ...(dto.cleanliness_rating !== undefined
        ? { cleanlinessRating: dto.cleanliness_rating }
        : {}),
      ...(dto.rules_adherence_rating !== undefined
        ? { rulesAdherenceRating: dto.rules_adherence_rating }
        : {}),
    });

    const usersMap = await this.loadUsersMap([updated]);

    this.logger.log(
      { reviewId: reviewIdRaw, authorUserId: actor.userId },
      'Person review updated',
    );

    return toPersonReviewResponseDto(updated, usersMap);
  }

  async deletePersonReview(
    actor: AuthenticatedUser,
    reviewIdRaw: string,
  ): Promise<void> {
    const callerId = assertRole(actor, ['standard', 'moderator', 'admin']);
    const reviewId = parseBigIntId(reviewIdRaw, 'reviewId');
    const existing = await this.repository.findPersonReviewById(reviewId);
    if (!existing) {
      throw DomainError.notFound(
        'PERSON_REVIEW_NOT_FOUND',
        'Person review not found.',
      );
    }

    const isModeratorOrAdmin = hasAnyRole(actor, ['moderator', 'admin']);
    const isAuthor =
      existing.contracts.rental_applications.user_id === callerId;
    if (!isModeratorOrAdmin && !isAuthor) {
      throw DomainError.forbidden(
        'REVIEW_ACCESS_DENIED',
        'You do not have permission to delete this person review.',
      );
    }

    await this.repository.deletePersonReview(reviewId);

    this.logger.log(
      {
        reviewId: reviewIdRaw,
        actorUserId: actor.userId,
        isModeratorAction: isModeratorOrAdmin && !isAuthor,
      },
      'Person review deleted',
    );
  }

  async getUserRatingSummaryForFacade(
    userIdRaw: string,
  ): Promise<UserRatingSummaryResult> {
    const reviewedUserId = parseBigIntId(userIdRaw, 'userId');
    const summary = await this.repository.getUserRatingSummary(reviewedUserId);

    return {
      userId: summary.user_id.toString(),
      averageRating: roundToTwoDecimals(summary.average_rating),
      reviewCount: summary.review_count,
      averages: {
        communication: roundToTwoDecimals(summary.communication),
        respect: roundToTwoDecimals(summary.respect),
        cleanliness: roundToTwoDecimals(summary.cleanliness),
        rulesAdherence: roundToTwoDecimals(summary.rules_adherence),
      },
    };
  }

  private async loadUsersMap(
    records: readonly PersonReviewRecord[],
    preloaded?: ReadonlyMap<string, PublicUserSummary>,
  ): Promise<ReadonlyMap<string, PublicUserSummary>> {
    if (records.length === 0) {
      return preloaded ?? new Map();
    }

    const neededIds = new Set<string>();
    for (const record of records) {
      const authorId = record.contracts.rental_applications.user_id.toString();
      const reviewedUserId = record.reviewed_user_id.toString();
      if (!preloaded?.has(authorId)) {
        neededIds.add(authorId);
      }
      if (!preloaded?.has(reviewedUserId)) {
        neededIds.add(reviewedUserId);
      }
    }

    if (neededIds.size === 0) {
      return preloaded ?? new Map();
    }

    const fetched = await this.identityFacade.getPublicUserSummaries(
      Array.from(neededIds),
    );
    if (!preloaded || preloaded.size === 0) {
      return fetched;
    }

    const merged = new Map<string, PublicUserSummary>(preloaded);
    for (const [id, summary] of fetched) {
      merged.set(id, summary);
    }
    return merged;
  }
}

function computeOverallRating(
  communication: number,
  respect: number,
  cleanliness: number,
  rulesAdherence: number,
): number {
  return (
    Math.round(
      ((communication + respect + cleanliness + rulesAdherence) / 4) * 10,
    ) / 10
  );
}

function roundToTwoDecimals(
  value: Prisma.Decimal | number | null,
): number | null {
  if (value === null) {
    return null;
  }
  return Math.round(Number(value) * 100) / 100;
}

function parseBigIntId(raw: string, fieldName: string): bigint {
  if (!/^[1-9]\d*$/.test(raw)) {
    throw DomainError.validation(
      'INVALID_ID',
      `${fieldName} must be a positive integer string.`,
      { field: fieldName },
    );
  }
  return BigInt(raw);
}

function hasAnyRole(
  user: AuthenticatedUser,
  allowedRoles: readonly AuthUserRole[],
): boolean {
  return (
    allowedRoles.includes(user.roleType) ||
    user.roles.some((role) => allowedRoles.includes(role))
  );
}

function assertRole(
  user: AuthenticatedUser,
  allowedRoles: readonly AuthUserRole[],
): bigint {
  const callerId = parseBigIntId(user.userId, 'userId');
  if (!hasAnyRole(user, allowedRoles)) {
    throw DomainError.forbidden(
      'INSUFFICIENT_ROLE',
      'You do not have permission to perform this action.',
    );
  }
  return callerId;
}

function parseKeysetCursor(query: {
  readonly after_created_at?: string | undefined;
  readonly after_id?: string | undefined;
}): PersonReviewKeysetCursorInput | undefined {
  if (query.after_created_at === undefined || query.after_id === undefined) {
    return undefined;
  }
  return {
    afterCreatedAt: new Date(query.after_created_at),
    afterReviewId: parseBigIntId(query.after_id, 'after_id'),
  };
}

function toNextCursorDto(cursor: PersonReviewKeysetCursorInput | null): {
  readonly after_created_at: string;
  readonly after_id: string;
} | null {
  if (!cursor) {
    return null;
  }
  return {
    after_created_at: cursor.afterCreatedAt.toISOString(),
    after_id: cursor.afterReviewId.toString(),
  };
}

function toReviewUserSummary(summary: PublicUserSummary | null): {
  readonly user_id: string;
  readonly display_name: string;
  readonly profile_picture_url: string | null;
} | null {
  if (!summary) {
    return null;
  }
  return {
    user_id: summary.userId,
    display_name: summary.displayName,
    profile_picture_url: summary.profilePictureUrl,
  };
}

function toPersonReviewResponseDto(
  record: PersonReviewRecord,
  usersMap: ReadonlyMap<string, PublicUserSummary>,
): PersonReviewResponseDto {
  const authorId = record.contracts.rental_applications.user_id.toString();
  const reviewedUserId = record.reviewed_user_id.toString();

  return PersonReviewResponseDto.create({
    review_id: record.review_id.toString(),
    contract_id: record.contract_id.toString(),
    reviewed_user_id: reviewedUserId,
    apartment_id:
      record.contracts.rental_applications.listings.apartment_id.toString(),
    rating: Number(record.rating),
    comment: record.comment,
    communication_rating: record.communication_rating,
    respect_rating: record.respect_rating,
    cleanliness_rating: record.cleanliness_rating,
    rules_adherence_rating: record.rules_adherence_rating,
    author: toReviewUserSummary(usersMap.get(authorId) ?? null),
    reviewed_user: toReviewUserSummary(usersMap.get(reviewedUserId) ?? null),
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  } satisfies PersonReviewResponseDto);
}

function toListPersonReviewsResponseDto(
  page: {
    readonly items: readonly PersonReviewRecord[];
    readonly nextCursor: PersonReviewKeysetCursorInput | null;
  },
  usersMap: ReadonlyMap<string, PublicUserSummary>,
): ListPersonReviewsResponseDto {
  return ListPersonReviewsResponseDto.create({
    items: page.items.map((item) => toPersonReviewResponseDto(item, usersMap)),
    next_cursor: toNextCursorDto(page.nextCursor),
    has_more: page.nextCursor !== null,
  } satisfies ListPersonReviewsResponseDto);
}

function toUserRatingSummaryResponseDto(
  record: UserRatingSummaryRecord,
): UserRatingSummaryResponseDto {
  return UserRatingSummaryResponseDto.create({
    user_id: record.user_id.toString(),
    average_rating: roundToTwoDecimals(record.average_rating),
    review_count: record.review_count,
    averages: {
      communication: roundToTwoDecimals(record.communication),
      respect: roundToTwoDecimals(record.respect),
      cleanliness: roundToTwoDecimals(record.cleanliness),
      rules_adherence: roundToTwoDecimals(record.rules_adherence),
    },
  } satisfies UserRatingSummaryResponseDto);
}
