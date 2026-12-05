import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { parsePrismaError } from '../../../../platform/database/prisma-error.mapper.js';
import { DomainError } from '../../../../shared/errors/index.js';
import {
  AmenityRecord,
  CreateAmenityInput,
  KeysetPageResult,
  ListAmenitiesInput,
  UpdateAmenityInput,
} from './inventory.types.js';
import { Prisma } from '../../../../generated/prisma/client.js';
import { input } from 'zod';
import { lstat } from 'fs';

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
      ...(input.cursor
        ? {
            OR: [
              { created_at: { lt: input.cursor.afterCreatedAt } },
              {
                created_at: input.cursor.afterCreatedAt,
                id: { lt: input.cursor.afterId },
              },
            ],
          }
        : {}),
    };

    const rows = await this.prisma.amenities.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: AMENITY_SELECT,
    });

    const hasMore = rows.length > input.limit;
    const items = hasMore ? rows.slice(0, input.limit) : rows;
    const lastItem = items[items.length - 1];

    return {
      items,
      nextCursor:
        hasMore && lastItem
          ? { afterCreatedAt: lastItem.created_at, afterId: lastItem.id }
          : null,
    };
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
