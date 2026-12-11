import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type {
  AuthenticatedUser,
  AuthUserRole,
} from '../../../identity/public/auth.types.js';
import {
  ListingDetailResponseDto,
  ListingResponseDto,
  PublicListingSummaryDto,
} from './dto/listings.dto.js';
import { ListingsRepository } from './listings.repository.js';
import type {
  KeysetCursorInput,
  ListingAccessRecord,
  ListingAmenityRecord,
  ListingDetailRecord,
  ListingPhotoRecord,
  ListingPublicCatalogRecord,
  ListingRecord,
  ListingRoomRecord,
  ListingWriteRole,
  PublishedKeysetCursorInput,
} from './listings.types.js';

/** Listing descriptions, advertised terms, and publication state. A published listing is not proof of date availability. */
@Injectable()
export class ListingsService {
  constructor(
    @Inject(ListingsRepository)
    private readonly repository: ListingsRepository,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  protected async assertApartmentOwner(
    apartmentId: bigint,
    user: AuthenticatedUser,
  ): Promise<bigint> {
    const callerId = assertRole(user, ['landlord']);
    const apartment =
      await this.repository.findApartmentAccessInfo(apartmentId);

    if (!apartment) {
      throw DomainError.notFound('APARTMENT_NOT_FOUND', 'Apartment not found.');
    }

    if (apartment.landlord_id !== callerId) {
      throw DomainError.forbidden(
        'APARTMENT_ACCESS_DENIED',
        'You do not have permission to manage listings for this apartment.',
      );
    }

    return callerId;
  }

  protected async assertListingAccess(
    listingId: bigint,
    user: AuthenticatedUser,
    access: ListingWriteRole,
  ): Promise<{
    readonly callerId: bigint;
    readonly listing: ListingAccessRecord;
  }> {
    const callerId = parseBigIntUserId(user.userId);
    const listing = await this.repository.findListingAccessInfo(listingId);

    if (!listing) {
      throw DomainError.notFound('LISTING_NOT_FOUND', 'Listing not found.');
    }

    const isOwner = listing.apartments.landlord_id === callerId;
    const allowedRoles: readonly AuthUserRole[] =
      access === 'owner_only'
        ? []
        : access === 'owner_or_admin'
          ? ['admin']
          : ['moderator', 'admin'];

    if (!isOwner && !hasAnyRole(user, allowedRoles)) {
      throw DomainError.forbidden(
        'LISTING_ACCESS_DENIED',
        'You do not have permission to access this listing.',
      );
    }

    return { callerId, listing };
  }

  protected getLogger(): Logger {
    return this.logger;
  }
}

export function parseBigIntUserId(userId: string): bigint {
  if (!/^[1-9]\d*$/.test(userId)) {
    throw DomainError.unauthorized(
      'INVALID_OR_EXPIRED_ACCESS_TOKEN',
      'Access token is invalid or has expired.',
    );
  }
  return BigInt(userId);
}

export function parseBigIntId(raw: string, fieldName: string): bigint {
  if (!/^[1-9]\d*$/.test(raw)) {
    throw DomainError.validation(
      'INVALID_ID',
      `${fieldName} must be a positive integer string.`,
      { field: fieldName },
    );
  }
  return BigInt(raw);
}

export function hasAnyRole(
  user: AuthenticatedUser,
  allowedRoles: readonly AuthUserRole[],
): boolean {
  return (
    allowedRoles.includes(user.roleType) ||
    user.roles.some((role) => allowedRoles.includes(role))
  );
}

export function assertRole(
  user: AuthenticatedUser,
  allowedRoles: readonly AuthUserRole[],
): bigint {
  const callerId = parseBigIntUserId(user.userId);

  if (!hasAnyRole(user, allowedRoles)) {
    throw DomainError.forbidden(
      'INSUFFICIENT_ROLE',
      'You do not have permission to perform this action.',
    );
  }

  return callerId;
}

export function parseKeysetCursor(query: {
  readonly after_created_at?: string | undefined;
  readonly after_id?: string | undefined;
}): KeysetCursorInput | undefined {
  if (query.after_created_at === undefined || query.after_id === undefined) {
    return undefined;
  }
  return {
    afterCreatedAt: new Date(query.after_created_at),
    afterId: parseBigIntId(query.after_id, 'after_id'),
  };
}

export function parsePublishedKeysetCursor(query: {
  readonly after_published_at?: string | undefined;
  readonly after_id?: string | undefined;
}): PublishedKeysetCursorInput | undefined {
  if (query.after_published_at === undefined || query.after_id === undefined) {
    return undefined;
  }
  return {
    afterPublishedAt: new Date(query.after_published_at),
    afterId: parseBigIntId(query.after_id, 'after_id'),
  };
}

export function toNextCursorDto(cursor: KeysetCursorInput | null): {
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

export function toPublishedNextCursorDto(
  cursor: PublishedKeysetCursorInput | null,
): {
  readonly after_published_at: string;
  readonly after_id: string;
} | null {
  if (!cursor) {
    return null;
  }
  return {
    after_published_at: cursor.afterPublishedAt.toISOString(),
    after_id: cursor.afterId.toString(),
  };
}

function toNullableNumber(value: Prisma.Decimal | null): number | null {
  return value === null ? null : Number(value);
}

function toListingFields(record: ListingRecord) {
  return {
    listing_id: record.id.toString(),
    apartment_id: record.apartment_id.toString(),
    room_number: record.room_number,
    title: record.title,
    rental_mode: record.rental_mode,
    description: record.description,
    rent: Number(record.rent),
    deposit: Number(record.deposit),
    payment_frequency: record.payment_frequency,
    rules: record.rules,
    listing_status: record.listing_status,
    published_at: record.published_at
      ? record.published_at.toISOString()
      : null,
    paused_at: record.paused_at ? record.paused_at.toISOString() : null,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  };
}

export function toListingDto(record: ListingRecord): ListingResponseDto {
  return ListingResponseDto.create(
    toListingFields(record) satisfies ListingResponseDto,
  );
}

function toListingPhotoSummary(record: ListingPhotoRecord) {
  return {
    photo_id: record.id.toString(),
    apartment_id: record.apartment_id.toString(),
    photo_url: record.photo_url,
    caption: record.caption,
    display_order: record.display_order,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  };
}

function toListingRoomSummary(record: ListingRoomRecord) {
  return {
    apartment_id: record.apartment_id.toString(),
    room_number: record.room_number,
    capacity: record.capacity,
    area_m2: toNullableNumber(record.area_m2),
    has_private_bathroom: record.has_private_bathroom,
    furnished: record.furnished,
    description: record.description,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  };
}

function toListingAmenityItem(record: ListingAmenityRecord) {
  return {
    amenity_id: record.amenity_id.toString(),
    name: record.amenities.name,
    category: record.amenities.category,
    quantity: record.quantity,
  };
}

export function toPublicListingDto(
  record: ListingPublicCatalogRecord,
): PublicListingSummaryDto {
  return PublicListingSummaryDto.create({
    ...toListingFields(record),
    apartment: {
      apartment_id: record.apartments.id.toString(),
      neighborhood: record.apartments.neighborhood,
      city: record.apartments.city,
      floor_number: record.apartments.floor_number,
      total_area_m2: Number(record.apartments.total_area_m2),
      bedroom_count: record.apartments.bedroom_count,
      bathroom_count: record.apartments.bathroom_count,
      furnished: record.apartments.furnished,
      rating: toNullableNumber(record.apartments.rating),
      photos: record.apartments.apartment_photos.map(toListingPhotoSummary),
    },
    room: record.rooms ? toListingRoomSummary(record.rooms) : null,
  } satisfies PublicListingSummaryDto);
}

export function toListingDetailDto(
  record: ListingDetailRecord,
): ListingDetailResponseDto {
  return ListingDetailResponseDto.create({
    ...toListingFields(record),
    apartment: {
      apartment_id: record.apartments.id.toString(),
      neighborhood: record.apartments.neighborhood,
      city: record.apartments.city,
      street_address: record.apartments.street_address,
      latitude: Number(record.apartments.latitude),
      longitude: Number(record.apartments.longitude),
      floor_number: record.apartments.floor_number,
      total_area_m2: Number(record.apartments.total_area_m2),
      bedroom_count: record.apartments.bedroom_count,
      bathroom_count: record.apartments.bathroom_count,
      furnished: record.apartments.furnished,
      rating: toNullableNumber(record.apartments.rating),
      photos: record.apartments.apartment_photos.map(toListingPhotoSummary),
      amenities:
        record.apartments.apartment_amenities.map(toListingAmenityItem),
    },
    room: record.rooms ? toListingRoomSummary(record.rooms) : null,
  } satisfies ListingDetailResponseDto);
}
