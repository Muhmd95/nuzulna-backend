import type { Prisma } from '../../../../generated/prisma/client.js';

// =========================================================
// Shared Pagination & Access Types
// =========================================================

export interface KeysetCursorInput {
  readonly afterCreatedAt: Date;
  readonly afterId: bigint;
}

export interface KeysetPageResult<TRecord> {
  readonly items: readonly TRecord[];
  readonly nextCursor: KeysetCursorInput | null;
}

export type ApartmentAccessMode = 'read' | 'write';

// =========================================================
// Amenities Catalog Inputs & Records
// =========================================================

export interface ListAmenitiesInput {
  readonly name?: string | undefined;
  readonly category?: string | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface CreateAmenityInput {
  readonly name: string;
  readonly category?: string | undefined;
}

export interface UpdateAmenityInput {
  readonly amenityId: bigint;
  readonly name?: string | undefined;
  readonly category?: string | null | undefined;
}

export interface AmenityRecord {
  readonly id: bigint;
  readonly name: string;
  readonly category: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

// =========================================================
// Apartments Inputs & Records
// =========================================================

export interface CreateApartmentInput {
  readonly landlordId: bigint;
  readonly neighborhood: string;
  readonly city: string;
  readonly streetAddress: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly floorNumber: number;
  readonly totalAreaM2: number;
  readonly bedroomCount: number;
  readonly bathroomCount: number;
  readonly furnished: boolean;
}

export interface ListMyApartmentsInput {
  readonly landlordId: bigint;
  readonly city?: string | undefined;
  readonly neighborhood?: string | undefined;
  readonly furnished?: boolean | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListApartmentsInput {
  readonly landlordId?: bigint | undefined;
  readonly city?: string | undefined;
  readonly neighborhood?: string | undefined;
  readonly furnished?: boolean | undefined;
  readonly createdFrom?: Date | undefined;
  readonly createdTo?: Date | undefined;
  readonly cursor?: KeysetCursorInput | undefined;
  readonly limit: number;
}

export interface UpdateApartmentInput {
  readonly apartmentId: bigint;
  readonly neighborhood?: string | undefined;
  readonly city?: string | undefined;
  readonly streetAddress?: string | undefined;
  readonly latitude?: number | undefined;
  readonly longitude?: number | undefined;
  readonly floorNumber?: number | undefined;
  readonly totalAreaM2?: number | undefined;
  readonly bedroomCount?: number | undefined;
  readonly bathroomCount?: number | undefined;
  readonly furnished?: boolean | undefined;
}

export interface ApartmentRecord {
  readonly id: bigint;
  readonly landlord_id: bigint;
  readonly neighborhood: string;
  readonly city: string;
  readonly street_address: string;
  readonly latitude: Prisma.Decimal;
  readonly longitude: Prisma.Decimal;
  readonly floor_number: number;
  readonly total_area_m2: Prisma.Decimal;
  readonly bedroom_count: number;
  readonly bathroom_count: number;
  readonly furnished: boolean;
  readonly rating: Prisma.Decimal | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface ApartmentAccessRecord {
  readonly id: bigint;
  readonly landlord_id: bigint;
}

export interface DeletedApartmentRecord {
  readonly public_ids: readonly string[];
}

// =========================================================
// Apartment Photos Inputs & Records
// =========================================================

export interface CreateApartmentPhotoItemInput {
  readonly photoUrl: string;
  readonly publicId: string;
  readonly caption?: string | undefined;
  readonly displayOrder: number;
}

export interface CreateApartmentPhotosInput {
  readonly apartmentId: bigint;
  readonly items: readonly CreateApartmentPhotoItemInput[];
}

export interface UpdateApartmentPhotoInput {
  readonly apartmentId: bigint;
  readonly photoId: bigint;
  readonly caption?: string | null | undefined;
  readonly displayOrder?: number | undefined;
}

export interface ReorderApartmentPhotoItemInput {
  readonly photoId: bigint;
  readonly displayOrder: number;
}

export interface ReorderApartmentPhotosInput {
  readonly apartmentId: bigint;
  readonly items: readonly ReorderApartmentPhotoItemInput[];
}

export interface DeleteApartmentPhotoInput {
  readonly apartmentId: bigint;
  readonly photoId: bigint;
}

export interface ApartmentPhotoRecord {
  readonly id: bigint;
  readonly apartment_id: bigint;
  readonly photo_url: string;
  readonly public_id: string | null;
  readonly caption: string | null;
  readonly display_order: number;
  readonly created_at: Date;
  readonly updated_at: Date;
}

// =========================================================
// Private Rooms Inputs & Records
// =========================================================

export interface RoomCompositeKeyInput {
  readonly apartmentId: bigint;
  readonly roomNumber: number;
}

export interface CreateRoomInput {
  readonly apartmentId: bigint;
  readonly roomNumber: number;
  readonly areaM2?: number | undefined;
  readonly hasPrivateBathroom: boolean;
  readonly furnished: boolean;
  readonly description?: string | undefined;
}

export interface UpdateRoomInput {
  readonly apartmentId: bigint;
  readonly roomNumber: number;
  readonly areaM2?: number | null | undefined;
  readonly hasPrivateBathroom?: boolean | undefined;
  readonly furnished?: boolean | undefined;
  readonly description?: string | null | undefined;
}

export interface RoomRecord {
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

// =========================================================
// Apartment Amenities Inputs & Records
// =========================================================

export interface ApartmentAmenityItemInput {
  readonly amenityId: bigint;
  readonly quantity: number;
}

export interface ReplaceApartmentAmenitiesInput {
  readonly apartmentId: bigint;
  readonly items: readonly ApartmentAmenityItemInput[];
}

export interface UpsertApartmentAmenityInput {
  readonly apartmentId: bigint;
  readonly amenityId: bigint;
  readonly quantity: number;
}

export type UpdateApartmentAmenityInput = UpsertApartmentAmenityInput;

export interface DeleteApartmentAmenityInput {
  readonly apartmentId: bigint;
  readonly amenityId: bigint;
}

export interface ApartmentAmenityRecord {
  readonly apartment_id: bigint;
  readonly amenity_id: bigint;
  readonly quantity: number;
}

export interface ApartmentAmenityWithCatalogRecord extends ApartmentAmenityRecord {
  readonly amenities: {
    readonly id: bigint;
    readonly name: string;
    readonly category: string | null;
  };
}

// =========================================================
// Composite Apartment Detail Record
// =========================================================

export interface ApartmentDetailRecord extends ApartmentRecord {
  readonly apartment_photos: readonly ApartmentPhotoRecord[];
  readonly rooms: readonly RoomRecord[];
  readonly apartment_amenities: readonly ApartmentAmenityWithCatalogRecord[];
}
