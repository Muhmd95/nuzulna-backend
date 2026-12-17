import { Inject, Injectable } from '@nestjs/common';
import { ContractsService } from './internal/contracts/contracts.service.js';
import type { PublicContractReviewContext } from './public/rentals.types.js';

/** Public module entry point for cross-module rental and contract queries. */
@Injectable()
export class RentalsFacade {
  constructor(
    @Inject(ContractsService)
    private readonly contractsService: ContractsService,
  ) {}

  async isListingAvailable(
    listingId: string,
    start: Date,
    end: Date,
  ): Promise<boolean> {
    return this.contractsService.isListingAvailableForFacade(
      listingId,
      start,
      end,
    );
  }

  async findUnavailableListingIdsInWindow(
    listingIds: readonly string[],
    start: Date,
    end: Date,
  ): Promise<ReadonlySet<string>> {
    return this.contractsService.findUnavailableListingIdsForFacade(
      listingIds,
      start,
      end,
    );
  }

  async getContractForReview(
    contractId: string,
  ): Promise<PublicContractReviewContext | null> {
    return this.contractsService.getContractForReviewForFacade(contractId);
  }

  async hasOverlappingCompletedContract(
    reviewerContractId: string,
    reviewedUserId: string,
  ): Promise<boolean> {
    return this.contractsService.hasOverlappingCompletedContractForFacade(
      reviewerContractId,
      reviewedUserId,
    );
  }
}
