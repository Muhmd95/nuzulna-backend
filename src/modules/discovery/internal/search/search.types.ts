import type {
  PublicListingCatalogCursor,
  PublicListingCatalogItem,
  PublicListingSortBy,
  PublicPaymentFrequency,
  PublicRentalMode,
  PublicSortDirection,
} from '../../../properties/public/properties.types.js';

export interface SearchListingsInput {
  readonly city?: string | undefined;
  readonly neighborhood?: string | undefined;
  readonly rentalMode?: PublicRentalMode | undefined;
  readonly paymentFrequency?: PublicPaymentFrequency | undefined;
  readonly minRent?: number | undefined;
  readonly maxRent?: number | undefined;
  readonly furnished?: boolean | undefined;
  readonly amenityIds?: readonly string[] | undefined;
  readonly hasPrivateBathroom?: boolean | undefined;
  readonly minBedrooms?: number | undefined;
  readonly minBathrooms?: number | undefined;
  readonly minRating?: number | undefined;
  readonly maxRating?: number | undefined;
  readonly sortBy?: PublicListingSortBy | undefined;
  readonly sortDir?: PublicSortDirection | undefined;
  readonly query?: string | undefined;
  readonly afterPublishedAt?: string | undefined;
  readonly afterId?: string | undefined;
  readonly afterRating?: number | null | undefined;
  readonly limit: number;
}

export interface SearchListingsResult {
  readonly items: readonly PublicListingCatalogItem[];
  readonly nextCursor: PublicListingCatalogCursor | null;
}
