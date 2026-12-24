import { Inject, Injectable } from '@nestjs/common';
import { PropertiesFacade } from '../../../properties/properties.facade.js';
import type { PublicListingCatalogPage } from '../../../properties/public/properties.types.js';
import type { SearchListingsInput } from './search.types.js';

/** Read gateway for search; delegates listing catalog queries to `PropertiesFacade` to respect module boundaries. */
@Injectable()
export class SearchRepository {
  constructor(
    @Inject(PropertiesFacade)
    private readonly propertiesFacade: PropertiesFacade,
  ) {}

  async searchPublicListingsKeyset(
    input: SearchListingsInput,
  ): Promise<PublicListingCatalogPage> {
    return this.propertiesFacade.searchPublicListingsKeyset({
      limit: input.limit,
      ...(input.city !== undefined ? { city: input.city } : {}),
      ...(input.neighborhood !== undefined
        ? { neighborhood: input.neighborhood }
        : {}),
      ...(input.rentalMode !== undefined
        ? { rentalMode: input.rentalMode }
        : {}),
      ...(input.paymentFrequency !== undefined
        ? { paymentFrequency: input.paymentFrequency }
        : {}),
      ...(input.minRent !== undefined ? { minRent: input.minRent } : {}),
      ...(input.maxRent !== undefined ? { maxRent: input.maxRent } : {}),
      ...(input.furnished !== undefined ? { furnished: input.furnished } : {}),
      ...(input.amenityIds !== undefined
        ? { amenityIds: input.amenityIds }
        : {}),
      ...(input.hasPrivateBathroom !== undefined
        ? { hasPrivateBathroom: input.hasPrivateBathroom }
        : {}),
      ...(input.minBedrooms !== undefined
        ? { minBedrooms: input.minBedrooms }
        : {}),
      ...(input.minBathrooms !== undefined
        ? { minBathrooms: input.minBathrooms }
        : {}),
      ...(input.minRating !== undefined ? { minRating: input.minRating } : {}),
      ...(input.maxRating !== undefined ? { maxRating: input.maxRating } : {}),
      ...(input.sortBy !== undefined ? { sortBy: input.sortBy } : {}),
      ...(input.sortDir !== undefined ? { sortDir: input.sortDir } : {}),
      ...(input.query !== undefined ? { query: input.query } : {}),
      ...(input.afterPublishedAt !== undefined
        ? { afterPublishedAt: input.afterPublishedAt }
        : {}),
      ...(input.afterId !== undefined ? { afterId: input.afterId } : {}),
      ...(input.afterRating !== undefined
        ? { afterRating: input.afterRating }
        : {}),
    });
  }
}
