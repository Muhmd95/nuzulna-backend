import type {
  listing_status,
  payment_frequency,
  Prisma,
  rental_mode,
} from '../../../../generated/prisma/client.js';
import type {
  PublicListingSortBy,
  PublicSortDirection,
} from '../../public/properties.types.js';

// =========================================================
// Shared Pagination & Access Types
// =========================================================

export interface KeysetCursorInput {
  readonly afterCreatedAt: Date;
  readonly afterId: bigint;
}

export interface PublishedKeysetCursorInput {
  readonly afterPublishedAt: Date;
  readonly afterId: bigint;
  readonly afterRating?: number | null | undefined;
}

export interface KeysetPageResult<TRecord, TCursor = KeysetCursorInput> {
  readonly items: readonly TRecord[];
  readonly nextCursor: TCursor | null;
}

export type ListingWriteRole = 'owner_only' | 'owner_or_admin' | 'moderation';

// =========================================================
// Repository Inputs
// =========================================================

export interface CreateListingInput {
  readonly apartmentId: bigint;
  readonly roomNumber?: number | undefined;
  readonly title: string;
  readonly rentalMode: rental_mode;
  readonly description: string;
  readonly rent: number;
  readonly deposit: number;
  readonly paymentFrequency: payment_frequency;
  readonly rules?: string | undefined;
  readonly publishedAt: Date;
}

export interface ListMyListingsInput {
  readonly landlordId: bigint;
  readonly listingStatus?: listing_status | undefined;
  readonly rentalMode?: rental_mode | undefined;
  readonly apartmentId?: bigint | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListApartmentListingsInput {
  readonly apartmentId: bigint;
  readonly rentalMode?: rental_mode | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListModerationListingsInput {
  readonly listingStatus?: listing_status | undefined;
  readonly rentalMode?: rental_mode | undefined;
  readonly apartmentId?: bigint | undefined;
  readonly landlordId?: bigint | undefined;
  readonly createdFrom?: Date | undefined;
  readonly createdTo?: Date | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListPublicListingsInput {
  readonly city?: string | undefined;
  readonly neighborhood?: string | undefined;
  readonly rentalMode?: rental_mode | undefined;
  readonly paymentFrequency?: payment_frequency | undefined;
  readonly minRent?: number | undefined;
  readonly maxRent?: number | undefined;
  readonly furnished?: boolean | undefined;
  readonly amenityIds?: readonly bigint[] | undefined;
  readonly hasPrivateBathroom?: boolean | undefined;
  readonly minBedrooms?: number | undefined;
  readonly minBathrooms?: number | undefined;
  readonly minRating?: number | undefined;
  readonly maxRating?: number | undefined;
  readonly sortBy?: PublicListingSortBy | undefined;
  readonly sortDir?: PublicSortDirection | undefined;
  readonly query?: string | undefined;
  readonly cursor?: PublishedKeysetCursorInput | undefined;
  readonly limit: number;
}

export interface UpdateListingInput {
  readonly listingId: bigint;
  readonly title?: string | undefined;
  readonly description?: string | undefined;
  readonly rent?: number | undefined;
  readonly deposit?: number | undefined;
  readonly paymentFrequency?: payment_frequency | undefined;
  readonly rules?: string | null | undefined;
}

export interface UpdateListingStatusInput {
  readonly listingId: bigint;
  readonly listingStatus: listing_status;
  readonly pausedAt?: Date | null | undefined;
}

// =========================================================
// Repository Projected Records (snake_case)
// =========================================================

export interface ApartmentAccessRecord {
  readonly id: bigint;
  readonly landlord_id: bigint;
}

export interface CreateListingPrecheckRecord {
  readonly id: bigint;
  readonly landlord_id: bigint;
  readonly has_passed_verification: boolean;
  readonly room_exists: boolean;
}

export interface ListingRecord {
  readonly id: bigint;
  readonly apartment_id: bigint;
  readonly room_number: number | null;
  readonly title: string;
  readonly rental_mode: rental_mode;
  readonly description: string;
  readonly rent: Prisma.Decimal;
  readonly deposit: Prisma.Decimal;
  readonly payment_frequency: payment_frequency;
  readonly rules: string | null;
  readonly listing_status: listing_status;
  readonly published_at: Date | null;
  readonly paused_at: Date | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface ListingAccessRecord {
  readonly id: bigint;
  readonly apartment_id: bigint;
  readonly room_number: number | null;
  readonly rental_mode: rental_mode;
  readonly listing_status: listing_status;
  readonly published_at: Date | null;
  readonly apartments: ApartmentAccessRecord;
}

export interface ListingPhotoRecord {
  readonly id: bigint;
  readonly apartment_id: bigint;
  readonly photo_url: string;
  readonly caption: string | null;
  readonly display_order: number;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface ListingRoomRecord {
  readonly apartment_id: bigint;
  readonly room_number: number;
  readonly capacity: number;
  readonly area_m2: Prisma.Decimal | null;
  readonly has_private_bathroom: boolean;
  readonly furnished: boolean;
  readonly description: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface ListingAmenityRecord {
  readonly amenity_id: bigint;
  readonly quantity: number;
  readonly amenities: {
    readonly id: bigint;
    readonly name: string;
    readonly category: string | null;
  };
}

export interface ListingPublicApartmentRecord {
  readonly id: bigint;
  readonly neighborhood: string;
  readonly city: string;
  readonly floor_number: number;
  readonly total_area_m2: Prisma.Decimal;
  readonly bedroom_count: number;
  readonly bathroom_count: number;
  readonly furnished: boolean;
  readonly rating: Prisma.Decimal | null;
  readonly apartment_photos: readonly ListingPhotoRecord[];
}

export interface ListingPublicCatalogRecord extends ListingRecord {
  readonly apartments: ListingPublicApartmentRecord;
  readonly rooms: ListingRoomRecord | null;
}

export interface ListingDetailApartmentRecord extends ListingPublicApartmentRecord {
  readonly street_address: string;
  readonly latitude: Prisma.Decimal;
  readonly longitude: Prisma.Decimal;
  readonly apartment_amenities: readonly ListingAmenityRecord[];
}

export interface ListingDetailRecord extends ListingRecord {
  readonly apartments: ListingDetailApartmentRecord;
  readonly rooms: ListingRoomRecord | null;
}

export interface FacadeListingSummaryRecord {
  readonly id: bigint;
  readonly apartment_id: bigint;
  readonly room_number: number | null;
  readonly rental_mode: rental_mode;
  readonly rent: Prisma.Decimal;
  readonly deposit: Prisma.Decimal;
  readonly payment_frequency: payment_frequency;
  readonly listing_status: listing_status;
}

export interface FacadeListingViewingDetailsRecord {
  readonly id: bigint;
  readonly apartment_id: bigint;
  readonly room_number: number | null;
  readonly rental_mode: rental_mode;
  readonly listing_status: listing_status;
  readonly apartments: {
    readonly landlord_id: bigint;
    readonly city: string;
    readonly neighborhood: string;
    readonly street_address: string;
    readonly floor_number: number;
  };
}

export interface FacadeProposalListingRecord {
  readonly id: bigint;
  readonly apartment_id: bigint;
  readonly room_number: number | null;
  readonly title: string;
  readonly rental_mode: rental_mode;
  readonly rent: Prisma.Decimal;
  readonly deposit: Prisma.Decimal;
  readonly payment_frequency: payment_frequency;
  readonly listing_status: listing_status;
  readonly apartments: {
    readonly landlord_id: bigint;
    readonly city: string;
    readonly neighborhood: string;
  };
}

export interface FacadeRentalListingRecord {
  readonly id: bigint;
  readonly apartment_id: bigint;
  readonly room_number: number | null;
  readonly title: string;
  readonly rental_mode: rental_mode;
  readonly rent: Prisma.Decimal;
  readonly deposit: Prisma.Decimal;
  readonly payment_frequency: payment_frequency;
  readonly rules: string | null;
  readonly listing_status: listing_status;
  readonly apartments: {
    readonly landlord_id: bigint;
    readonly city: string;
    readonly neighborhood: string;
  };
}
