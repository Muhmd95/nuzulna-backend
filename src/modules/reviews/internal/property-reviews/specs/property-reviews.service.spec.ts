import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import type { NotificationEventPublisher } from '../../../../../platform/notifications/notification-event.publisher.js';
import { Prisma } from '../../../../../generated/prisma/client.js';
import type { IdentityFacade } from '../../../../identity/identity.facade.js';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type { PropertiesFacade } from '../../../../properties/properties.facade.js';
import type { PublicContractReviewContext } from '../../../../rentals/public/rentals.types.js';
import type { RentalsFacade } from '../../../../rentals/rentals.facade.js';
import type { PropertyReviewsRepository } from '../property-reviews.repository.js';
import { PropertyReviewsService } from '../property-reviews.service.js';
import type { PropertyReviewRecord } from '../property-reviews.types.js';

const STANDARD_USER: AuthenticatedUser = {
  userId: '42',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'standard',
  roles: ['standard'],
};

const OTHER_USER: AuthenticatedUser = {
  userId: '99',
  sessionId: '22222222-2222-4222-8222-222222222222',
  roleType: 'standard',
  roles: ['standard'],
};

const MODERATOR_USER: AuthenticatedUser = {
  userId: '7',
  sessionId: '33333333-3333-4333-8333-333333333333',
  roleType: 'moderator',
  roles: ['moderator'],
};

const LANDLORD_USER: AuthenticatedUser = {
  userId: '10',
  sessionId: '44444444-4444-4444-8444-444444444444',
  roleType: 'landlord',
  roles: ['landlord'],
};

function contractContext(
  overrides: Partial<PublicContractReviewContext> = {},
): PublicContractReviewContext {
  return {
    contractId: '101',
    status: 'completed',
    tenantUserId: '42',
    landlordId: '10',
    listingId: '77',
    apartmentId: '15',
    plannedStart: '2026-01-01T00:00:00.000Z',
    plannedEnd: '2026-06-01T00:00:00.000Z',
    ...overrides,
  };
}

function reviewRecord(
  overrides: Partial<PropertyReviewRecord> = {},
): PropertyReviewRecord {
  const ts = new Date('2026-12-17T10:00:00.000Z');
  return {
    review_id: 55n,
    contract_id: 101n,
    rating: new Prisma.Decimal('4.3'),
    comment: 'Clean and quiet',
    condition_rating: 4,
    accuracy_rating: 4,
    cleanliness_rating: 5,
    noise_rating: 4,
    created_at: ts,
    updated_at: ts,
    contracts: {
      rental_applications: {
        user_id: 42n,
        listing_id: 77n,
        listings: {
          apartment_id: 15n,
        },
      },
    },
    ...overrides,
  };
}

function createSut() {
  const repositoryMock = {
    createPropertyReview: vi.fn(),
    findPropertyReviewById: vi.fn(),
    findApartmentPropertyReviewsKeyset: vi.fn(),
    findMyPropertyReviewsKeyset: vi.fn(),
    findModerationPropertyReviewsKeyset: vi.fn(),
    updatePropertyReview: vi.fn(),
    deletePropertyReview: vi.fn(),
    getApartmentRatingSummary: vi.fn(),
  };
  const rentalsFacadeMock = {
    getContractForReview: vi.fn(),
  };
  const propertiesFacadeMock = {
    verifyApartmentExists: vi.fn(),
  };
  const identityFacadeMock = {
    getPublicUserSummaries: vi.fn(),
  };
  const log = vi.fn();
  const logger = { log } as unknown as Logger;
  const notificationEventsMock = {
    publish: vi.fn().mockResolvedValue(undefined),
  };

  const service = new PropertyReviewsService(
    repositoryMock as unknown as PropertyReviewsRepository,
    rentalsFacadeMock as unknown as RentalsFacade,
    propertiesFacadeMock as unknown as PropertiesFacade,
    identityFacadeMock as unknown as IdentityFacade,
    logger,
    notificationEventsMock as unknown as NotificationEventPublisher,
  );

  return {
    service,
    repositoryMock,
    rentalsFacadeMock,
    propertiesFacadeMock,
    identityFacadeMock,
    log,
    notificationEventsMock,
  };
}

describe('PropertyReviewsService', () => {
  it('computes rating, persists review, hydrates privacy-safe author, and logs on create', async () => {
    const {
      service,
      repositoryMock,
      rentalsFacadeMock,
      identityFacadeMock,
      log,
    } = createSut();

    rentalsFacadeMock.getContractForReview.mockResolvedValue(contractContext());
    repositoryMock.createPropertyReview.mockResolvedValue(reviewRecord());
    identityFacadeMock.getPublicUserSummaries.mockResolvedValue(
      new Map([
        [
          '42',
          {
            userId: '42',
            displayName: 'Nour',
            profilePictureUrl: 'https://cdn.example/nour.jpg',
            ratingValue: 4.9,
          },
        ],
      ]),
    );

    const created = await service.createPropertyReview(STANDARD_USER, {
      contract_id: '101',
      condition_rating: 4,
      accuracy_rating: 4,
      cleanliness_rating: 5,
      noise_rating: 4,
      comment: 'Clean and quiet',
    });

    expect(repositoryMock.createPropertyReview).toHaveBeenCalledWith({
      contractId: 101n,
      rating: 4.3,
      conditionRating: 4,
      accuracyRating: 4,
      cleanlinessRating: 5,
      noiseRating: 4,
      comment: 'Clean and quiet',
    });
    expect(created).toEqual({
      review_id: '55',
      contract_id: '101',
      apartment_id: '15',
      listing_id: '77',
      rating: 4.3,
      comment: 'Clean and quiet',
      condition_rating: 4,
      accuracy_rating: 4,
      cleanliness_rating: 5,
      noise_rating: 4,
      author: {
        user_id: '42',
        display_name: 'Nour',
        profile_picture_url: 'https://cdn.example/nour.jpg',
      },
      created_at: '2026-12-17T10:00:00.000Z',
      updated_at: '2026-12-17T10:00:00.000Z',
    });
    expect(log).toHaveBeenCalledWith(
      {
        reviewId: '55',
        contractId: '101',
        apartmentId: '15',
        reviewerUserId: '42',
      },
      'Property review created',
    );
  });

  it('rejects missing, unowned, uncompleted, or non-standard contract review submissions', async () => {
    const { service, rentalsFacadeMock } = createSut();

    await expect(
      service.createPropertyReview(LANDLORD_USER, {
        contract_id: '101',
        condition_rating: 5,
        accuracy_rating: 5,
        cleanliness_rating: 5,
        noise_rating: 5,
      }),
    ).rejects.toMatchObject({
      code: 'INSUFFICIENT_ROLE',
      category: 'FORBIDDEN',
    });

    rentalsFacadeMock.getContractForReview.mockResolvedValueOnce(null);
    await expect(
      service.createPropertyReview(STANDARD_USER, {
        contract_id: '101',
        condition_rating: 5,
        accuracy_rating: 5,
        cleanliness_rating: 5,
        noise_rating: 5,
      }),
    ).rejects.toMatchObject({
      code: 'CONTRACT_NOT_FOUND',
      category: 'NOT_FOUND',
    });

    rentalsFacadeMock.getContractForReview.mockResolvedValueOnce(
      contractContext({ tenantUserId: '99' }),
    );
    await expect(
      service.createPropertyReview(STANDARD_USER, {
        contract_id: '101',
        condition_rating: 5,
        accuracy_rating: 5,
        cleanliness_rating: 5,
        noise_rating: 5,
      }),
    ).rejects.toMatchObject({
      code: 'CONTRACT_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    rentalsFacadeMock.getContractForReview.mockResolvedValueOnce(
      contractContext({ status: 'active' }),
    );
    await expect(
      service.createPropertyReview(STANDARD_USER, {
        contract_id: '101',
        condition_rating: 5,
        accuracy_rating: 5,
        cleanliness_rating: 5,
        noise_rating: 5,
      }),
    ).rejects.toMatchObject({
      code: 'CONTRACT_NOT_COMPLETED',
      category: 'UNPROCESSABLE',
    });
  });

  it('lists apartment reviews and rating summaries after verifying apartment exists', async () => {
    const {
      service,
      repositoryMock,
      propertiesFacadeMock,
      identityFacadeMock,
    } = createSut();

    propertiesFacadeMock.verifyApartmentExists.mockResolvedValueOnce(false);
    await expect(
      service.listApartmentPropertyReviews('15', { limit: 20 }),
    ).rejects.toMatchObject({
      code: 'APARTMENT_NOT_FOUND',
      category: 'NOT_FOUND',
    });

    propertiesFacadeMock.verifyApartmentExists.mockResolvedValueOnce(false);
    await expect(service.getApartmentRatingSummary('15')).rejects.toMatchObject(
      {
        code: 'APARTMENT_NOT_FOUND',
        category: 'NOT_FOUND',
      },
    );

    propertiesFacadeMock.verifyApartmentExists.mockResolvedValue(true);
    repositoryMock.findApartmentPropertyReviewsKeyset.mockResolvedValue({
      items: [reviewRecord()],
      nextCursor: {
        afterCreatedAt: new Date('2026-12-17T10:00:00.000Z'),
        afterReviewId: 55n,
      },
    });
    identityFacadeMock.getPublicUserSummaries.mockResolvedValue(new Map());

    const page = await service.listApartmentPropertyReviews('15', { limit: 1 });
    expect(page.has_more).toBe(true);
    expect(page.next_cursor).toEqual({
      after_created_at: '2026-12-17T10:00:00.000Z',
      after_id: '55',
    });

    repositoryMock.getApartmentRatingSummary.mockResolvedValue({
      average_rating: 4.3,
      review_count: 1,
      averages: {
        condition: 4,
        accuracy: 4,
        cleanliness: 5,
        noise: 4,
      },
    });

    await expect(service.getApartmentRatingSummary('15')).resolves.toEqual({
      apartment_id: '15',
      average_rating: 4.3,
      review_count: 1,
      averages: {
        condition: 4,
        accuracy: 4,
        cleanliness: 5,
        noise: 4,
      },
    });

    await expect(
      service.getApartmentRatingSummaryForFacade('15'),
    ).resolves.toEqual({
      apartmentId: '15',
      averageRating: 4.3,
      reviewCount: 1,
      averages: {
        condition: 4,
        accuracy: 4,
        cleanliness: 5,
        noise: 4,
      },
    });
  });

  it('lists caller reviews and moderation queue with filters and role enforcement', async () => {
    const { service, repositoryMock, identityFacadeMock } = createSut();
    identityFacadeMock.getPublicUserSummaries.mockResolvedValue(new Map());

    repositoryMock.findMyPropertyReviewsKeyset.mockResolvedValue({
      items: [reviewRecord()],
      nextCursor: null,
    });
    const myPage = await service.listMyPropertyReviews(STANDARD_USER, {
      apartment_id: '15',
      limit: 20,
    });
    expect(repositoryMock.findMyPropertyReviewsKeyset).toHaveBeenCalledWith({
      reviewerUserId: 42n,
      apartmentId: 15n,
      cursor: undefined,
      limit: 20,
    });
    expect(myPage.has_more).toBe(false);

    await expect(
      service.listModerationPropertyReviews(STANDARD_USER, { limit: 20 }),
    ).rejects.toMatchObject({
      code: 'INSUFFICIENT_ROLE',
      category: 'FORBIDDEN',
    });

    repositoryMock.findModerationPropertyReviewsKeyset.mockResolvedValue({
      items: [],
      nextCursor: null,
    });
    await service.listModerationPropertyReviews(MODERATOR_USER, {
      apartment_id: '15',
      reviewer_user_id: '42',
      contract_id: '101',
      min_rating: 3,
      max_rating: 5,
      limit: 10,
    });
    expect(
      repositoryMock.findModerationPropertyReviewsKeyset,
    ).toHaveBeenCalledWith({
      apartmentId: 15n,
      reviewerUserId: 42n,
      contractId: 101n,
      minRating: 3,
      maxRating: 5,
      cursor: undefined,
      limit: 10,
    });
  });

  it('gets, updates (merging sub-ratings and recomputing rating), and deletes reviews with ownership/moderation rules', async () => {
    const { service, repositoryMock, identityFacadeMock, log } = createSut();
    identityFacadeMock.getPublicUserSummaries.mockResolvedValue(new Map());

    repositoryMock.findPropertyReviewById.mockResolvedValueOnce(null);
    await expect(service.getPropertyReviewById('55')).rejects.toMatchObject({
      code: 'PROPERTY_REVIEW_NOT_FOUND',
      category: 'NOT_FOUND',
    });

    repositoryMock.findPropertyReviewById.mockResolvedValueOnce(reviewRecord());
    await expect(service.getPropertyReviewById('55')).resolves.toMatchObject({
      review_id: '55',
      rating: 4.3,
    });

    repositoryMock.findPropertyReviewById.mockResolvedValueOnce(reviewRecord());
    await expect(
      service.updatePropertyReview(OTHER_USER, '55', { comment: 'Hijack' }),
    ).rejects.toMatchObject({
      code: 'REVIEW_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    repositoryMock.findPropertyReviewById.mockResolvedValueOnce(reviewRecord());
    repositoryMock.updatePropertyReview.mockResolvedValueOnce(
      reviewRecord({
        rating: new Prisma.Decimal('4.8'),
        condition_rating: 5,
        noise_rating: 5,
        comment: null,
      }),
    );

    const updated = await service.updatePropertyReview(STANDARD_USER, '55', {
      condition_rating: 5,
      noise_rating: 5,
      comment: null,
    });

    expect(repositoryMock.updatePropertyReview).toHaveBeenCalledWith({
      reviewId: 55n,
      comment: null,
      conditionRating: 5,
      noiseRating: 5,
      rating: 4.8,
    });
    expect(updated.rating).toBe(4.8);
    expect(updated.comment).toBeNull();

    repositoryMock.findPropertyReviewById.mockResolvedValueOnce(reviewRecord());
    await expect(
      service.deletePropertyReview(OTHER_USER, '55'),
    ).rejects.toMatchObject({
      code: 'REVIEW_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    repositoryMock.findPropertyReviewById.mockResolvedValueOnce(reviewRecord());
    await service.deletePropertyReview(MODERATOR_USER, '55');
    expect(repositoryMock.deletePropertyReview).toHaveBeenCalledWith(55n);
    expect(log).toHaveBeenCalledWith(
      { reviewId: '55', actorUserId: '7', actorRole: 'moderator' },
      'Property review deleted',
    );

    repositoryMock.findPropertyReviewById.mockResolvedValueOnce(reviewRecord());
    await service.deletePropertyReview(STANDARD_USER, '55');
    expect(repositoryMock.deletePropertyReview).toHaveBeenCalledWith(55n);
  });
});
