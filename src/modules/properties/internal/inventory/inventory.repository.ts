import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { parsePrismaError } from '../../../../platform/database/prisma-error.mapper.js';
import { DomainError } from '../../../../shared/errors/index.js';
import { toKeysetPage } from '../../../../shared/schemas/common.schemas.js';
import type { Prisma } from '../../../../generated/prisma/client.js';
import type {
  AmenityRecord,
  ApartmentAccessRecord,
  ApartmentAmenityWithCatalogRecord,
  ApartmentDetailRecord,
  ApartmentPhotoRecord,
  ApartmentRecord,
  CreateAmenityInput,
  CreateApartmentInput,
  CreateApartmentPhotosInput,
  CreateRoomInput,
  DeleteApartmentAmenityInput,
  DeleteApartmentPhotoInput,
  DeletedApartmentRecord,
  KeysetCursorInput,
  KeysetPageResult,
  ListAmenitiesInput,
  ListApartmentsInput,
  ListMyApartmentsInput,
  ReorderApartmentPhotosInput,
  ReplaceApartmentAmenitiesInput,
  RoomCompositeKeyInput,
  RoomRecord,
  UpdateAmenityInput,
  UpdateApartmentAmenityInput,
  UpdateApartmentInput,
  UpdateApartmentPhotoInput,
  UpdateRoomInput,
  UpsertApartmentAmenityInput,
} from './inventory.types.js';

const AMENITY_SELECT = {
  id: true,
  name: true,
  category: true,
  created_at: true,
  updated_at: true,
} as const;

const APARTMENT_SELECT = {
  id: true,
  landlord_id: true,
  neighborhood: true,
  city: true,
  street_address: true,
  latitude: true,
  longitude: true,
  floor_number: true,
  total_area_m2: true,
  bedroom_count: true,
  bathroom_count: true,
  furnished: true,
  rating: true,
  created_at: true,
  updated_at: true,
} as const;

const APARTMENT_PHOTO_SELECT = {
  id: true,
  apartment_id: true,
  photo_url: true,
  public_id: true,
  caption: true,
  display_order: true,
  created_at: true,
  updated_at: true,
} as const;

const ROOM_SELECT = {
  apartment_id: true,
  room_number: true,
  capacity: true,
  area_m2: true,
  has_private_bathroom: true,
  furnished: true,
  description: true,
  created_at: true,
  updated_at: true,
} as const;

const APARTMENT_AMENITY_SELECT = {
  apartment_id: true,
  amenity_id: true,
  quantity: true,
  amenities: {
    select: {
      id: true,
      name: true,
      category: true,
    },
  },
} as const;

@Injectable()
export class InventoryRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  async findAmenities(
    input: ListAmenitiesInput,
  ): Promise<KeysetPageResult<AmenityRecord>> {
    const where: Prisma.amenitiesWhereInput = {
      ...(input.name !== undefined
        ? { name: { contains: input.name, mode: 'insensitive' } }
        : {}),
      ...(input.category !== undefined
        ? { category: { equals: input.category, mode: 'insensitive' } }
        : {}),
      ...(input.cursor ? buildKeysetCursorWhere(input.cursor) : {}),
    };

    const rows = await this.prisma.amenities.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: AMENITY_SELECT,
    });

    return toKeysetPageResult(rows, input.limit);
  }

  async findAmenityById(amenityId: bigint): Promise<AmenityRecord | null> {
    return this.prisma.amenities.findUnique({
      where: { id: amenityId },
      select: AMENITY_SELECT,
    });
  }

  async createAmenity(input: CreateAmenityInput): Promise<AmenityRecord> {
    try {
      return await this.prisma.amenities.create({
        data: {
          name: input.name,
          category: input.category ?? null,
        },
        select: AMENITY_SELECT,
      });
    } catch (error: unknown) {
      mapInventoryPersistenceError(error);
    }
  }
  async updateAmenity(input: UpdateAmenityInput): Promise<AmenityRecord> {
    try {
      return await this.prisma.amenities.update({
        where: { id: input.amenityId },
        data: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.category !== undefined ? { category: input.category } : {}),
        },
        select: AMENITY_SELECT,
      });
    } catch (error: unknown) {
      mapInventoryPersistenceError(error);
    }
  }

  async deleteAmenity(amenityId: bigint): Promise<void> {
    try {
      await this.prisma.amenities.delete({
        where: { id: amenityId },
      });
    } catch (error: unknown) {
      const dbError = parsePrismaError(error);
      if (
        dbError?.kind === 'FOREIGN_KEY' &&
        dbError.target.includes('fk_apartment_amenities_amenity')
      ) {
        throw DomainError.conflict(
          'AMENITY_IN_USE',
          'Cannot delete amenity while apartments still reference it.',
        );
      }
      mapInventoryPersistenceError(error);
    }
  }

  async createApartment(input: CreateApartmentInput): Promise<ApartmentRecord> {
    try {
      return await this.prisma.apartments.create({
        data: {
          landlord_id: input.landlordId,
          neighborhood: input.neighborhood,
          city: input.city,
          street_address: input.streetAddress,
          latitude: input.latitude,
          longitude: input.longitude,
          floor_number: input.floorNumber,
          total_area_m2: input.totalAreaM2,
          bedroom_count: input.bedroomCount,
          bathroom_count: input.bathroomCount,
          furnished: input.furnished,
        },
        select: APARTMENT_SELECT,
      });
    } catch (error: unknown) {
      mapInventoryPersistenceError(error);
    }
  }

  async findLandlordApartmentsKeyset(
    input: ListMyApartmentsInput,
  ): Promise<KeysetPageResult<ApartmentRecord>> {
    return this.findApartmentsPage({
      landlordId: input.landlordId,
      city: input.city,
      neighborhood: input.neighborhood,
      furnished: input.furnished,
      cursor: input.cursor,
      limit: input.limit,
    });
  }

  async findAllApartmentsKeyset(
    input: ListApartmentsInput,
  ): Promise<KeysetPageResult<ApartmentRecord>> {
    return this.findApartmentsPage(input);
  }

  private async findApartmentsPage(
    input: ListApartmentsInput,
  ): Promise<KeysetPageResult<ApartmentRecord>> {
    const createdAtFilter: Prisma.DateTimeFilter<'apartments'> = {
      ...(input.createdFrom !== undefined ? { gte: input.createdFrom } : {}),
      ...(input.createdTo !== undefined ? { lte: input.createdTo } : {}),
    };

    const where: Prisma.apartmentsWhereInput = {
      ...(input.landlordId !== undefined
        ? { landlord_id: input.landlordId }
        : {}),
      ...(input.city !== undefined
        ? { city: { contains: input.city, mode: 'insensitive' } }
        : {}),
      ...(input.neighborhood !== undefined
        ? {
            neighborhood: {
              contains: input.neighborhood,
              mode: 'insensitive',
            },
          }
        : {}),
      ...(input.furnished !== undefined ? { furnished: input.furnished } : {}),
      ...(input.createdFrom !== undefined || input.createdTo !== undefined
        ? { created_at: createdAtFilter }
        : {}),
      ...(input.cursor ? buildKeysetCursorWhere(input.cursor) : {}),
    };

    const rows = await this.prisma.apartments.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: APARTMENT_SELECT,
    });

    return toKeysetPageResult(rows, input.limit);
  }

  async findApartmentAccessInfo(
    apartmentId: bigint,
  ): Promise<ApartmentAccessRecord | null> {
    return this.prisma.apartments.findUnique({
      where: { id: apartmentId },
      select: {
        id: true,
        landlord_id: true,
      },
    });
  }

  async apartmentExists(apartmentId: bigint): Promise<boolean> {
    const apartment = await this.prisma.apartments.findUnique({
      where: { id: apartmentId },
      select: { id: true },
    });
    return apartment !== null;
  }

  async findApartmentDetailById(
    apartmentId: bigint,
  ): Promise<ApartmentDetailRecord | null> {
    return this.prisma.apartments.findUnique({
      where: { id: apartmentId },
      select: {
        ...APARTMENT_SELECT,
        apartment_photos: {
          orderBy: [{ display_order: 'asc' }, { id: 'asc' }],
          select: APARTMENT_PHOTO_SELECT,
        },
        rooms: {
          orderBy: { room_number: 'asc' },
          select: ROOM_SELECT,
        },
        apartment_amenities: {
          orderBy: { amenity_id: 'asc' },
          select: APARTMENT_AMENITY_SELECT,
        },
      },
    });
  }

  async countApartmentRooms(apartmentId: bigint): Promise<number> {
    return this.prisma.rooms.count({
      where: { apartment_id: apartmentId },
    });
  }

  async updateApartment(input: UpdateApartmentInput): Promise<ApartmentRecord> {
    try {
      return await this.prisma.apartments.update({
        where: { id: input.apartmentId },
        data: {
          ...(input.neighborhood !== undefined
            ? { neighborhood: input.neighborhood }
            : {}),
          ...(input.city !== undefined ? { city: input.city } : {}),
          ...(input.streetAddress !== undefined
            ? { street_address: input.streetAddress }
            : {}),
          ...(input.latitude !== undefined ? { latitude: input.latitude } : {}),
          ...(input.longitude !== undefined
            ? { longitude: input.longitude }
            : {}),
          ...(input.floorNumber !== undefined
            ? { floor_number: input.floorNumber }
            : {}),
          ...(input.totalAreaM2 !== undefined
            ? { total_area_m2: input.totalAreaM2 }
            : {}),
          ...(input.bedroomCount !== undefined
            ? { bedroom_count: input.bedroomCount }
            : {}),
          ...(input.bathroomCount !== undefined
            ? { bathroom_count: input.bathroomCount }
            : {}),
          ...(input.furnished !== undefined
            ? { furnished: input.furnished }
            : {}),
        },
        select: APARTMENT_SELECT,
      });
    } catch (error: unknown) {
      mapInventoryPersistenceError(error);
    }
  }

  async deleteApartment(apartmentId: bigint): Promise<DeletedApartmentRecord> {
    try {
      const photos = await this.prisma.apartment_photos.findMany({
        where: {
          apartment_id: apartmentId,
          public_id: { not: null },
        },
        select: { public_id: true },
      });

      const tourAssets = await this.prisma.apartment_tour_assets.findMany({
        where: { apartment_id: apartmentId },
        select: {
          panorama_public_id: true,
          thumbnail_public_id: true,
        },
      });

      await this.prisma.apartments.delete({
        where: { id: apartmentId },
      });

      const publicIds = Array.from(
        new Set(
          [
            ...photos.map((photo) => photo.public_id),
            ...tourAssets.flatMap((asset) => [
              asset.panorama_public_id,
              asset.thumbnail_public_id,
            ]),
          ]
            .filter((publicId): publicId is string => publicId !== null)
            .map((publicId) => publicId.trim())
            .filter((publicId) => publicId.length > 0),
        ),
      );

      return { public_ids: publicIds };
    } catch (error: unknown) {
      const dbError = parsePrismaError(error);
      if (dbError?.kind === 'NOT_FOUND') {
        throw DomainError.notFound(
          'APARTMENT_NOT_FOUND',
          'Apartment not found.',
        );
      }
      mapInventoryPersistenceError(error);
    }
  }

  // =========================================================
  // Private Rooms
  // =========================================================

  async findRoomsByApartmentId(
    apartmentId: bigint,
  ): Promise<readonly RoomRecord[]> {
    return this.prisma.rooms.findMany({
      where: { apartment_id: apartmentId },
      orderBy: { room_number: 'asc' },
      select: ROOM_SELECT,
    });
  }

  async findRoomByKey(
    input: RoomCompositeKeyInput,
  ): Promise<RoomRecord | null> {
    return this.prisma.rooms.findUnique({
      where: {
        apartment_id_room_number: {
          apartment_id: input.apartmentId,
          room_number: input.roomNumber,
        },
      },
      select: ROOM_SELECT,
    });
  }

  async createRoom(input: CreateRoomInput): Promise<RoomRecord> {
    try {
      return await this.prisma.rooms.create({
        data: {
          apartment_id: input.apartmentId,
          room_number: input.roomNumber,
          capacity: 1,
          area_m2: input.areaM2 ?? null,
          has_private_bathroom: input.hasPrivateBathroom,
          furnished: input.furnished,
          description: input.description ?? null,
        },
        select: ROOM_SELECT,
      });
    } catch (error: unknown) {
      mapInventoryPersistenceError(error);
    }
  }

  async updateRoom(input: UpdateRoomInput): Promise<RoomRecord> {
    try {
      return await this.prisma.rooms.update({
        where: {
          apartment_id_room_number: {
            apartment_id: input.apartmentId,
            room_number: input.roomNumber,
          },
        },
        data: {
          ...(input.areaM2 !== undefined ? { area_m2: input.areaM2 } : {}),
          ...(input.hasPrivateBathroom !== undefined
            ? { has_private_bathroom: input.hasPrivateBathroom }
            : {}),
          ...(input.furnished !== undefined
            ? { furnished: input.furnished }
            : {}),
          ...(input.description !== undefined
            ? { description: input.description }
            : {}),
        },
        select: ROOM_SELECT,
      });
    } catch (error: unknown) {
      mapInventoryPersistenceError(error);
    }
  }

  async hasActiveListingForRoom(
    input: RoomCompositeKeyInput,
  ): Promise<boolean> {
    const count = await this.prisma.listings.count({
      where: {
        apartment_id: input.apartmentId,
        room_number: input.roomNumber,
        listing_status: { in: ['published', 'paused'] },
      },
    });
    return count > 0;
  }

  async deleteRoom(input: RoomCompositeKeyInput): Promise<void> {
    try {
      await this.prisma.rooms.delete({
        where: {
          apartment_id_room_number: {
            apartment_id: input.apartmentId,
            room_number: input.roomNumber,
          },
        },
      });
    } catch (error: unknown) {
      mapInventoryPersistenceError(error);
    }
  }

  // =========================================================
  // Apartment Amenities
  // =========================================================

  async findApartmentAmenities(
    apartmentId: bigint,
  ): Promise<readonly ApartmentAmenityWithCatalogRecord[]> {
    return this.prisma.apartment_amenities.findMany({
      where: { apartment_id: apartmentId },
      orderBy: { amenity_id: 'asc' },
      select: APARTMENT_AMENITY_SELECT,
    });
  }

  async replaceApartmentAmenities(
    input: ReplaceApartmentAmenitiesInput,
  ): Promise<readonly ApartmentAmenityWithCatalogRecord[]> {
    try {
      await this.prisma.apartment_amenities.deleteMany({
        where: { apartment_id: input.apartmentId },
      });

      if (input.items.length > 0) {
        await this.prisma.apartment_amenities.createMany({
          data: input.items.map((item) => ({
            apartment_id: input.apartmentId,
            amenity_id: item.amenityId,
            quantity: item.quantity,
          })),
        });
      }

      return await this.prisma.apartment_amenities.findMany({
        where: { apartment_id: input.apartmentId },
        orderBy: { amenity_id: 'asc' },
        select: APARTMENT_AMENITY_SELECT,
      });
    } catch (error: unknown) {
      mapInventoryPersistenceError(error);
    }
  }

  async upsertApartmentAmenity(
    input: UpsertApartmentAmenityInput,
  ): Promise<ApartmentAmenityWithCatalogRecord> {
    try {
      return await this.prisma.apartment_amenities.upsert({
        where: {
          apartment_id_amenity_id: {
            apartment_id: input.apartmentId,
            amenity_id: input.amenityId,
          },
        },
        create: {
          apartment_id: input.apartmentId,
          amenity_id: input.amenityId,
          quantity: input.quantity,
        },
        update: {
          quantity: input.quantity,
        },
        select: APARTMENT_AMENITY_SELECT,
      });
    } catch (error: unknown) {
      mapInventoryPersistenceError(error);
    }
  }

  async updateApartmentAmenity(
    input: UpdateApartmentAmenityInput,
  ): Promise<ApartmentAmenityWithCatalogRecord> {
    try {
      return await this.prisma.apartment_amenities.update({
        where: {
          apartment_id_amenity_id: {
            apartment_id: input.apartmentId,
            amenity_id: input.amenityId,
          },
        },
        data: {
          quantity: input.quantity,
        },
        select: APARTMENT_AMENITY_SELECT,
      });
    } catch (error: unknown) {
      mapInventoryPersistenceError(error);
    }
  }

  async deleteApartmentAmenity(
    input: DeleteApartmentAmenityInput,
  ): Promise<void> {
    try {
      await this.prisma.apartment_amenities.delete({
        where: {
          apartment_id_amenity_id: {
            apartment_id: input.apartmentId,
            amenity_id: input.amenityId,
          },
        },
      });
    } catch (error: unknown) {
      mapInventoryPersistenceError(error);
    }
  }

  // =========================================================
  // Apartment Photos
  // =========================================================

  async findApartmentPhotos(
    apartmentId: bigint,
  ): Promise<readonly ApartmentPhotoRecord[]> {
    return this.prisma.apartment_photos.findMany({
      where: { apartment_id: apartmentId },
      orderBy: [{ display_order: 'asc' }, { id: 'asc' }],
      select: APARTMENT_PHOTO_SELECT,
    });
  }

  async findNextApartmentPhotoDisplayOrder(
    apartmentId: bigint,
  ): Promise<number> {
    const aggregate = await this.prisma.apartment_photos.aggregate({
      where: { apartment_id: apartmentId },
      _max: { display_order: true },
    });
    const maxOrder = aggregate._max.display_order;
    return maxOrder === null ? 0 : maxOrder + 1;
  }

  async createApartmentPhotos(
    input: CreateApartmentPhotosInput,
  ): Promise<readonly ApartmentPhotoRecord[]> {
    if (input.items.length === 0) {
      return [];
    }

    try {
      return await this.prisma.apartment_photos.createManyAndReturn({
        data: input.items.map((item) => ({
          apartment_id: input.apartmentId,
          photo_url: item.photoUrl,
          public_id: item.publicId,
          caption: item.caption ?? null,
          display_order: item.displayOrder,
        })),
        select: APARTMENT_PHOTO_SELECT,
      });
    } catch (error: unknown) {
      mapInventoryPersistenceError(error);
    }
  }

  async reorderApartmentPhotos(
    input: ReorderApartmentPhotosInput,
  ): Promise<readonly ApartmentPhotoRecord[]> {
    if (input.items.length === 0) {
      return this.findApartmentPhotos(input.apartmentId);
    }

    try {
      const photoIds = input.items.map((item) => item.photoId.toString());
      const displayOrders = input.items.map((item) => item.displayOrder);

      const rows = await this.prisma.$queryRaw<
        readonly {
          readonly matched_count: number;
          readonly updated_count: number;
        }[]
      >`
        WITH input_rows AS (
          SELECT photo_id, display_order
          FROM unnest(${photoIds}::bigint[], ${displayOrders}::int[]) AS t(photo_id, display_order)
        ),
        matched AS (
          SELECT p.id
          FROM apartment_photos AS p
          INNER JOIN input_rows AS i ON i.photo_id = p.id
          WHERE p.apartment_id = ${input.apartmentId}::bigint
          FOR UPDATE OF p
        ),
        updated AS (
          UPDATE apartment_photos AS p
          SET display_order = i.display_order
          FROM input_rows AS i
          WHERE p.id = i.photo_id
            AND p.apartment_id = ${input.apartmentId}::bigint
            AND (SELECT COUNT(*) FROM matched) = ${input.items.length}::int
          RETURNING p.id
        )
        SELECT
          (SELECT COUNT(*)::int FROM matched) AS matched_count,
          (SELECT COUNT(*)::int FROM updated) AS updated_count
      `;

      if ((rows[0]?.matched_count ?? 0) !== input.items.length) {
        throw DomainError.notFound(
          'PHOTO_NOT_FOUND',
          'One or more photos were not found for this apartment.',
        );
      }

      return await this.findApartmentPhotos(input.apartmentId);
    } catch (error: unknown) {
      mapInventoryPersistenceError(error);
    }
  }

  async updateApartmentPhoto(
    input: UpdateApartmentPhotoInput,
  ): Promise<ApartmentPhotoRecord> {
    try {
      return await this.prisma.apartment_photos.update({
        where: {
          id: input.photoId,
          apartment_id: input.apartmentId,
        },
        data: {
          ...(input.caption !== undefined ? { caption: input.caption } : {}),
          ...(input.displayOrder !== undefined
            ? { display_order: input.displayOrder }
            : {}),
        },
        select: APARTMENT_PHOTO_SELECT,
      });
    } catch (error: unknown) {
      mapInventoryPersistenceError(error);
    }
  }

  async deleteApartmentPhoto(
    input: DeleteApartmentPhotoInput,
  ): Promise<{ readonly id: bigint; readonly public_id: string | null }> {
    try {
      return await this.prisma.apartment_photos.delete({
        where: {
          id: input.photoId,
          apartment_id: input.apartmentId,
        },
        select: {
          id: true,
          public_id: true,
        },
      });
    } catch (error: unknown) {
      mapInventoryPersistenceError(error);
    }
  }
}

function buildKeysetCursorWhere(cursor: KeysetCursorInput): {
  readonly OR: [
    { readonly created_at: { readonly lt: Date } },
    { readonly created_at: Date; readonly id: { readonly lt: bigint } },
  ];
} {
  return {
    OR: [
      { created_at: { lt: cursor.afterCreatedAt } },
      {
        created_at: cursor.afterCreatedAt,
        id: { lt: cursor.afterId },
      },
    ],
  };
}

function toKeysetPageResult<
  TRecord extends { readonly created_at: Date; readonly id: bigint },
>(rows: readonly TRecord[], limit: number): KeysetPageResult<TRecord> {
  const page = toKeysetPage(rows, limit, (lastItem) => ({
    afterCreatedAt: lastItem.created_at,
    afterId: lastItem.id,
  }));
  return { items: page.items, nextCursor: page.nextCursor };
}
function mapInventoryPersistenceError(error: unknown): never {
  // 1. Keep DomainErrors thrown inside $transaction blocks intact
  if (error instanceof DomainError) {
    throw error;
  }

  // 2. Non-Prisma/non-constraint errors bubble up as 500
  const dbError = parsePrismaError(error);
  if (!dbError) {
    throw error;
  }

  // 3. Unique constraint violations -> 409 Conflict
  if (dbError.kind === 'UNIQUE') {
    if (dbError.target.includes('uq_amenities_name')) {
      throw DomainError.conflict(
        'AMENITY_ALREADY_EXISTS',
        'An amenity with this name already exists.',
        { field: 'name' },
      );
    }
    if (dbError.target.includes('pk_rooms')) {
      throw DomainError.conflict(
        'ROOM_ALREADY_EXISTS',
        'A room with this room_number already exists in this apartment.',
        { field: 'room_number' },
      );
    }
    throw DomainError.conflict(
      'CONFLICT',
      'A conflicting record already exists.',
    );
  }

  // 4. Foreign key violations -> 409 (ON DELETE RESTRICT) or 404 (missing parent)
  if (dbError.kind === 'FOREIGN_KEY') {
    if (dbError.target.includes('fk_contracts_rental_application')) {
      throw DomainError.conflict(
        'RESOURCE_HAS_ACTIVE_CONTRACTS',
        'Cannot delete this resource while contracts reference it; archive the listing instead.',
      );
    }
    if (dbError.target.includes('fk_apartments_landlord')) {
      throw DomainError.notFound(
        'LANDLORD_NOT_FOUND',
        'Landlord account not found.',
      );
    }
    if (
      dbError.target.includes('fk_rooms_apartment') ||
      dbError.target.includes('fk_apartment_photos_apartment') ||
      dbError.target.includes('fk_apartment_amenities_apartment')
    ) {
      throw DomainError.notFound('APARTMENT_NOT_FOUND', 'Apartment not found.');
    }
    if (dbError.target.includes('fk_apartment_amenities_amenity')) {
      // Note: DELETE /admin/amenities/:amenityId should catch or pre-check this as 409 AMENITY_IN_USE;
      // on INSERT/UPSERT into apartment_amenities, a missing amenity_id means 404.
      throw DomainError.notFound('AMENITY_NOT_FOUND', 'Amenity not found.');
    }
    throw DomainError.notFound(
      'RESOURCE_NOT_FOUND',
      'Referenced record was not found.',
    );
  }

  // 5. CHECK constraint violations -> 400 Bad Request
  if (dbError.kind === 'CHECK') {
    throw DomainError.validation(
      'CONSTRAINT_VIOLATION',
      'Input violates database constraints.',
    );
  }

  // 6. Prisma P2025 (record to update/delete not found) -> 404 Not Found
  if (dbError.kind === 'NOT_FOUND') {
    throw DomainError.notFound(
      'RESOURCE_NOT_FOUND',
      'Requested record was not found.',
    );
  }

  throw error;
}
