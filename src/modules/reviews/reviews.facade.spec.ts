import { describe, expect, it, vi } from 'vitest';
import { DomainError } from '../../shared/errors/index.js';
import type { PeopleReviewsService } from './internal/people-reviews/people-reviews.service.js';
import type { PropertyReviewsService } from './internal/property-reviews/property-reviews.service.js';
import type {
  PublicPropertyRatingSummary,
  PublicUserRatingSummary,
} from './public/reviews.types.js';
import { ReviewsFacade } from './reviews.facade.js';

describe('ReviewsFacade', () => {
  function createSut() {
    const propertyReviewsServiceMock = {
      getApartmentRatingSummaryForFacade: vi.fn(),
    };
    const peopleReviewsServiceMock = {
      getUserRatingSummaryForFacade: vi.fn(),
    };

    const facade = new ReviewsFacade(
      propertyReviewsServiceMock as unknown as PropertyReviewsService,
      peopleReviewsServiceMock as unknown as PeopleReviewsService,
    );

    return {
      facade,
      propertyReviewsServiceMock,
      peopleReviewsServiceMock,
    };
  }

  it('delegates getApartmentRatingSummary to PropertyReviewsService', async () => {
    const { facade, propertyReviewsServiceMock } = createSut();

    const summary: PublicPropertyRatingSummary = {
      apartmentId: '50',
      averageRating: 4.25,
      reviewCount: 4,
      averages: {
        condition: 4.5,
        accuracy: 4.25,
        cleanliness: 4.25,
        noise: 4.0,
      },
    };
    const emptySummary: PublicPropertyRatingSummary = {
      apartmentId: '99',
      averageRating: null,
      reviewCount: 0,
      averages: {
        condition: null,
        accuracy: null,
        cleanliness: null,
        noise: null,
      },
    };

    propertyReviewsServiceMock.getApartmentRatingSummaryForFacade
      .mockResolvedValueOnce(summary)
      .mockResolvedValueOnce(emptySummary);

    await expect(facade.getApartmentRatingSummary('50')).resolves.toEqual(
      summary,
    );
    expect(
      propertyReviewsServiceMock.getApartmentRatingSummaryForFacade,
    ).toHaveBeenCalledWith('50');

    await expect(facade.getApartmentRatingSummary('99')).resolves.toEqual(
      emptySummary,
    );
    expect(
      propertyReviewsServiceMock.getApartmentRatingSummaryForFacade,
    ).toHaveBeenCalledWith('99');
  });

  it('delegates getUserRatingSummary to PeopleReviewsService', async () => {
    const { facade, peopleReviewsServiceMock } = createSut();

    const summary: PublicUserRatingSummary = {
      userId: '14',
      averageRating: 4.6,
      reviewCount: 3,
      averages: {
        communication: 4.67,
        respect: 5.0,
        cleanliness: 4.33,
        rulesAdherence: 4.33,
      },
    };
    const emptySummary: PublicUserRatingSummary = {
      userId: '77',
      averageRating: null,
      reviewCount: 0,
      averages: {
        communication: null,
        respect: null,
        cleanliness: null,
        rulesAdherence: null,
      },
    };

    peopleReviewsServiceMock.getUserRatingSummaryForFacade
      .mockResolvedValueOnce(summary)
      .mockResolvedValueOnce(emptySummary);

    await expect(facade.getUserRatingSummary('14')).resolves.toEqual(summary);
    expect(
      peopleReviewsServiceMock.getUserRatingSummaryForFacade,
    ).toHaveBeenCalledWith('14');

    await expect(facade.getUserRatingSummary('77')).resolves.toEqual(
      emptySummary,
    );
    expect(
      peopleReviewsServiceMock.getUserRatingSummaryForFacade,
    ).toHaveBeenCalledWith('77');
  });

  it('propagates DomainError validation failures from underlying services', async () => {
    const { facade, propertyReviewsServiceMock, peopleReviewsServiceMock } =
      createSut();

    propertyReviewsServiceMock.getApartmentRatingSummaryForFacade.mockRejectedValueOnce(
      DomainError.validation('INVALID_ID', 'apartmentId must be positive.'),
    );
    peopleReviewsServiceMock.getUserRatingSummaryForFacade.mockRejectedValueOnce(
      DomainError.validation('INVALID_ID', 'userId must be positive.'),
    );

    await expect(facade.getApartmentRatingSummary('abc')).rejects.toMatchObject(
      {
        code: 'INVALID_ID',
        category: 'VALIDATION',
      },
    );
    await expect(facade.getUserRatingSummary('0')).rejects.toMatchObject({
      code: 'INVALID_ID',
      category: 'VALIDATION',
    });
  });
});
