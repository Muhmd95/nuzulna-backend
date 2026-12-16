export type PublicRentalMode = 'whole' | 'rooms';
export type PublicPaymentFrequency = 'monthly' | 'quarterly' | 'annually';
export type PublicListingStatus = 'published' | 'paused' | 'archived';

export interface PublicListingSummary {
  readonly listingId: string;
  readonly apartmentId: string;
  readonly roomNumber: number | null;
  readonly rentalMode: PublicRentalMode;
  readonly rent: number;
  readonly deposit: number;
  readonly paymentFrequency: PublicPaymentFrequency;
  readonly listingStatus: PublicListingStatus;
}

export interface PublicListingViewingDetails {
  readonly listingId: string;
  readonly apartmentId: string;
  readonly landlordId: string;
  readonly roomNumber: number | null;
  readonly rentalMode: PublicRentalMode;
  readonly listingStatus: PublicListingStatus;
  readonly city: string;
  readonly neighborhood: string;
  readonly streetAddress: string;
  readonly floorNumber: number;
}

export interface PublicListingPhotoSummary {
  readonly photoId: string;
  readonly apartmentId: string;
  readonly photoUrl: string;
  readonly caption: string | null;
  readonly displayOrder: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface PublicListingRoomSummary {
  readonly apartmentId: string;
  readonly roomNumber: number;
  readonly capacity: number;
  readonly areaM2: number | null;
  readonly hasPrivateBathroom: boolean;
  readonly furnished: boolean;
  readonly description: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface PublicListingApartmentSummary {
  readonly apartmentId: string;
  readonly neighborhood: string;
  readonly city: string;
  readonly floorNumber: number;
  readonly totalAreaM2: number;
  readonly bedroomCount: number;
  readonly bathroomCount: number;
  readonly furnished: boolean;
  readonly rating: number | null;
  readonly photos: readonly PublicListingPhotoSummary[];
}

export interface PublicListingCatalogItem {
  readonly listingId: string;
  readonly apartmentId: string;
  readonly roomNumber: number | null;
  readonly title: string;
  readonly rentalMode: PublicRentalMode;
  readonly description: string;
  readonly rent: number;
  readonly deposit: number;
  readonly paymentFrequency: PublicPaymentFrequency;
  readonly rules: string | null;
  readonly listingStatus: PublicListingStatus;
  readonly publishedAt: string | null;
  readonly pausedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly apartment: PublicListingApartmentSummary;
  readonly room: PublicListingRoomSummary | null;
}

export interface SearchPublicListingsInput {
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
  readonly query?: string | undefined;
  readonly afterPublishedAt?: string | undefined;
  readonly afterId?: string | undefined;
  readonly limit: number;
}

export interface PublicListingCatalogCursor {
  readonly afterPublishedAt: string;
  readonly afterId: string;
}

export interface PublicListingCatalogPage {
  readonly items: readonly PublicListingCatalogItem[];
  readonly nextCursor: PublicListingCatalogCursor | null;
}

export interface PublicProposalListingSummary {
  readonly listingId: string;
  readonly apartmentId: string;
  readonly landlordId: string;
  readonly roomNumber: number | null;
  readonly title: string;
  readonly rentalMode: PublicRentalMode;
  readonly rent: number;
  readonly deposit: number;
  readonly paymentFrequency: PublicPaymentFrequency;
  readonly listingStatus: PublicListingStatus;
  readonly city: string;
  readonly neighborhood: string;
}

export interface PublicRentalListingSummary {
  readonly listingId: string;
  readonly apartmentId: string;
  readonly landlordId: string;
  readonly roomNumber: number | null;
  readonly rentalMode: PublicRentalMode;
  readonly title: string;
  readonly rent: number;
  readonly deposit: number;
  readonly paymentFrequency: PublicPaymentFrequency;
  readonly rules: string | null;
  readonly listingStatus: PublicListingStatus;
  readonly city: string;
  readonly neighborhood: string;
}
