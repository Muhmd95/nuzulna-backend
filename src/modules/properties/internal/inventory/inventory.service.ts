import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type {
  AuthenticatedUser,
  AuthUserRole,
} from '../../../identity/public/auth.types.js';
import {
  AmenityResponseDto,
  ApartmentPhotoResponseDto,
  ApartmentResponseDto,
  CreateAmenityDto,
  ListAmenitiesQueryDto,
  ListAmenitiesResponseDto,
  RoomResponseDto,
  UpdateAmenityDto,
} from './dto/inventory.dto.js';
import { InventoryRepository } from './inventory.repository.js';
import type {
  AmenityRecord,
  ApartmentAmenityWithCatalogRecord,
  ApartmentPhotoRecord,
  ApartmentRecord,
  KeysetCursorInput,
  ListAmenitiesInput,
  RoomRecord,
} from './inventory.types.js';

@Injectable()
export class InventoryService {
  constructor(
    @Inject(InventoryRepository)
    private readonly repository: InventoryRepository,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  async listAmenities(
    query: ListAmenitiesQueryDto,
  ): Promise<ListAmenitiesResponseDto> {
    const cursor =
      query.after_created_at && query.after_id
        ? {
            afterCreatedAt: new Date(query.after_created_at),
            afterId: parseBigIntId(query.after_id, 'afterId'),
          }
        : undefined;

    const page = await this.repository.findAmenities({
      name: query.name,
      category: query.category,
      cursor,
      limit: query.limit,
    });

    return ListAmenitiesResponseDto.create({
      items: page.items.map(toAmenityDto),
      next_cursor: toNextCursorDto(page.nextCursor),
    } satisfies ListAmenitiesResponseDto);
  }

  async getAmenityById(amenityIdRaw: string): Promise<AmenityResponseDto> {
    const amenityId = parseBigIntId(amenityIdRaw, 'amenityId');
    const amenity = await this.repository.findAmenityById(amenityId);
    if (!amenity) {
      throw DomainError.notFound('AMENITY_NOT_FOUND', 'Amenity not found.');
    }
    return toAmenityDto(amenity);
  }

  async createAmenity(
    user: AuthenticatedUser,
    dto: CreateAmenityDto,
  ): Promise<AmenityResponseDto> {
    const adminId = assertRole(user, ['admin']);
    const created = await this.repository.createAmenity({
      name: dto.name,
      category: dto.category,
    });

    this.logger.log(
      { adminId: adminId.toString(), amenityId: created.id.toString() },
      'Catalog amenity created',
    );
    return toAmenityDto(created);
  }

  async updateAmenity(
    user: AuthenticatedUser,
    amenityIdRaw: string,
    dto: UpdateAmenityDto,
  ): Promise<AmenityResponseDto> {
    const adminId = assertRole(user, ['admin']);
    const amenityId = parseBigIntId(amenityIdRaw, 'amenityId');
    const updated = await this.repository.updateAmenity({
      amenityId,
      name: dto.name,
      category: dto.category,
    });

    this.logger.log(
      { adminId: adminId.toString(), amenityId: updated.id.toString() },
      'Catalog amenity updated',
    );
    return toAmenityDto(updated);
  }

  async deleteAmenity(
    user: AuthenticatedUser,
    amenityIdRaw: string,
  ): Promise<void> {
    const adminId = assertRole(user, ['admin']);
    const amenityId = parseBigIntId(amenityIdRaw, 'amenityId');
    await this.repository.deleteAmenity(amenityId);

    this.logger.log(
      { adminId: adminId.toString(), amenityId: amenityIdRaw },
      'Catalog amenity deleted',
    );
  }
}

function parseBigIntUserId(userId: string): bigint {
  if (!/^[1-9]\d*$/.test(userId)) {
    throw DomainError.unauthorized(
      'INVALID_OR_EXPIRED_ACCESS_TOKEN',
      'Access token is invalid or has expired.',
    );
  }
  return BigInt(userId);
}

function parseBigIntId(raw: string, fieldName: string): bigint {
  if (!/^[1-9]\d*$/.test(raw)) {
    throw DomainError.validation(
      'INVALID_ID',
      `${fieldName} must be a positive integer string.`,
      { field: fieldName },
    );
  }
  return BigInt(raw);
}

function assertRole(
  user: AuthenticatedUser,
  allowedRoles: readonly AuthUserRole[],
): bigint {
  const callerId = parseBigIntUserId(user.userId);

  if (!allowedRoles.includes(user.roleType)) {
    throw DomainError.forbidden(
      'INSUFFICIENT_ROLE',
      'You do not have permission to perform this action.',
    );
  }

  return callerId;
}

function toNullableNumber(value: Prisma.Decimal | null): number | null {
  return value === null ? null : Number(value);
}

function toNextCursorDto(cursor: KeysetCursorInput | null): {
  readonly after_created_at: string;
  readonly after_id: string;
} | null {
  if (!cursor) {
    return null;
  }
  return {
    after_created_at: cursor.afterCreatedAt.toISOString(),
    after_id: cursor.afterId.toString(),
  };
}

function toAmenityDto(record: AmenityRecord): AmenityResponseDto {
  return AmenityResponseDto.create({
    amenity_id: record.id.toString(),
    name: record.name,
    category: record.category,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  } satisfies AmenityResponseDto);
}

function toApartmentDto(record: ApartmentRecord): ApartmentResponseDto {
  return ApartmentResponseDto.create({
    apartment_id: record.id.toString(),
    landlord_id: record.landlord_id.toString(),
    neighborhood: record.neighborhood,
    city: record.city,
    street_address: record.street_address,
    latitude: Number(record.latitude),
    longitude: Number(record.longitude),
    floor_number: record.floor_number,
    total_area_m2: Number(record.total_area_m2),
    bedroom_count: record.bedroom_count,
    bathroom_count: record.bathroom_count,
    furnished: record.furnished,
    rating: toNullableNumber(record.rating),
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  } satisfies ApartmentResponseDto);
}

function toApartmentPhotoDto(
  record: ApartmentPhotoRecord,
): ApartmentPhotoResponseDto {
  return ApartmentPhotoResponseDto.create({
    photo_id: record.id.toString(),
    apartment_id: record.apartment_id.toString(),
    photo_url: record.photo_url,
    caption: record.caption,
    display_order: record.display_order,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  } satisfies ApartmentPhotoResponseDto);
}

function toRoomDto(record: RoomRecord): RoomResponseDto {
  return RoomResponseDto.create({
    apartment_id: record.apartment_id.toString(),
    room_number: record.room_number,
    capacity: record.capacity,
    area_m2: toNullableNumber(record.area_m2),
    has_private_bathroom: record.has_private_bathroom,
    furnished: record.furnished,
    description: record.description,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  } satisfies RoomResponseDto);
}

function toApartmentAmenityItem(record: ApartmentAmenityWithCatalogRecord): {
  readonly amenity_id: string;
  readonly name: string;
  readonly category: string | null;
  readonly quantity: number;
} {
  return {
    amenity_id: record.amenity_id.toString(),
    name: record.amenities.name,
    category: record.amenities.category,
    quantity: record.quantity,
  };
}
