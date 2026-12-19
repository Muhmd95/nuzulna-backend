import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import type { NotificationEventPublisher } from '../../../../../platform/notifications/notification-event.publisher.js';
import { Prisma } from '../../../../../generated/prisma/client.js';
import type { IdentityFacade } from '../../../../identity/identity.facade.js';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type { PublicUserSummary } from '../../../../identity/public/identity.types.js';
import type { PublicContractReviewContext } from '../../../../rentals/public/rentals.types.js';
import type { RentalsFacade } from '../../../../rentals/rentals.facade.js';
import type { PeopleReviewsRepository } from '../people-reviews.repository.js';
import { PeopleReviewsService } from '../people-reviews.service.js';
import type { PersonReviewRecord } from '../people-reviews.types.js';

const REVIEWER: AuthenticatedUser = {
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

const MODERATOR: AuthenticatedUser = {
  userId: '7',
  sessionId: '33333333-3333-4333-8333-333333333333',
  roleType: 'moderator',
  roles: ['moderator'],
};

const LANDLORD: AuthenticatedUser = {
  userId: '5',
  sessionId: '44444444-4444-4444-8444-444444444444',
  roleType: 'landlord',
  roles: ['landlord'],
};

function completedContract(
  overrides: Partial<PublicContractReviewContext> = {},
): PublicContractReviewContext {
  return {
    contractId: '10',
    status: 'completed',
    tenantUserId: '42',
    landlordId: '5',
    listingId: '88',
    apartmentId: '7',
    plannedStart: '2026-01-01T00:00:00.000Z',
    plannedEnd: '2026-06-01T00:00:00.000Z',
    ...overrides,
  };
}

function personReviewRecord(
  overrides: Partial<PersonReviewRecord> = {},
): PersonReviewRecord {
  const ts = new Date('2026-12-17T00:00:00.000Z');
  return {
    review_id: 1n,
    reviewed_user_id: 25n,
    contract_id: 10n,
    rating: new Prisma.Decimal('4.3'),
    comment: 'Quiet and clean roommate.',
    communication_rating: 5,
    respect_rating: 4,
    cleanliness_rating: 4,
    rules_adherence_rating: 4,
    created_at: ts,
    updated_at: ts,
    contracts: {
      rental_applications: {
        user_id: 42n,
        listings: {
          apartment_id: 7n,
        },
      },
    },
    ...overrides,
  };
}

const USER_SUMMARIES = new Map<string, PublicUserSummary>([
  [
    '42',
    {
      userId: '42',
      displayName: 'Nour',
      profilePictureUrl: null,
      ratingValue: 4.8,
    },
  ],
  [
    '25',
    {
      userId: '25',
      displayName: 'Omar',
      profilePictureUrl: 'https://cdn.example.test/omar.jpg',
      ratingValue: 4.3,
    },
  ],
]);

function createSut() {
  const repositoryMock = {
    createPersonReview: vi.fn(),
    findPersonReviewById: vi.fn(),
    findUserPersonReviewsKeyset: vi.fn(),
    findMyPersonReviewsKeyset: vi.fn(),
    findModerationPersonReviewsKeyset: vi.fn(),
    updatePersonReview: vi.fn(),
    deletePersonReview: vi.fn(),
    getUserRatingSummary: vi.fn(),
  };
  const rentalsFacadeMock = {
    getContractForReview: vi.fn(),
    hasOverlappingCompletedContract: vi.fn(),
  };
  const identityFacadeMock = {
    getPublicUserSummaries: vi.fn(),
  };
  const log = vi.fn();
  const logger = { log } as unknown as Logger;
  const notificationEventsMock = {
    publish: vi.fn().mockResolvedValue(undefined),
  };

  const service = new PeopleReviewsService(
    repositoryMock as unknown as PeopleReviewsRepository,
    rentalsFacadeMock as unknown as RentalsFacade,
    identityFacadeMock as unknown as IdentityFacade,
    logger,
    notificationEventsMock as unknown as NotificationEventPublisher,
  );

  return {
    service,
    repositoryMock,
    rentalsFacadeMock,
    identityFacadeMock,
    log,
    notificationEventsMock,
  };
}

describe('PeopleReviewsService', () => {
  it('creates a co-tenant review, computes rounded rating, and hydrates privacy-safe summaries', async () => {
    const {
      service,
      repositoryMock,
      rentalsFacadeMock,
      identityFacadeMock,
      log,
    } = createSut();

    rentalsFacadeMock.getContractForReview.mockResolvedValue(
      completedContract(),
    );
    rentalsFacadeMock.hasOverlappingCompletedContract.mockResolvedValue(true);
    repositoryMock.createPersonReview.mockResolvedValue(personReviewRecord());
    identityFacadeMock.getPublicUserSummaries.mockResolvedValue(USER_SUMMARIES);

    const result = await service.createPersonReview(REVIEWER, {
      contract_id: '10',
      reviewed_user_id: '25',
      communication_rating: 5,
      respect_rating: 4,
      cleanliness_rating: 4,
      rules_adherence_rating: 4,
      comment: 'Quiet and clean roommate.',
    });

    expect(repositoryMock.createPersonReview).toHaveBeenCalledWith({
      reviewedUserId: 25n,
      contractId: 10n,
      rating: 4.3,
      communicationRating: 5,
      respectRating: 4,
      cleanlinessRating: 4,
      rulesAdherenceRating: 4,
      comment: 'Quiet and clean roommate.',
    });
    expect(result).toEqual({
      review_id: '1',
      contract_id: '10',
      reviewed_user_id: '25',
      apartment_id: '7',
      rating: 4.3,
      comment: 'Quiet and clean roommate.',
      communication_rating: 5,
      respect_rating: 4,
      cleanliness_rating: 4,
      rules_adherence_rating: 4,
      author: {
        user_id: '42',
        display_name: 'Nour',
        profile_picture_url: null,
      },
      reviewed_user: {
        user_id: '25',
        display_name: 'Omar',
        profile_picture_url: 'https://cdn.example.test/omar.jpg',
      },
      created_at: '2026-12-17T00:00:00.000Z',
      updated_at: '2026-12-17T00:00:00.000Z',
    });
    expect(log).toHaveBeenCalledWith(
      {
        reviewId: '1',
        contractId: '10',
        authorUserId: '42',
        reviewedUserId: '25',
      },
      'Person review created',
    );
  });

  it('enforces role, anti-self-review, contract existence/ownership/completion, and stay overlap rules', async () => {
    const { service, rentalsFacadeMock } = createSut();

    await expect(
      service.createPersonReview(LANDLORD, {
        contract_id: '10',
        reviewed_user_id: '25',
        communication_rating: 5,
        respect_rating: 5,
        cleanliness_rating: 5,
        rules_adherence_rating: 5,
      }),
    ).rejects.toMatchObject({
      code: 'INSUFFICIENT_ROLE',
      category: 'FORBIDDEN',
    });

    await expect(
      service.createPersonReview(REVIEWER, {
        contract_id: '10',
        reviewed_user_id: '42',
        communication_rating: 5,
        respect_rating: 5,
        cleanliness_rating: 5,
        rules_adherence_rating: 5,
      }),
    ).rejects.toMatchObject({
      code: 'SELF_REVIEW_FORBIDDEN',
      category: 'UNPROCESSABLE',
    });

    rentalsFacadeMock.getContractForReview.mockResolvedValueOnce(null);
    await expect(
      service.createPersonReview(REVIEWER, {
        contract_id: '10',
        reviewed_user_id: '25',
        communication_rating: 5,
        respect_rating: 5,
        cleanliness_rating: 5,
        rules_adherence_rating: 5,
      }),
    ).rejects.toMatchObject({
      code: 'CONTRACT_NOT_FOUND',
      category: 'NOT_FOUND',
    });

    rentalsFacadeMock.getContractForReview.mockResolvedValueOnce(
      completedContract({ tenantUserId: '99' }),
    );
    await expect(
      service.createPersonReview(REVIEWER, {
        contract_id: '10',
        reviewed_user_id: '25',
        communication_rating: 5,
        respect_rating: 5,
        cleanliness_rating: 5,
        rules_adherence_rating: 5,
      }),
    ).rejects.toMatchObject({
      code: 'CONTRACT_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    rentalsFacadeMock.getContractForReview.mockResolvedValueOnce(
      completedContract({ status: 'active' }),
    );
    await expect(
      service.createPersonReview(REVIEWER, {
        contract_id: '10',
        reviewed_user_id: '25',
        communication_rating: 5,
        respect_rating: 5,
        cleanliness_rating: 5,
        rules_adherence_rating: 5,
      }),
    ).rejects.toMatchObject({
      code: 'CONTRACT_NOT_COMPLETED',
      category: 'UNPROCESSABLE',
    });

    rentalsFacadeMock.getContractForReview.mockResolvedValueOnce(
      completedContract(),
    );
    rentalsFacadeMock.hasOverlappingCompletedContract.mockResolvedValueOnce(
      false,
    );
    await expect(
      service.createPersonReview(REVIEWER, {
        contract_id: '10',
        reviewed_user_id: '25',
        communication_rating: 5,
        respect_rating: 5,
        cleanliness_rating: 5,
        rules_adherence_rating: 5,
      }),
    ).rejects.toMatchObject({
      code: 'NO_OVERLAPPING_COMPLETED_STAY',
      category: 'UNPROCESSABLE',
    });
  });

  it('lists authored, public user, and moderation reviews and checks target user existence', async () => {
    const { service, repositoryMock, identityFacadeMock } = createSut();

    identityFacadeMock.getPublicUserSummaries.mockResolvedValueOnce(new Map());
    await expect(
      service.listUserPersonReviews('999', { limit: 20 }),
    ).rejects.toMatchObject({
      code: 'USER_NOT_FOUND',
      category: 'NOT_FOUND',
    });

    identityFacadeMock.getPublicUserSummaries
      .mockResolvedValueOnce(new Map([['25', USER_SUMMARIES.get('25')!]]))
      .mockResolvedValueOnce(new Map([['42', USER_SUMMARIES.get('42')!]]));
    repositoryMock.findUserPersonReviewsKeyset.mockResolvedValueOnce({
      items: [personReviewRecord()],
      nextCursor: {
        afterCreatedAt: new Date('2026-12-17T00:00:00.000Z'),
        afterReviewId: 1n,
      },
    });

    const userFeed = await service.listUserPersonReviews('25', { limit: 1 });
    expect(userFeed.has_more).toBe(true);
    expect(userFeed.next_cursor).toEqual({
      after_created_at: '2026-12-17T00:00:00.000Z',
      after_id: '1',
    });
    expect(userFeed.items[0]?.author?.user_id).toBe('42');
    expect(userFeed.items[0]?.reviewed_user?.user_id).toBe('25');

    identityFacadeMock.getPublicUserSummaries.mockResolvedValueOnce(
      USER_SUMMARIES,
    );
    repositoryMock.findMyPersonReviewsKeyset.mockResolvedValueOnce({
      items: [personReviewRecord()],
      nextCursor: null,
    });
    const myFeed = await service.listMyPersonReviews(REVIEWER, {
      reviewed_user_id: '25',
      limit: 20,
    });
    expect(repositoryMock.findMyPersonReviewsKeyset).toHaveBeenCalledWith({
      authorUserId: 42n,
      reviewedUserId: 25n,
      limit: 20,
    });
    expect(myFeed.has_more).toBe(false);

    identityFacadeMock.getPublicUserSummaries.mockResolvedValueOnce(
      USER_SUMMARIES,
    );
    repositoryMock.findModerationPersonReviewsKeyset.mockResolvedValueOnce({
      items: [personReviewRecord()],
      nextCursor: null,
    });
    await service.listModerationPersonReviews(MODERATOR, {
      reviewed_user_id: '25',
      reviewer_user_id: '42',
      contract_id: '10',
      min_rating: 3,
      max_rating: 5,
      limit: 20,
    });
    expect(
      repositoryMock.findModerationPersonReviewsKeyset,
    ).toHaveBeenCalledWith({
      reviewedUserId: 25n,
      reviewerUserId: 42n,
      contractId: 10n,
      minRating: 3,
      maxRating: 5,
      limit: 20,
    });
  });

  it('gets review by ID, updates own review with recomputed rating, and handles author/moderator deletion', async () => {
    const { service, repositoryMock, identityFacadeMock, log } = createSut();

    repositoryMock.findPersonReviewById.mockResolvedValueOnce(null);
    await expect(service.getPersonReviewById('999')).rejects.toMatchObject({
      code: 'PERSON_REVIEW_NOT_FOUND',
      category: 'NOT_FOUND',
    });

    repositoryMock.findPersonReviewById.mockResolvedValueOnce(
      personReviewRecord(),
    );
    identityFacadeMock.getPublicUserSummaries.mockResolvedValueOnce(
      USER_SUMMARIES,
    );
    await expect(service.getPersonReviewById('1')).resolves.toMatchObject({
      review_id: '1',
      rating: 4.3,
    });

    repositoryMock.findPersonReviewById.mockResolvedValueOnce(
      personReviewRecord(),
    );
    await expect(
      service.updatePersonReview(OTHER_USER, '1', { respect_rating: 5 }),
    ).rejects.toMatchObject({
      code: 'REVIEW_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    repositoryMock.findPersonReviewById.mockResolvedValueOnce(
      personReviewRecord(),
    );
    repositoryMock.updatePersonReview.mockResolvedValueOnce(
      personReviewRecord({
        rating: new Prisma.Decimal('4.8'),
        respect_rating: 5,
        cleanliness_rating: 5,
        rules_adherence_rating: 4,
        comment: null,
      }),
    );
    identityFacadeMock.getPublicUserSummaries.mockResolvedValueOnce(
      USER_SUMMARIES,
    );
    const updated = await service.updatePersonReview(REVIEWER, '1', {
      respect_rating: 5,
      cleanliness_rating: 5,
      comment: null,
    });
    expect(repositoryMock.updatePersonReview).toHaveBeenCalledWith({
      reviewId: 1n,
      rating: 4.8,
      comment: null,
      respectRating: 5,
      cleanlinessRating: 5,
    });
    expect(updated.rating).toBe(4.8);
    expect(updated.comment).toBeNull();

    // Non-author standard user cannot delete
    repositoryMock.findPersonReviewById.mockResolvedValueOnce(
      personReviewRecord(),
    );
    await expect(
      service.deletePersonReview(OTHER_USER, '1'),
    ).rejects.toMatchObject({
      code: 'REVIEW_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    // Moderator can delete any review
    repositoryMock.findPersonReviewById.mockResolvedValueOnce(
      personReviewRecord(),
    );
    await service.deletePersonReview(MODERATOR, '1');
    expect(repositoryMock.deletePersonReview).toHaveBeenCalledWith(1n);
    expect(log).toHaveBeenCalledWith(
      { reviewId: '1', actorUserId: '7', isModeratorAction: true },
      'Person review deleted',
    );
  });

  it('computes public and facade user rating summaries including zero-review users', async () => {
    const { service, repositoryMock, identityFacadeMock } = createSut();

    identityFacadeMock.getPublicUserSummaries.mockResolvedValueOnce(new Map());
    await expect(service.getUserRatingSummary('999')).rejects.toMatchObject({
      code: 'USER_NOT_FOUND',
      category: 'NOT_FOUND',
    });

    identityFacadeMock.getPublicUserSummaries.mockResolvedValueOnce(
      new Map([['25', USER_SUMMARIES.get('25')!]]),
    );
    repositoryMock.getUserRatingSummary.mockResolvedValueOnce({
      user_id: 25n,
      average_rating: new Prisma.Decimal('4.35'),
      review_count: 2,
      communication: 4.5,
      respect: 4.3333,
      cleanliness: 4,
      rules_adherence: 4.5,
    });

    await expect(service.getUserRatingSummary('25')).resolves.toEqual({
      user_id: '25',
      average_rating: 4.35,
      review_count: 2,
      averages: {
        communication: 4.5,
        respect: 4.33,
        cleanliness: 4,
        rules_adherence: 4.5,
      },
    });

    repositoryMock.getUserRatingSummary.mockResolvedValueOnce({
      user_id: 25n,
      average_rating: null,
      review_count: 0,
      communication: null,
      respect: null,
      cleanliness: null,
      rules_adherence: null,
    });

    await expect(service.getUserRatingSummaryForFacade('25')).resolves.toEqual({
      userId: '25',
      averageRating: null,
      reviewCount: 0,
      averages: {
        communication: null,
        respect: null,
        cleanliness: null,
        rulesAdherence: null,
      },
    });
  });
});
