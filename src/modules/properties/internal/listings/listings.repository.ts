import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { parsePrismaError } from '../../../../platform/database/prisma-error.mapper.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type {
  ApartmentAccessRecord,
  CreateListingInput,
  CreateListingPrecheckRecord,
  FacadeListingSummaryRecord,
  FacadeListingViewingDetailsRecord,
  FacadeProposalListingRecord,
  FacadeRentalListingRecord,
  KeysetCursorInput,
  KeysetPageResult,
  ListApartmentListingsInput,
  ListModerationListingsInput,
  ListMyListingsInput,
  ListPublicListingsInput,
  ListingAccessRecord,
  ListingDetailRecord,
  ListingPublicCatalogRecord,
  ListingRecord,
  PublishedKeysetCursorInput,
  UpdateListingInput,
  UpdateListingStatusInput,
} from './listings.types.js';

const LISTING_SELECT = {
  id: true,
  apartment_id: true,
  room_number: true,
  title: true,
  rental_mode: true,
  description: true,
  rent: true,
  deposit: true,
  payment_frequency: true,
  rules: true,
  listing_status: true,
  published_at: true,
  paused_at: true,
  created_at: true,
  updated_at: true,
} as const satisfies Prisma.listingsSelect;

const LISTING_ACCESS_SELECT = {
  id: true,
  apartment_id: true,
  room_number: true,
  rental_mode: true,
  listing_status: true,
  published_at: true,
  apartments: {
    select: {
      id: true,
      landlord_id: true,
    },
  },
} as const satisfies Prisma.listingsSelect;

const LISTING_PHOTO_SELECT = {
  id: true,
  apartment_id: true,
  photo_url: true,
  caption: true,
  display_order: true,
  created_at: true,
  updated_at: true,
} as const satisfies Prisma.apartment_photosSelect;

const LISTING_ROOM_SELECT = {
  apartment_id: true,
  room_number: true,
  capacity: true,
  area_m2: true,
  has_private_bathroom: true,
  furnished: true,
  description: true,
  created_at: true,
  updated_at: true,
} as const satisfies Prisma.roomsSelect;

const LISTING_AMENITY_SELECT = {
  amenity_id: true,
  quantity: true,
  amenities: {
    select: {
      id: true,
      name: true,
      category: true,
    },
  },
} as const satisfies Prisma.apartment_amenitiesSelect;

const LISTING_PUBLIC_APARTMENT_SELECT = {
  id: true,
  neighborhood: true,
  city: true,
  floor_number: true,
  total_area_m2: true,
  bedroom_count: true,
  bathroom_count: true,
  furnished: true,
  rating: true,
  apartment_photos: {
    orderBy: [{ display_order: 'asc' }, { id: 'asc' }],
    select: LISTING_PHOTO_SELECT,
  },
} as const satisfies Prisma.apartmentsSelect;

const LISTING_CATALOG_SELECT = {
  ...LISTING_SELECT,
  apartments: {
    select: LISTING_PUBLIC_APARTMENT_SELECT,
  },
  rooms: {
    select: LISTING_ROOM_SELECT,
  },
} as const satisfies Prisma.listingsSelect;

const LISTING_DETAIL_SELECT = {
  ...LISTING_SELECT,
  apartments: {
    select: {
      ...LISTING_PUBLIC_APARTMENT_SELECT,
      street_address: true,
      latitude: true,
      longitude: true,
      apartment_amenities: {
        orderBy: { amenity_id: 'asc' },
        select: LISTING_AMENITY_SELECT,
      },
    },
  },
  rooms: {
    select: LISTING_ROOM_SELECT,
  },
} as const satisfies Prisma.listingsSelect;

const FACADE_LISTING_SUMMARY_SELECT = {
  id: true,
  apartment_id: true,
  room_number: true,
  rental_mode: true,
  rent: true,
  deposit: true,
  payment_frequency: true,
  listing_status: true,
} as const satisfies Prisma.listingsSelect;

const FACADE_PROPOSAL_LISTING_SELECT = {
  ...FACADE_LISTING_SUMMARY_SELECT,
  title: true,
  apartments: {
    select: {
      landlord_id: true,
      city: true,
      neighborhood: true,
    },
  },
} as const satisfies Prisma.listingsSelect;

const FACADE_LISTING_VIEWING_DETAILS_SELECT = {
  id: true,
  apartment_id: true,
  room_number: true,
  rental_mode: true,
  listing_status: true,
  apartments: {
    select: {
      landlord_id: true,
      city: true,
      neighborhood: true,
      street_address: true,
      floor_number: true,
    },
  },
} as const satisfies Prisma.listingsSelect;

const FACADE_RENTAL_LISTING_SELECT = {
  ...FACADE_LISTING_SUMMARY_SELECT,
  title: true,
  rules: true,
  apartments: {
    select: {
      landlord_id: true,
      city: true,
      neighborhood: true,
    },
  },
} as const satisfies Prisma.listingsSelect;

@Injectable()
export class ListingsRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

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

  async findCreateListingPrecheck(
    apartmentId: bigint,
    roomNumber?: number,
  ): Promise<CreateListingPrecheckRecord | null> {
    const targetRoom = roomNumber ?? null;
    const rows = await this.prisma.$queryRaw<CreateListingPrecheckRecord[]>`
      SELECT
        a.id,
        a.landlord_id,
        EXISTS (
          SELECT 1
          FROM apartment_verifications av
          JOIN verification_requests vr ON vr.id = av.request_id
          WHERE vr.apartment_id = a.id
            AND av.result = 'passed'
        ) AS has_passed_verification,
        CASE
          WHEN ${targetRoom}::int IS NULL THEN true
          ELSE EXISTS (
            SELECT 1
            FROM rooms r
            WHERE r.apartment_id = a.id
              AND r.room_number = ${targetRoom}::int
          )
        END AS room_exists
      FROM apartments a
      WHERE a.id = ${apartmentId}
    `;
    return rows[0] ?? null;
  }

  async hasPassedVerification(apartmentId: bigint): Promise<boolean> {
    const verified = await this.prisma.apartment_verifications.findFirst({
      where: {
        result: 'passed',
        verification_requests: {
          apartment_id: apartmentId,
        },
      },
      select: { request_id: true },
    });
    return verified !== null;
  }

  async createListing(input: CreateListingInput): Promise<ListingRecord> {
    try {
      return await this.prisma.listings.create({
        data: {
          apartment_id: input.apartmentId,
          room_number: input.roomNumber ?? null,
          title: input.title,
          rental_mode: input.rentalMode,
          description: input.description,
          rent: input.rent,
          deposit: input.deposit,
          payment_frequency: input.paymentFrequency,
          rules: input.rules ?? null,
          listing_status: 'published',
          published_at: input.publishedAt,
          paused_at: null,
        },
        select: LISTING_SELECT,
      });
    } catch (error: unknown) {
      mapListingsPersistenceError(error);
    }
  }

  async findListingAccessInfo(
    listingId: bigint,
  ): Promise<ListingAccessRecord | null> {
    return this.prisma.listings.findUnique({
      where: { id: listingId },
      select: LISTING_ACCESS_SELECT,
    });
  }

  async findMyListingsKeyset(
    input: ListMyListingsInput,
  ): Promise<KeysetPageResult<ListingRecord>> {
    const where: Prisma.listingsWhereInput = {
      apartments: { is: { landlord_id: input.landlordId } },
      ...(input.listingStatus !== undefined
        ? { listing_status: input.listingStatus }
        : {}),
      ...(input.rentalMode !== undefined
        ? { rental_mode: input.rentalMode }
        : {}),
      ...(input.apartmentId !== undefined
        ? { apartment_id: input.apartmentId }
        : {}),
      ...(input.cursor ? buildCreatedAtKeysetWhere(input.cursor) : {}),
    };

    const rows = await this.prisma.listings.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: LISTING_SELECT,
    });

    return toCreatedAtKeysetPageResult(rows, input.limit);
  }

  async findPublishedApartmentListingsKeyset(
    input: ListApartmentListingsInput,
  ): Promise<KeysetPageResult<ListingRecord>> {
    const where: Prisma.listingsWhereInput = {
      apartment_id: input.apartmentId,
      listing_status: 'published',
      ...(input.rentalMode !== undefined
        ? { rental_mode: input.rentalMode }
        : {}),
      ...(input.cursor ? buildCreatedAtKeysetWhere(input.cursor) : {}),
    };

    const rows = await this.prisma.listings.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: LISTING_SELECT,
    });

    return toCreatedAtKeysetPageResult(rows, input.limit);
  }

  async findModerationListingsKeyset(
    input: ListModerationListingsInput,
  ): Promise<KeysetPageResult<ListingRecord>> {
    const createdAtFilter: Prisma.DateTimeFilter<'listings'> = {
      ...(input.createdFrom !== undefined ? { gte: input.createdFrom } : {}),
      ...(input.createdTo !== undefined ? { lte: input.createdTo } : {}),
    };

    const where: Prisma.listingsWhereInput = {
      ...(input.listingStatus !== undefined
        ? { listing_status: input.listingStatus }
        : {}),
      ...(input.rentalMode !== undefined
        ? { rental_mode: input.rentalMode }
        : {}),
      ...(input.apartmentId !== undefined
        ? { apartment_id: input.apartmentId }
        : {}),
      ...(input.landlordId !== undefined
        ? { apartments: { is: { landlord_id: input.landlordId } } }
        : {}),
      ...(input.createdFrom !== undefined || input.createdTo !== undefined
        ? { created_at: createdAtFilter }
        : {}),
      ...(input.cursor ? buildCreatedAtKeysetWhere(input.cursor) : {}),
    };

    const rows = await this.prisma.listings.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: LISTING_SELECT,
    });

    return toCreatedAtKeysetPageResult(rows, input.limit);
  }

  async findPublicListingsKeyset(
    input: ListPublicListingsInput,
  ): Promise<
    KeysetPageResult<ListingPublicCatalogRecord, PublishedKeysetCursorInput>
  > {
    const filters: Prisma.listingsWhereInput[] = [
      { listing_status: 'published' },
      { published_at: { not: null } },
    ];

    if (input.city !== undefined || input.neighborhood !== undefined) {
      filters.push({
        apartments: {
          is: {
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
          },
        },
      });
    }

    if (input.rentalMode !== undefined) {
      filters.push({ rental_mode: input.rentalMode });
    }

    if (input.paymentFrequency !== undefined) {
      filters.push({ payment_frequency: input.paymentFrequency });
    }

    if (input.minRent !== undefined || input.maxRent !== undefined) {
      filters.push({
        rent: {
          ...(input.minRent !== undefined ? { gte: input.minRent } : {}),
          ...(input.maxRent !== undefined ? { lte: input.maxRent } : {}),
        },
      });
    }

    if (input.furnished !== undefined) {
      if (input.rentalMode === 'whole') {
        filters.push({ apartments: { is: { furnished: input.furnished } } });
      } else if (input.rentalMode === 'rooms') {
        filters.push({ rooms: { is: { furnished: input.furnished } } });
      } else {
        filters.push({
          OR: [
            {
              rental_mode: 'whole',
              apartments: { is: { furnished: input.furnished } },
            },
            {
              rental_mode: 'rooms',
              rooms: { is: { furnished: input.furnished } },
            },
          ],
        });
      }
    }

    if (input.minBedrooms !== undefined) {
      filters.push({
        apartments: { is: { bedroom_count: { gte: input.minBedrooms } } },
      });
    }

    if (input.minBathrooms !== undefined) {
      filters.push({
        apartments: { is: { bathroom_count: { gte: input.minBathrooms } } },
      });
    }

    if (input.amenityIds !== undefined && input.amenityIds.length > 0) {
      for (const amenityId of input.amenityIds) {
        filters.push({
          apartments: {
            is: {
              apartment_amenities: { some: { amenity_id: amenityId } },
            },
          },
        });
      }
    }

    if (input.hasPrivateBathroom !== undefined) {
      filters.push({
        rental_mode: 'rooms',
        rooms: { is: { has_private_bathroom: input.hasPrivateBathroom } },
      });
    }

    if (input.query !== undefined) {
      filters.push({
        OR: [
          { title: { contains: input.query, mode: 'insensitive' } },
          { description: { contains: input.query, mode: 'insensitive' } },
          {
            apartments: {
              is: { city: { contains: input.query, mode: 'insensitive' } },
            },
          },
          {
            apartments: {
              is: {
                neighborhood: { contains: input.query, mode: 'insensitive' },
              },
            },
          },
        ],
      });
    }

    if (input.cursor) {
      filters.push(buildPublishedAtKeysetWhere(input.cursor));
    }

    const rows = await this.prisma.listings.findMany({
      where: { AND: filters },
      orderBy: [{ published_at: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: LISTING_CATALOG_SELECT,
    });

    return toPublishedAtKeysetPageResult(rows, input.limit);
  }

  async findPublishedListingDetailById(
    listingId: bigint,
  ): Promise<ListingDetailRecord | null> {
    return this.prisma.listings.findFirst({
      where: {
        id: listingId,
        listing_status: 'published',
      },
      select: LISTING_DETAIL_SELECT,
    });
  }

  async findFacadeListingSummaryById(
    listingId: bigint,
  ): Promise<FacadeListingSummaryRecord | null> {
    return this.prisma.listings.findUnique({
      where: { id: listingId },
      select: FACADE_LISTING_SUMMARY_SELECT,
    });
  }

  async findFacadeListingViewingDetailsById(
    listingId: bigint,
  ): Promise<FacadeListingViewingDetailsRecord | null> {
    return this.prisma.listings.findUnique({
      where: { id: listingId },
      select: FACADE_LISTING_VIEWING_DETAILS_SELECT,
    });
  }

  async findFacadeListingViewingDetailsByIds(
    listingIds: readonly bigint[],
  ): Promise<readonly FacadeListingViewingDetailsRecord[]> {
    if (listingIds.length === 0) {
      return [];
    }

    return this.prisma.listings.findMany({
      where: { id: { in: [...listingIds] } },
      select: FACADE_LISTING_VIEWING_DETAILS_SELECT,
    });
  }

  async findFacadeRentalListingById(
    listingId: bigint,
  ): Promise<FacadeRentalListingRecord | null> {
    return this.prisma.listings.findUnique({
      where: { id: listingId },
      select: FACADE_RENTAL_LISTING_SELECT,
    });
  }

  async findFacadeListingsByIds(
    listingIds: readonly bigint[],
  ): Promise<readonly FacadeProposalListingRecord[]> {
    if (listingIds.length === 0) {
      return [];
    }

    return this.prisma.listings.findMany({
      where: { id: { in: [...listingIds] } },
      select: FACADE_PROPOSAL_LISTING_SELECT,
    });
  }

  async updateListing(input: UpdateListingInput): Promise<ListingRecord> {
    try {
      return await this.prisma.listings.update({
        where: { id: input.listingId },
        data: {
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined
            ? { description: input.description }
            : {}),
          ...(input.rent !== undefined ? { rent: input.rent } : {}),
          ...(input.deposit !== undefined ? { deposit: input.deposit } : {}),
          ...(input.paymentFrequency !== undefined
            ? { payment_frequency: input.paymentFrequency }
            : {}),
          ...(input.rules !== undefined ? { rules: input.rules } : {}),
        },
        select: LISTING_SELECT,
      });
    } catch (error: unknown) {
      mapListingsPersistenceError(error);
    }
  }

  async updateListingStatus(
    input: UpdateListingStatusInput,
  ): Promise<ListingRecord> {
    try {
      return await this.prisma.listings.update({
        where: { id: input.listingId },
        data: {
          listing_status: input.listingStatus,
          ...(input.pausedAt !== undefined
            ? { paused_at: input.pausedAt }
            : {}),
        },
        select: LISTING_SELECT,
      });
    } catch (error: unknown) {
      mapListingsPersistenceError(error);
    }
  }

  async deleteListing(listingId: bigint): Promise<void> {
    try {
      await this.prisma.listings.delete({
        where: { id: listingId },
      });
    } catch (error: unknown) {
      mapListingsPersistenceError(error);
    }
  }
}

function buildCreatedAtKeysetWhere(cursor: KeysetCursorInput): {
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

function buildPublishedAtKeysetWhere(cursor: PublishedKeysetCursorInput): {
  readonly OR: [
    { readonly published_at: { readonly lt: Date } },
    { readonly published_at: Date; readonly id: { readonly lt: bigint } },
  ];
} {
  return {
    OR: [
      { published_at: { lt: cursor.afterPublishedAt } },
      {
        published_at: cursor.afterPublishedAt,
        id: { lt: cursor.afterId },
      },
    ],
  };
}

function toCreatedAtKeysetPageResult<
  TRecord extends { readonly created_at: Date; readonly id: bigint },
>(rows: readonly TRecord[], limit: number): KeysetPageResult<TRecord> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const lastItem = items[items.length - 1];

  return {
    items,
    nextCursor:
      hasMore && lastItem
        ? { afterCreatedAt: lastItem.created_at, afterId: lastItem.id }
        : null,
  };
}

function toPublishedAtKeysetPageResult<
  TRecord extends { readonly published_at: Date | null; readonly id: bigint },
>(
  rows: readonly TRecord[],
  limit: number,
): KeysetPageResult<TRecord, PublishedKeysetCursorInput> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const lastItem = items[items.length - 1];

  return {
    items,
    nextCursor:
      hasMore && lastItem && lastItem.published_at !== null
        ? { afterPublishedAt: lastItem.published_at, afterId: lastItem.id }
        : null,
  };
}

function mapListingsPersistenceError(error: unknown): never {
  if (error instanceof DomainError) {
    throw error;
  }

  const dbError = parsePrismaError(error);
  if (!dbError) {
    throw error;
  }

  if (dbError.kind === 'UNIQUE') {
    if (dbError.target.includes('uq_listings_active_whole')) {
      throw DomainError.conflict(
        'LISTING_ALREADY_EXISTS',
        'An active whole-apartment listing already exists for this apartment.',
        { field: 'apartment_id' },
      );
    }
    if (dbError.target.includes('uq_listings_active_room')) {
      throw DomainError.conflict(
        'LISTING_ALREADY_EXISTS',
        'An active listing already exists for this room.',
        { field: 'room_number' },
      );
    }
    throw DomainError.conflict(
      'CONFLICT',
      'A conflicting listing already exists.',
    );
  }

  if (dbError.kind === 'FOREIGN_KEY') {
    if (dbError.target.includes('fk_contracts_rental_application')) {
      throw DomainError.conflict(
        'LISTING_HAS_CONTRACTS',
        'Cannot delete listing while contracts reference it; archive the listing instead.',
      );
    }
    if (dbError.target.includes('fk_listings_room')) {
      throw DomainError.unprocessable(
        'ROOM_NOT_FOUND',
        'Target room does not exist in this apartment.',
        { field: 'room_number' },
      );
    }
    if (dbError.target.includes('fk_listings_apartment')) {
      throw DomainError.notFound('APARTMENT_NOT_FOUND', 'Apartment not found.');
    }
    throw DomainError.notFound(
      'RESOURCE_NOT_FOUND',
      'Referenced record was not found.',
    );
  }

  if (dbError.kind === 'CHECK') {
    throw DomainError.validation(
      'CONSTRAINT_VIOLATION',
      'Input violates database constraints.',
    );
  }

  if (dbError.kind === 'NOT_FOUND') {
    throw DomainError.notFound('LISTING_NOT_FOUND', 'Listing not found.');
  }

  throw error;
}
