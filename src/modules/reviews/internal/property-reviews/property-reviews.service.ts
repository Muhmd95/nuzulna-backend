import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { NOTIFICATION_EVENTS } from '../../../../platform/notifications/notification-events.types.js';
import { NotificationEventPublisher } from '../../../../platform/notifications/notification-event.publisher.js';
import { DomainError } from '../../../../shared/errors/index.js';
import { IdentityFacade } from '../../../identity/identity.facade.js';
import type {
  AuthenticatedUser,
  AuthUserRole,
} from '../../../identity/public/auth.types.js';
import type { PublicUserSummary } from '../../../identity/public/identity.types.js';
import { PropertiesFacade } from '../../../properties/properties.facade.js';
import { RentalsFacade } from '../../../rentals/rentals.facade.js';
import {
  ListPropertyReviewsResponseDto,
  PropertyRatingSummaryResponseDto,
  PropertyReviewResponseDto,
  type CreatePropertyReviewDto,
  type ListApartmentPropertyReviewsQueryDto,
  type ListModerationPropertyReviewsQueryDto,
  type ListMyPropertyReviewsQueryDto,
  type UpdatePropertyReviewDto,
} from './dto/property-reviews.dto.js';
import { PropertyReviewsRepository } from './property-reviews.repository.js';
import type {
  PropertyReviewKeysetCursorInput,
  PropertyReviewKeysetPageResult,
  PropertyReviewRecord,
  PublicApartmentRatingSummary,
} from './property-reviews.types.js';

/** Property review eligibility, submission, duplicate limits, moderation, and rating summaries. */
@Injectable()
export class PropertyReviewsService {
  constructor(
    @Inject(PropertyReviewsRepository)
    private readonly repository: PropertyReviewsRepository,
    @Inject(RentalsFacade)
    private readonly rentalsFacade: RentalsFacade,
    @Inject(PropertiesFacade)
    private readonly propertiesFacade: PropertiesFacade,
    @Inject(IdentityFacade)
    private readonly identityFacade: IdentityFacade,
    @Inject(Logger)
    private readonly logger: Logger,
    @Inject(NotificationEventPublisher)
    private readonly notificationEvents: NotificationEventPublisher,
  ) {}

  async createPropertyReview(
    actor: AuthenticatedUser,
    dto: CreatePropertyReviewDto,
  ): Promise<PropertyReviewResponseDto> {
    assertRole(actor, ['standard']);
    const contractId = parseBigIntId(dto.contract_id, 'contract_id');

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

    const rating = computeOverallRating(
      dto.condition_rating,
      dto.accuracy_rating,
      dto.cleanliness_rating,
      dto.noise_rating,
    );

    const created = await this.repository.createPropertyReview({
      contractId,
      rating,
      conditionRating: dto.condition_rating,
      accuracyRating: dto.accuracy_rating,
      cleanlinessRating: dto.cleanliness_rating,
      noiseRating: dto.noise_rating,
      ...(dto.comment !== undefined ? { comment: dto.comment } : {}),
    });

    const authors = await this.loadAuthorsMap([created]);

    this.logger.log(
      {
        reviewId: created.review_id.toString(),
        contractId: dto.contract_id,
        apartmentId: contract.apartmentId,
        reviewerUserId: actor.userId,
      },
      'Property review created',
    );

    await this.notificationEvents.publish(
      NOTIFICATION_EVENTS.PROPERTY_REVIEW_RECEIVED,
      {
        reviewId: created.review_id.toString(),
        apartmentId: contract.apartmentId,
        landlordId: contract.landlordId,
        rating: Number(created.rating),
      },
    );

    return toPropertyReviewResponseDto(
      created,
      authors.get(created.contracts.rental_applications.user_id.toString()) ??
        null,
    );
  }

  async listMyPropertyReviews(
    actor: AuthenticatedUser,
    query: ListMyPropertyReviewsQueryDto,
  ): Promise<ListPropertyReviewsResponseDto> {
    const reviewerUserId = assertRole(actor, ['standard']);
    const cursor = parseKeysetCursor(query);
    const apartmentId =
      query.apartment_id !== undefined
        ? parseBigIntId(query.apartment_id, 'apartment_id')
        : undefined;

    const page = await this.repository.findMyPropertyReviewsKeyset({
      reviewerUserId,
      ...(apartmentId !== undefined ? { apartmentId } : {}),
      cursor,
      limit: query.limit,
    });

    const authors = await this.loadAuthorsMap(page.items);
    return toListPropertyReviewsResponseDto(page, authors);
  }

  async listApartmentPropertyReviews(
    apartmentIdRaw: string,
    query: ListApartmentPropertyReviewsQueryDto,
  ): Promise<ListPropertyReviewsResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    await this.assertApartmentExists(apartmentIdRaw);

    const cursor = parseKeysetCursor(query);
    const page = await this.repository.findApartmentPropertyReviewsKeyset({
      apartmentId,
      cursor,
      limit: query.limit,
    });

    const authors = await this.loadAuthorsMap(page.items);
    return toListPropertyReviewsResponseDto(page, authors);
  }

  async getApartmentRatingSummary(
    apartmentIdRaw: string,
  ): Promise<PropertyRatingSummaryResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    await this.assertApartmentExists(apartmentIdRaw);

    const summary =
      await this.repository.getApartmentRatingSummary(apartmentId);

    return PropertyRatingSummaryResponseDto.create({
      apartment_id: apartmentId.toString(),
      average_rating: summary.average_rating,
      review_count: summary.review_count,
      averages: summary.averages,
    } satisfies PropertyRatingSummaryResponseDto);
  }

  async getApartmentRatingSummaryForFacade(
    apartmentIdRaw: string,
  ): Promise<PublicApartmentRatingSummary> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    const summary =
      await this.repository.getApartmentRatingSummary(apartmentId);

    return {
      apartmentId: apartmentId.toString(),
      averageRating: summary.average_rating,
      reviewCount: summary.review_count,
      averages: summary.averages,
    };
  }

  async listModerationPropertyReviews(
    actor: AuthenticatedUser,
    query: ListModerationPropertyReviewsQueryDto,
  ): Promise<ListPropertyReviewsResponseDto> {
    assertRole(actor, ['moderator', 'admin']);

    if (
      query.min_rating !== undefined &&
      query.max_rating !== undefined &&
      query.min_rating > query.max_rating
    ) {
      throw DomainError.validation(
        'INVALID_RATING_RANGE',
        'min_rating must be less than or equal to max_rating.',
        { field: 'max_rating' },
      );
    }

    const cursor = parseKeysetCursor(query);
    const apartmentId =
      query.apartment_id !== undefined
        ? parseBigIntId(query.apartment_id, 'apartment_id')
        : undefined;
    const reviewerUserId =
      query.reviewer_user_id !== undefined
        ? parseBigIntId(query.reviewer_user_id, 'reviewer_user_id')
        : undefined;
    const contractId =
      query.contract_id !== undefined
        ? parseBigIntId(query.contract_id, 'contract_id')
        : undefined;

    const page = await this.repository.findModerationPropertyReviewsKeyset({
      ...(apartmentId !== undefined ? { apartmentId } : {}),
      ...(reviewerUserId !== undefined ? { reviewerUserId } : {}),
      ...(contractId !== undefined ? { contractId } : {}),
      ...(query.min_rating !== undefined
        ? { minRating: query.min_rating }
        : {}),
      ...(query.max_rating !== undefined
        ? { maxRating: query.max_rating }
        : {}),
      cursor,
      limit: query.limit,
    });

    const authors = await this.loadAuthorsMap(page.items);
    return toListPropertyReviewsResponseDto(page, authors);
  }

  async getPropertyReviewById(
    reviewIdRaw: string,
  ): Promise<PropertyReviewResponseDto> {
    const reviewId = parseBigIntId(reviewIdRaw, 'reviewId');
    const review = await this.repository.findPropertyReviewById(reviewId);
    if (!review) {
      throw DomainError.notFound(
        'PROPERTY_REVIEW_NOT_FOUND',
        'Property review not found.',
      );
    }

    const authors = await this.loadAuthorsMap([review]);
    return toPropertyReviewResponseDto(
      review,
      authors.get(review.contracts.rental_applications.user_id.toString()) ??
        null,
    );
  }

  async updatePropertyReview(
    actor: AuthenticatedUser,
    reviewIdRaw: string,
    dto: UpdatePropertyReviewDto,
  ): Promise<PropertyReviewResponseDto> {
    const callerId = assertRole(actor, ['standard']);
    const reviewId = parseBigIntId(reviewIdRaw, 'reviewId');

    if (Object.values(dto).every((value) => value === undefined)) {
      throw DomainError.validation(
        'EMPTY_UPDATE',
        'At least one field must be provided for update.',
      );
    }

    const existing = await this.repository.findPropertyReviewById(reviewId);
    if (!existing) {
      throw DomainError.notFound(
        'PROPERTY_REVIEW_NOT_FOUND',
        'Property review not found.',
      );
    }

    if (existing.contracts.rental_applications.user_id !== callerId) {
      throw DomainError.forbidden(
        'REVIEW_ACCESS_DENIED',
        'You do not have permission to modify this property review.',
      );
    }

    const hasSubRatingUpdate =
      dto.condition_rating !== undefined ||
      dto.accuracy_rating !== undefined ||
      dto.cleanliness_rating !== undefined ||
      dto.noise_rating !== undefined;

    let nextRating: number | undefined;
    if (hasSubRatingUpdate) {
      const nextCondition = dto.condition_rating ?? existing.condition_rating;
      const nextAccuracy = dto.accuracy_rating ?? existing.accuracy_rating;
      const nextCleanliness =
        dto.cleanliness_rating ?? existing.cleanliness_rating;
      const nextNoise = dto.noise_rating ?? existing.noise_rating;

      if (
        nextCondition === null ||
        nextAccuracy === null ||
        nextCleanliness === null ||
        nextNoise === null
      ) {
        throw DomainError.unprocessable(
          'INCOMPLETE_SUB_RATINGS',
          'All four sub-ratings are required to recompute the overall rating.',
        );
      }

      nextRating = computeOverallRating(
        nextCondition,
        nextAccuracy,
        nextCleanliness,
        nextNoise,
      );
    }

    const updated = await this.repository.updatePropertyReview({
      reviewId,
      ...(dto.comment !== undefined ? { comment: dto.comment } : {}),
      ...(dto.condition_rating !== undefined
        ? { conditionRating: dto.condition_rating }
        : {}),
      ...(dto.accuracy_rating !== undefined
        ? { accuracyRating: dto.accuracy_rating }
        : {}),
      ...(dto.cleanliness_rating !== undefined
        ? { cleanlinessRating: dto.cleanliness_rating }
        : {}),
      ...(dto.noise_rating !== undefined
        ? { noiseRating: dto.noise_rating }
        : {}),
      ...(nextRating !== undefined ? { rating: nextRating } : {}),
    });

    const authors = await this.loadAuthorsMap([updated]);

    this.logger.log(
      { reviewId: reviewIdRaw, reviewerUserId: actor.userId },
      'Property review updated',
    );

    return toPropertyReviewResponseDto(
      updated,
      authors.get(updated.contracts.rental_applications.user_id.toString()) ??
        null,
    );
  }

  async deletePropertyReview(
    actor: AuthenticatedUser,
    reviewIdRaw: string,
  ): Promise<void> {
    const callerId = assertRole(actor, ['standard', 'moderator', 'admin']);
    const reviewId = parseBigIntId(reviewIdRaw, 'reviewId');

    const existing = await this.repository.findPropertyReviewById(reviewId);
    if (!existing) {
      throw DomainError.notFound(
        'PROPERTY_REVIEW_NOT_FOUND',
        'Property review not found.',
      );
    }

    const isModeratorOrAdmin = hasAnyRole(actor, ['moderator', 'admin']);
    const isAuthor =
      existing.contracts.rental_applications.user_id === callerId &&
      hasAnyRole(actor, ['standard']);

    if (!isModeratorOrAdmin && !isAuthor) {
      throw DomainError.forbidden(
        'REVIEW_ACCESS_DENIED',
        'You do not have permission to delete this property review.',
      );
    }

    await this.repository.deletePropertyReview(reviewId);

    this.logger.log(
      {
        reviewId: reviewIdRaw,
        actorUserId: actor.userId,
        actorRole: actor.roleType,
      },
      'Property review deleted',
    );
  }

  private async assertApartmentExists(apartmentIdRaw: string): Promise<void> {
    const exists =
      await this.propertiesFacade.verifyApartmentExists(apartmentIdRaw);
    if (!exists) {
      throw DomainError.notFound('APARTMENT_NOT_FOUND', 'Apartment not found.');
    }
  }

  private async loadAuthorsMap(
    reviews: readonly PropertyReviewRecord[],
  ): Promise<ReadonlyMap<string, PublicUserSummary>> {
    if (reviews.length === 0) {
      return new Map();
    }

    const userIds = Array.from(
      new Set(
        reviews.map((review) =>
          review.contracts.rental_applications.user_id.toString(),
        ),
      ),
    );
    return this.identityFacade.getPublicUserSummaries(userIds);
  }
}

function computeOverallRating(
  condition: number,
  accuracy: number,
  cleanliness: number,
  noise: number,
): number {
  return (
    Math.round(((condition + accuracy + cleanliness + noise) / 4) * 10) / 10
  );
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
}): PropertyReviewKeysetCursorInput | undefined {
  if (query.after_created_at === undefined || query.after_id === undefined) {
    return undefined;
  }

  return {
    afterCreatedAt: new Date(query.after_created_at),
    afterReviewId: parseBigIntId(query.after_id, 'after_id'),
  };
}

function toNextCursorDto(cursor: PropertyReviewKeysetCursorInput | null): {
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

function toListPropertyReviewsResponseDto(
  page: PropertyReviewKeysetPageResult<PropertyReviewRecord>,
  authors: ReadonlyMap<string, PublicUserSummary>,
): ListPropertyReviewsResponseDto {
  return ListPropertyReviewsResponseDto.create({
    items: page.items.map((item) =>
      toPropertyReviewResponseDto(
        item,
        authors.get(item.contracts.rental_applications.user_id.toString()) ??
          null,
      ),
    ),
    next_cursor: toNextCursorDto(page.nextCursor),
    has_more: page.nextCursor !== null,
  } satisfies ListPropertyReviewsResponseDto);
}

function toPropertyReviewResponseDto(
  record: PropertyReviewRecord,
  author: PublicUserSummary | null,
): PropertyReviewResponseDto {
  const app = record.contracts.rental_applications;

  return PropertyReviewResponseDto.create({
    review_id: record.review_id.toString(),
    contract_id: record.contract_id.toString(),
    apartment_id: app.listings.apartment_id.toString(),
    listing_id: app.listing_id.toString(),
    rating: Number(record.rating),
    comment: record.comment,
    condition_rating: record.condition_rating,
    accuracy_rating: record.accuracy_rating,
    cleanliness_rating: record.cleanliness_rating,
    noise_rating: record.noise_rating,
    author: author
      ? {
          user_id: author.userId,
          display_name: author.displayName,
          profile_picture_url: author.profilePictureUrl,
        }
      : null,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  } satisfies PropertyReviewResponseDto);
}
