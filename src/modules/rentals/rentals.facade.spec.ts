import { describe, expect, it, vi } from 'vitest';
import type { ContractsService } from './internal/contracts/contracts.service.js';
import type { PublicContractReviewContext } from './public/rentals.types.js';
import { RentalsFacade } from './rentals.facade.js';

describe('RentalsFacade', () => {
  function createSut() {
    const contractsServiceMock = {
      isListingAvailableForFacade: vi.fn(),
      findUnavailableListingIdsForFacade: vi.fn(),
      getContractForReviewForFacade: vi.fn(),
      hasOverlappingCompletedContractForFacade: vi.fn(),
    };

    const facade = new RentalsFacade(
      contractsServiceMock as unknown as ContractsService,
    );

    return { facade, contractsServiceMock };
  }

  it('delegates availability and contract review operations to ContractsService', async () => {
    const { facade, contractsServiceMock } = createSut();

    const start = new Date('2026-12-01T00:00:00.000Z');
    const end = new Date('2027-01-01T00:00:00.000Z');
    const unavailableIds = new Set(['77', '88']);
    const reviewContext: PublicContractReviewContext = {
      contractId: '500',
      status: 'completed',
      tenantUserId: '12',
      landlordId: '10',
      listingId: '77',
      apartmentId: '50',
      plannedStart: '2026-11-01T00:00:00.000Z',
      plannedEnd: '2026-12-01T00:00:00.000Z',
    };

    contractsServiceMock.isListingAvailableForFacade.mockResolvedValue(true);
    contractsServiceMock.findUnavailableListingIdsForFacade.mockResolvedValue(
      unavailableIds,
    );
    contractsServiceMock.getContractForReviewForFacade.mockResolvedValue(
      reviewContext,
    );

    await expect(facade.isListingAvailable('77', start, end)).resolves.toBe(
      true,
    );
    expect(
      contractsServiceMock.isListingAvailableForFacade,
    ).toHaveBeenCalledWith('77', start, end);

    await expect(
      facade.findUnavailableListingIdsInWindow(['77', '88', '99'], start, end),
    ).resolves.toEqual(unavailableIds);
    expect(
      contractsServiceMock.findUnavailableListingIdsForFacade,
    ).toHaveBeenCalledWith(['77', '88', '99'], start, end);

    await expect(facade.getContractForReview('500')).resolves.toEqual(
      reviewContext,
    );
    expect(
      contractsServiceMock.getContractForReviewForFacade,
    ).toHaveBeenCalledWith('500');
  });

  it('returns null when ContractsService returns null for contract review context', async () => {
    const { facade, contractsServiceMock } = createSut();

    contractsServiceMock.getContractForReviewForFacade.mockResolvedValue(null);

    await expect(facade.getContractForReview('999')).resolves.toBeNull();
    expect(
      contractsServiceMock.getContractForReviewForFacade,
    ).toHaveBeenCalledWith('999');
  });

  it('delegates overlapping completed contract checks to ContractsService', async () => {
    const { facade, contractsServiceMock } = createSut();

    contractsServiceMock.hasOverlappingCompletedContractForFacade
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);

    await expect(
      facade.hasOverlappingCompletedContract('500', '14'),
    ).resolves.toBe(true);
    expect(
      contractsServiceMock.hasOverlappingCompletedContractForFacade,
    ).toHaveBeenCalledWith('500', '14');

    await expect(
      facade.hasOverlappingCompletedContract('500', '99'),
    ).resolves.toBe(false);
    expect(
      contractsServiceMock.hasOverlappingCompletedContractForFacade,
    ).toHaveBeenCalledWith('500', '99');
  });
});
