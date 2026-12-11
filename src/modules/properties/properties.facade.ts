import { Inject, Injectable } from '@nestjs/common';
import { ListingsService } from './internal/listings/listings.service.js';
import type {
  PublicListingSummary,
  PublicListingViewingDetails,
} from './public/properties.types.js';

/** Public module entry point for cross-module property and listing queries. */
@Injectable()
export class PropertiesFacade {
  constructor(
    @Inject(ListingsService)
    private readonly listingsService: ListingsService,
  ) {}

  async getListing(listingId: string): Promise<PublicListingSummary | null> {
    return this.listingsService.getPublicListingSummaryForFacade(listingId);
  }

  async getListingViewingDetails(
    listingId: string,
  ): Promise<PublicListingViewingDetails | null> {
    return this.listingsService.getListingViewingDetailsForFacade(listingId);
  }
}
