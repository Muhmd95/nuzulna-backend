import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type {
  AuthenticatedUser,
  AuthUserRole,
} from '../../../identity/public/auth.types.js';
import type {
  PublicListingCatalogItem,
  PublicListingCatalogPage,
  PublicListingSummary,
  PublicListingViewingDetails,
  PublicProposalListingSummary,
  SearchPublicListingsInput,
} from '../../public/properties.types.js';
import {
  CreateListingDto,
  ListApartmentListingsQueryDto,
  ListingDetailResponseDto,
  ListingResponseDto,
  ListListingsResponseDto,
  ListModerationListingsQueryDto,
  ListMyListingsQueryDto,
  ListPublicListingsQueryDto,
  ListPublicListingsResponseDto,
  PublicListingSummaryDto,
  UpdateListingDto,
  UpdateListingStatusDto,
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

  async createListing(
    user: AuthenticatedUser,
    dto: CreateListingDto,
  ): Promise<ListingResponseDto> {
    const apartmentId = parseBigIntId(dto.apartment_id, 'apartment_id');
    const landlordId = await this.assertApartmentOwner(apartmentId, user);

    if (dto.rental_mode === 'rooms') {
      if (dto.room_number === undefined) {
        throw DomainError.validation(
          'ROOM_NUMBER_REQUIRED',
          'room_number is required when rental_mode is rooms.',
          { field: 'room_number' },
        );
      }
      const exists = await this.repository.roomExists(
        apartmentId,
        dto.room_number,
      );
      if (!exists) {
        throw DomainError.unprocessable(
          'ROOM_NOT_FOUND',
          'Target room does not exist in this apartment.',
          {
            apartment_id: dto.apartment_id,
            room_number: dto.room_number,
          },
        );
      }
    }

    const isVerified = await this.repository.hasPassedVerification(apartmentId);
    if (!isVerified) {
      throw DomainError.unprocessable(
        'LISTING_APARTMENT_NOT_VERIFIED',
        'Apartment must pass physical inspection verification before publishing a listing.',
        { apartment_id: dto.apartment_id },
      );
    }

    const created = await this.repository.createListing({
      apartmentId,
      ...(dto.room_number !== undefined ? { roomNumber: dto.room_number } : {}),
      title: dto.title,
      rentalMode: dto.rental_mode,
      description: dto.description,
      rent: dto.rent,
      deposit: dto.deposit,
      paymentFrequency: dto.payment_frequency,
      ...(dto.rules !== undefined ? { rules: dto.rules } : {}),
      publishedAt: new Date(),
    });

    this.logger.log(
      {
        landlordId: landlordId.toString(),
        listingId: created.id.toString(),
        apartmentId: dto.apartment_id,
        rentalMode: created.rental_mode,
      },
      'Listing created and published',
    );
    return toListingDto(created);
  }

  async listMyListings(
    user: AuthenticatedUser,
    query: ListMyListingsQueryDto,
  ): Promise<ListListingsResponseDto> {
    const landlordId = assertRole(user, ['landlord']);
    const cursor = parseKeysetCursor(query);
    const apartmentId =
      query.apartment_id !== undefined
        ? parseBigIntId(query.apartment_id, 'apartment_id')
        : undefined;

    const page = await this.repository.findMyListingsKeyset({
      landlordId,
      listingStatus: query.listing_status,
      rentalMode: query.rental_mode,
      apartmentId,
      cursor,
      limit: query.limit,
    });

    return ListListingsResponseDto.create({
      items: page.items.map(toListingDto),
      next_cursor: toNextCursorDto(page.nextCursor),
    } satisfies ListListingsResponseDto);
  }

  async updateListing(
    user: AuthenticatedUser,
    listingIdRaw: string,
    dto: UpdateListingDto,
  ): Promise<ListingResponseDto> {
    const listingId = parseBigIntId(listingIdRaw, 'listingId');
    const { callerId, listing } = await this.assertListingAccess(
      listingId,
      user,
      'owner_or_admin',
    );

    if (listing.listing_status === 'archived') {
      throw DomainError.unprocessable(
        'LISTING_ARCHIVED_IMMUTABLE',
        'Archived listings cannot be modified.',
      );
    }

    const updated = await this.repository.updateListing({
      listingId,
      title: dto.title,
      description: dto.description,
      rent: dto.rent,
      deposit: dto.deposit,
      paymentFrequency: dto.payment_frequency,
      rules: dto.rules,
    });

    this.logger.log(
      { actorId: callerId.toString(), listingId: listingIdRaw },
      'Listing updated',
    );
    return toListingDto(updated);
  }

  async updateListingStatus(
    user: AuthenticatedUser,
    listingIdRaw: string,
    dto: UpdateListingStatusDto,
  ): Promise<ListingResponseDto> {
    const listingId = parseBigIntId(listingIdRaw, 'listingId');
    const { callerId, listing } = await this.assertListingAccess(
      listingId,
      user,
      'moderation',
    );

    const currentStatus = listing.listing_status;
    const targetStatus = dto.listing_status;

    if (currentStatus === 'archived') {
      throw DomainError.unprocessable(
        'LISTING_ARCHIVED_TERMINAL',
        'Archived listings cannot be reopened or transitioned.',
      );
    }

    if (currentStatus === targetStatus) {
      throw DomainError.unprocessable(
        'INVALID_LISTING_STATUS_TRANSITION',
        `Listing is already ${currentStatus}.`,
      );
    }

    let pausedAt: Date | null | undefined;
    if (currentStatus === 'published' && targetStatus === 'paused') {
      pausedAt = new Date();
    } else if (currentStatus === 'paused' && targetStatus === 'published') {
      const isVerified = await this.repository.hasPassedVerification(
        listing.apartment_id,
      );
      if (!isVerified) {
        throw DomainError.unprocessable(
          'LISTING_APARTMENT_NOT_VERIFIED',
          'Apartment must have a passed verification before resuming this listing.',
          { apartment_id: listing.apartment_id.toString() },
        );
      }
      pausedAt = null;
    }

    const updated = await this.repository.updateListingStatus({
      listingId,
      listingStatus: targetStatus,
      pausedAt,
    });

    this.logger.log(
      {
        actorId: callerId.toString(),
        listingId: listingIdRaw,
        fromStatus: currentStatus,
        toStatus: targetStatus,
      },
      'Listing status updated',
    );
    return toListingDto(updated);
  }

  async deleteListing(
    user: AuthenticatedUser,
    listingIdRaw: string,
  ): Promise<void> {
    const listingId = parseBigIntId(listingIdRaw, 'listingId');
    const { callerId } = await this.assertListingAccess(
      listingId,
      user,
      'owner_or_admin',
    );

    await this.repository.deleteListing(listingId);

    this.logger.log(
      { actorId: callerId.toString(), listingId: listingIdRaw },
      'Listing deleted',
    );
  }

  async listPublicListings(
    query: ListPublicListingsQueryDto,
  ): Promise<ListPublicListingsResponseDto> {
    const cursor = parsePublishedKeysetCursor(query);

    const page = await this.repository.findPublicListingsKeyset({
      city: query.city,
      neighborhood: query.neighborhood,
      rentalMode: query.rental_mode,
      paymentFrequency: query.payment_frequency,
      minRent: query.min_rent,
      maxRent: query.max_rent,
      furnished: query.furnished,
      cursor,
      limit: query.limit,
    });

    return ListPublicListingsResponseDto.create({
      items: page.items.map(toPublicListingDto),
      next_cursor: toPublishedNextCursorDto(page.nextCursor),
    } satisfies ListPublicListingsResponseDto);
  }

  async listApartmentListings(
    apartmentIdRaw: string,
    query: ListApartmentListingsQueryDto,
  ): Promise<ListListingsResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    const apartment =
      await this.repository.findApartmentAccessInfo(apartmentId);

    if (!apartment) {
      throw DomainError.notFound('APARTMENT_NOT_FOUND', 'Apartment not found.');
    }

    const cursor = parseKeysetCursor(query);
    const page = await this.repository.findPublishedApartmentListingsKeyset({
      apartmentId,
      rentalMode: query.rental_mode,
      cursor,
      limit: query.limit,
    });

    return ListListingsResponseDto.create({
      items: page.items.map(toListingDto),
      next_cursor: toNextCursorDto(page.nextCursor),
    } satisfies ListListingsResponseDto);
  }

  async getPublicListingById(
    listingIdRaw: string,
  ): Promise<ListingDetailResponseDto> {
    const listingId = parseBigIntId(listingIdRaw, 'listingId');
    const listing =
      await this.repository.findPublishedListingDetailById(listingId);

    if (!listing) {
      throw DomainError.notFound('LISTING_NOT_FOUND', 'Listing not found.');
    }

    return toListingDetailDto(listing);
  }

  async listModerationListings(
    user: AuthenticatedUser,
    query: ListModerationListingsQueryDto,
  ): Promise<ListListingsResponseDto> {
    assertRole(user, ['moderator', 'admin']);
    const cursor = parseKeysetCursor(query);
    const apartmentId =
      query.apartment_id !== undefined
        ? parseBigIntId(query.apartment_id, 'apartment_id')
        : undefined;
    const landlordId =
      query.landlord_id !== undefined
        ? parseBigIntId(query.landlord_id, 'landlord_id')
        : undefined;

    const page = await this.repository.findModerationListingsKeyset({
      listingStatus: query.listing_status,
      rentalMode: query.rental_mode,
      apartmentId,
      landlordId,
      createdFrom:
        query.created_from !== undefined
          ? new Date(query.created_from)
          : undefined,
      createdTo:
        query.created_to !== undefined ? new Date(query.created_to) : undefined,
      cursor,
      limit: query.limit,
    });

    return ListListingsResponseDto.create({
      items: page.items.map(toListingDto),
      next_cursor: toNextCursorDto(page.nextCursor),
    } satisfies ListListingsResponseDto);
  }

  async getPublicListingSummaryForFacade(
    listingIdRaw: string,
  ): Promise<PublicListingSummary | null> {
    const listingId = parseBigIntId(listingIdRaw, 'listingId');
    const listing =
      await this.repository.findFacadeListingSummaryById(listingId);
    if (!listing) {
      return null;
    }

    return {
      listingId: listing.id.toString(),
      apartmentId: listing.apartment_id.toString(),
      roomNumber: listing.room_number,
      rentalMode: listing.rental_mode,
      rent: Number(listing.rent),
      deposit: Number(listing.deposit),
      paymentFrequency: listing.payment_frequency,
      listingStatus: listing.listing_status,
    };
  }

  async getListingViewingDetailsForFacade(
    listingIdRaw: string,
  ): Promise<PublicListingViewingDetails | null> {
    const listingId = parseBigIntId(listingIdRaw, 'listingId');
    const listing =
      await this.repository.findFacadeListingViewingDetailsById(listingId);
    if (!listing) {
      return null;
    }

    return {
      listingId: listing.id.toString(),
      apartmentId: listing.apartment_id.toString(),
      landlordId: listing.apartments.landlord_id.toString(),
      roomNumber: listing.room_number,
      rentalMode: listing.rental_mode,
      listingStatus: listing.listing_status,
      city: listing.apartments.city,
      neighborhood: listing.apartments.neighborhood,
      streetAddress: listing.apartments.street_address,
      floorNumber: listing.apartments.floor_number,
    };
  }

  async searchPublicListingsForFacade(
    input: SearchPublicListingsInput,
  ): Promise<PublicListingCatalogPage> {
    const cursor = parsePublishedKeysetCursor({
      after_published_at: input.afterPublishedAt,
      after_id: input.afterId,
    });
    const amenityIds = input.amenityIds?.map((id) =>
      parseBigIntId(id, 'amenity_ids'),
    );

    const page = await this.repository.findPublicListingsKeyset({
      city: input.city,
      neighborhood: input.neighborhood,
      rentalMode: input.rentalMode,
      paymentFrequency: input.paymentFrequency,
      minRent: input.minRent,
      maxRent: input.maxRent,
      furnished: input.furnished,
      amenityIds,
      hasPrivateBathroom: input.hasPrivateBathroom,
      minBedrooms: input.minBedrooms,
      minBathrooms: input.minBathrooms,
      query: input.query,
      cursor,
      limit: input.limit,
    });

    return {
      items: page.items.map(toPublicListingCatalogItem),
      nextCursor: page.nextCursor
        ? {
            afterPublishedAt: page.nextCursor.afterPublishedAt.toISOString(),
            afterId: page.nextCursor.afterId.toString(),
          }
        : null,
    };
  }

  async getPublicListingsByIdsForFacade(
    listingIds: readonly string[],
  ): Promise<ReadonlyMap<string, PublicProposalListingSummary>> {
    const uniqueIds = Array.from(
      new Set(listingIds.map((id) => parseBigIntId(id, 'listingId'))),
    );
    if (uniqueIds.length === 0) {
      return new Map();
    }

    const rows = await this.repository.findFacadeListingsByIds(uniqueIds);
    const map = new Map<string, PublicProposalListingSummary>();
    for (const row of rows) {
      const listingId = row.id.toString();
      map.set(listingId, {
        listingId,
        apartmentId: row.apartment_id.toString(),
        roomNumber: row.room_number,
        title: row.title,
        rentalMode: row.rental_mode,
        rent: Number(row.rent),
        deposit: Number(row.deposit),
        paymentFrequency: row.payment_frequency,
        listingStatus: row.listing_status,
        city: row.apartments.city,
        neighborhood: row.apartments.neighborhood,
      });
    }
    return map;
  }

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

function toPublicListingCatalogItem(
  record: ListingPublicCatalogRecord,
): PublicListingCatalogItem {
  return {
    listingId: record.id.toString(),
    apartmentId: record.apartment_id.toString(),
    roomNumber: record.room_number,
    title: record.title,
    rentalMode: record.rental_mode,
    description: record.description,
    rent: Number(record.rent),
    deposit: Number(record.deposit),
    paymentFrequency: record.payment_frequency,
    rules: record.rules,
    listingStatus: record.listing_status,
    publishedAt: record.published_at ? record.published_at.toISOString() : null,
    pausedAt: record.paused_at ? record.paused_at.toISOString() : null,
    createdAt: record.created_at.toISOString(),
    updatedAt: record.updated_at.toISOString(),
    apartment: {
      apartmentId: record.apartments.id.toString(),
      neighborhood: record.apartments.neighborhood,
      city: record.apartments.city,
      floorNumber: record.apartments.floor_number,
      totalAreaM2: Number(record.apartments.total_area_m2),
      bedroomCount: record.apartments.bedroom_count,
      bathroomCount: record.apartments.bathroom_count,
      furnished: record.apartments.furnished,
      rating: toNullableNumber(record.apartments.rating),
      photos: record.apartments.apartment_photos.map((photo) => ({
        photoId: photo.id.toString(),
        apartmentId: photo.apartment_id.toString(),
        photoUrl: photo.photo_url,
        caption: photo.caption,
        displayOrder: photo.display_order,
        createdAt: photo.created_at.toISOString(),
        updatedAt: photo.updated_at.toISOString(),
      })),
    },
    room: record.rooms
      ? {
          apartmentId: record.rooms.apartment_id.toString(),
          roomNumber: record.rooms.room_number,
          capacity: record.rooms.capacity,
          areaM2: toNullableNumber(record.rooms.area_m2),
          hasPrivateBathroom: record.rooms.has_private_bathroom,
          furnished: record.rooms.furnished,
          description: record.rooms.description,
          createdAt: record.rooms.created_at.toISOString(),
          updatedAt: record.rooms.updated_at.toISOString(),
        }
      : null,
  };
}
