import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import { Prisma } from '../../../../../generated/prisma/client.js';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type { ListingsRepository } from '../listings.repository.js';
import { ListingsService } from '../listings.service.js';
import type {
  ListingDetailRecord,
  ListingPublicCatalogRecord,
  ListingRecord,
} from '../listings.types.js';

const LANDLORD: AuthenticatedUser = {
  userId: '10',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'landlord',
  roles: ['landlord'],
};

const OTHER_LANDLORD: AuthenticatedUser = {
  userId: '99',
  sessionId: '22222222-2222-4222-8222-222222222222',
  roleType: 'landlord',
  roles: ['landlord'],
};

const MODERATOR: AuthenticatedUser = {
  userId: '2',
  sessionId: '33333333-3333-4333-8333-333333333333',
  roleType: 'moderator',
  roles: ['moderator'],
};

const ADMIN: AuthenticatedUser = {
  userId: '1',
  sessionId: '44444444-4444-4444-8444-444444444444',
  roleType: 'admin',
  roles: ['admin'],
};

function listingRecord(overrides: Partial<ListingRecord> = {}): ListingRecord {
  const ts = new Date('2026-12-01T10:00:00.000Z');
  return {
    id: 77n,
    apartment_id: 50n,
    room_number: null,
    title: 'Sunny Apartment in Maadi',
    rental_mode: 'whole',
    description: 'Bright 2BR apartment close to metro.',
    rent: new Prisma.Decimal('12000.00'),
    deposit: new Prisma.Decimal('12000.00'),
    payment_frequency: 'monthly',
    rules: 'No smoking indoors',
    listing_status: 'published',
    published_at: ts,
    paused_at: null,
    created_at: ts,
    updated_at: ts,
    ...overrides,
  };
}

function createSut() {
  const repositoryMock = {
    findApartmentAccessInfo: vi.fn(),
    findCreateListingPrecheck: vi.fn(),
    hasPassedVerification: vi.fn(),
    createListing: vi.fn(),
    findListingAccessInfo: vi.fn(),
    findMyListingsKeyset: vi.fn(),
    findPublishedApartmentListingsKeyset: vi.fn(),
    findModerationListingsKeyset: vi.fn(),
    findPublicListingsKeyset: vi.fn(),
    findPublishedListingDetailById: vi.fn(),
    findFacadeListingSummaryById: vi.fn(),
    findFacadeListingViewingDetailsById: vi.fn(),
    findFacadeListingsByIds: vi.fn(),
    updateListing: vi.fn(),
    updateListingStatus: vi.fn(),
    deleteListing: vi.fn(),
  };

  const log = vi.fn();
  const logger = { log } as unknown as Logger;

  const service = new ListingsService(
    repositoryMock as unknown as ListingsRepository,
    logger,
  );

  return { service, repositoryMock, log };
}

describe('ListingsService', () => {
  it('enforces ownership, room existence, and passed verification before creating a listing', async () => {
    const { service, repositoryMock, log } = createSut();

    repositoryMock.findCreateListingPrecheck.mockResolvedValueOnce({
      id: 50n,
      landlord_id: 10n,
      has_passed_verification: true,
      room_exists: true,
    });

    await expect(
      service.createListing(OTHER_LANDLORD, {
        apartment_id: '50',
        rental_mode: 'whole',
        title: 'Test',
        description: 'Desc',
        rent: 5000,
        deposit: 5000,
        payment_frequency: 'monthly',
      }),
    ).rejects.toMatchObject({
      code: 'APARTMENT_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    repositoryMock.findCreateListingPrecheck.mockResolvedValueOnce({
      id: 50n,
      landlord_id: 10n,
      has_passed_verification: true,
      room_exists: false,
    });
    await expect(
      service.createListing(LANDLORD, {
        apartment_id: '50',
        rental_mode: 'rooms',
        room_number: 2,
        title: 'Room 2',
        description: 'Desc',
        rent: 4000,
        deposit: 4000,
        payment_frequency: 'monthly',
      }),
    ).rejects.toMatchObject({
      code: 'ROOM_NOT_FOUND',
      category: 'UNPROCESSABLE',
    });

    repositoryMock.findCreateListingPrecheck.mockResolvedValueOnce({
      id: 50n,
      landlord_id: 10n,
      has_passed_verification: false,
      room_exists: true,
    });
    await expect(
      service.createListing(LANDLORD, {
        apartment_id: '50',
        rental_mode: 'whole',
        title: 'Whole Apt',
        description: 'Desc',
        rent: 12000,
        deposit: 12000,
        payment_frequency: 'monthly',
      }),
    ).rejects.toMatchObject({
      code: 'LISTING_APARTMENT_NOT_VERIFIED',
      category: 'UNPROCESSABLE',
    });

    repositoryMock.findCreateListingPrecheck.mockResolvedValueOnce({
      id: 50n,
      landlord_id: 10n,
      has_passed_verification: true,
      room_exists: true,
    });
    repositoryMock.createListing.mockResolvedValueOnce(listingRecord());

    const created = await service.createListing(LANDLORD, {
      apartment_id: '50',
      rental_mode: 'whole',
      title: 'Sunny Apartment in Maadi',
      description: 'Bright 2BR apartment close to metro.',
      rent: 12000,
      deposit: 12000,
      payment_frequency: 'monthly',
      rules: 'No smoking indoors',
    });

    expect(created).toMatchObject({
      listing_id: '77',
      apartment_id: '50',
      rent: 12000,
      deposit: 12000,
      listing_status: 'published',
    });
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        landlordId: '10',
        listingId: '77',
        apartmentId: '50',
      }),
      'Listing created and published',
    );
  });

  it('rejects edits to archived listings and enforces owner/admin access', async () => {
    const { service, repositoryMock } = createSut();

    repositoryMock.findListingAccessInfo.mockResolvedValue({
      id: 77n,
      apartment_id: 50n,
      room_number: null,
      rental_mode: 'whole',
      listing_status: 'archived',
      published_at: new Date('2026-12-01T10:00:00.000Z'),
      apartments: { id: 50n, landlord_id: 10n },
    });

    await expect(
      service.updateListing(OTHER_LANDLORD, '77', { rent: 9000 }),
    ).rejects.toMatchObject({
      code: 'LISTING_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    await expect(
      service.updateListing(ADMIN, '77', { rent: 9000 }),
    ).rejects.toMatchObject({
      code: 'LISTING_ARCHIVED_IMMUTABLE',
      category: 'UNPROCESSABLE',
    });
  });

  it('enforces listing status transitions and verification re-check on resume', async () => {
    const { service, repositoryMock } = createSut();
    const ts = new Date('2026-12-01T10:00:00.000Z');

    repositoryMock.findListingAccessInfo.mockResolvedValueOnce({
      id: 77n,
      apartment_id: 50n,
      room_number: null,
      rental_mode: 'whole',
      listing_status: 'archived',
      published_at: ts,
      apartments: { id: 50n, landlord_id: 10n },
    });
    await expect(
      service.updateListingStatus(MODERATOR, '77', {
        listing_status: 'published',
      }),
    ).rejects.toMatchObject({
      code: 'LISTING_ARCHIVED_TERMINAL',
      category: 'UNPROCESSABLE',
    });

    repositoryMock.findListingAccessInfo.mockResolvedValueOnce({
      id: 77n,
      apartment_id: 50n,
      room_number: null,
      rental_mode: 'whole',
      listing_status: 'paused',
      published_at: ts,
      apartments: { id: 50n, landlord_id: 10n },
    });
    repositoryMock.hasPassedVerification.mockResolvedValueOnce(false);
    await expect(
      service.updateListingStatus(LANDLORD, '77', {
        listing_status: 'published',
      }),
    ).rejects.toMatchObject({
      code: 'LISTING_APARTMENT_NOT_VERIFIED',
      category: 'UNPROCESSABLE',
    });

    repositoryMock.findListingAccessInfo.mockResolvedValueOnce({
      id: 77n,
      apartment_id: 50n,
      room_number: null,
      rental_mode: 'whole',
      listing_status: 'paused',
      published_at: ts,
      apartments: { id: 50n, landlord_id: 10n },
    });
    repositoryMock.hasPassedVerification.mockResolvedValueOnce(true);
    repositoryMock.updateListingStatus.mockResolvedValueOnce(listingRecord());

    const resumed = await service.updateListingStatus(MODERATOR, '77', {
      listing_status: 'published',
    });
    expect(repositoryMock.updateListingStatus).toHaveBeenCalledWith({
      listingId: 77n,
      listingStatus: 'published',
      pausedAt: null,
    });
    expect(resumed.listing_status).toBe('published');
  });

  it('reads public listing detail without private landlord contact fields', async () => {
    const { service, repositoryMock } = createSut();
    const ts = new Date('2026-12-01T10:00:00.000Z');

    const catalogRow: ListingPublicCatalogRecord = {
      ...listingRecord(),
      apartments: {
        id: 50n,
        neighborhood: 'Maadi',
        city: 'Cairo',
        floor_number: 3,
        total_area_m2: new Prisma.Decimal('120.00'),
        bedroom_count: 2,
        bathroom_count: 1,
        furnished: true,
        rating: new Prisma.Decimal('4.75'),
        apartment_photos: [
          {
            id: 5n,
            apartment_id: 50n,
            photo_url: 'https://cdn.example/1.webp',
            caption: 'Living room',
            display_order: 0,
            created_at: ts,
            updated_at: ts,
          },
        ],
      },
      rooms: null,
    };

    repositoryMock.findPublishedListingDetailById.mockResolvedValueOnce(null);
    await expect(service.getPublicListingById('77')).rejects.toMatchObject({
      code: 'LISTING_NOT_FOUND',
      category: 'NOT_FOUND',
    });

    const detailRow: ListingDetailRecord = {
      ...catalogRow,
      apartments: {
        ...catalogRow.apartments,
        street_address: '12 Nile St',
        latitude: new Prisma.Decimal('29.96000000'),
        longitude: new Prisma.Decimal('31.25000000'),
        apartment_amenities: [
          {
            amenity_id: 3n,
            quantity: 1,
            amenities: { id: 3n, name: 'Wi-Fi', category: 'connectivity' },
          },
        ],
      },
    };
    repositoryMock.findPublishedListingDetailById.mockResolvedValueOnce(
      detailRow,
    );

    const detail = await service.getPublicListingById('77');
    expect(detail.apartment.amenities).toEqual([
      {
        amenity_id: '3',
        name: 'Wi-Fi',
        category: 'connectivity',
        quantity: 1,
      },
    ]);
    expect(detail.apartment).not.toHaveProperty('landlord_id');
  });

  it('checks apartment existence for public apartment listings and role for moderation queue', async () => {
    const { service, repositoryMock } = createSut();

    repositoryMock.findApartmentAccessInfo.mockResolvedValueOnce(null);
    await expect(
      service.listApartmentListings('50', { limit: 20 }),
    ).rejects.toMatchObject({
      code: 'APARTMENT_NOT_FOUND',
      category: 'NOT_FOUND',
    });

    await expect(
      service.listModerationListings(LANDLORD, { limit: 20 }),
    ).rejects.toMatchObject({
      code: 'INSUFFICIENT_ROLE',
      category: 'FORBIDDEN',
    });

    repositoryMock.findModerationListingsKeyset.mockResolvedValueOnce({
      items: [listingRecord({ listing_status: 'paused' })],
      nextCursor: null,
    });
    const modPage = await service.listModerationListings(MODERATOR, {
      listing_status: 'paused',
      limit: 20,
    });
    expect(modPage.items).toHaveLength(1);
    expect(modPage.has_more).toBe(false);
    expect(modPage.items[0]?.listing_status).toBe('paused');
  });

  it('deletes listing and provides PropertiesFacade summaries', async () => {
    const { service, repositoryMock } = createSut();

    repositoryMock.findListingAccessInfo.mockResolvedValueOnce({
      id: 77n,
      apartment_id: 50n,
      room_number: null,
      rental_mode: 'whole',
      listing_status: 'published',
      published_at: new Date('2026-12-01T10:00:00.000Z'),
      apartments: { id: 50n, landlord_id: 10n },
    });
    await service.deleteListing(LANDLORD, '77');
    expect(repositoryMock.deleteListing).toHaveBeenCalledWith(77n);

    repositoryMock.findFacadeListingSummaryById.mockResolvedValueOnce({
      id: 77n,
      apartment_id: 50n,
      room_number: null,
      rental_mode: 'whole',
      rent: new Prisma.Decimal('12000.00'),
      deposit: new Prisma.Decimal('12000.00'),
      payment_frequency: 'monthly',
      listing_status: 'published',
    });
    await expect(
      service.getPublicListingSummaryForFacade('77'),
    ).resolves.toEqual({
      listingId: '77',
      apartmentId: '50',
      roomNumber: null,
      rentalMode: 'whole',
      rent: 12000,
      deposit: 12000,
      paymentFrequency: 'monthly',
      listingStatus: 'published',
    });

    repositoryMock.findFacadeListingViewingDetailsById.mockResolvedValueOnce(
      null,
    );
    await expect(
      service.getListingViewingDetailsForFacade('999'),
    ).resolves.toBeNull();

    repositoryMock.findPublicListingsKeyset.mockResolvedValueOnce({
      items: [
        {
          ...listingRecord(),
          apartments: {
            id: 50n,
            neighborhood: 'Maadi',
            city: 'Cairo',
            floor_number: 3,
            total_area_m2: new Prisma.Decimal('110.00'),
            bedroom_count: 2,
            bathroom_count: 1,
            furnished: true,
            rating: null,
            apartment_photos: [],
          },
          rooms: null,
        } satisfies ListingPublicCatalogRecord,
      ],
      nextCursor: null,
    });

    const facadeSearch = await service.searchPublicListingsForFacade({
      city: 'Cairo',
      amenityIds: ['5'],
      limit: 20,
    });
    expect(repositoryMock.findPublicListingsKeyset).toHaveBeenCalledWith(
      expect.objectContaining({
        city: 'Cairo',
        amenityIds: [5n],
        limit: 20,
      }),
    );
    expect(facadeSearch.items[0]).toMatchObject({
      listingId: '77',
      apartment: { city: 'Cairo', neighborhood: 'Maadi' },
    });

    repositoryMock.findFacadeListingsByIds.mockResolvedValueOnce([
      {
        id: 77n,
        apartment_id: 50n,
        room_number: null,
        title: 'Sunny Apartment in Maadi',
        rental_mode: 'whole',
        rent: new Prisma.Decimal('12000.00'),
        deposit: new Prisma.Decimal('12000.00'),
        payment_frequency: 'monthly',
        listing_status: 'published',
        apartments: { landlord_id: 10n, city: 'Cairo', neighborhood: 'Maadi' },
      },
    ]);
    const listingsMap = await service.getPublicListingsByIdsForFacade([
      '77',
      '77',
    ]);
    expect(repositoryMock.findFacadeListingsByIds).toHaveBeenCalledWith([77n]);
    expect(listingsMap.get('77')).toMatchObject({
      listingId: '77',
      landlordId: '10',
      title: 'Sunny Apartment in Maadi',
      city: 'Cairo',
    });
  });

  it('forwards rating filters, sort params, and zero/null afterRating cursors in searchPublicListingsForFacade', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.findPublicListingsKeyset.mockResolvedValueOnce({
      items: [],
      nextCursor: {
        afterPublishedAt: new Date('2026-12-01T10:00:00.000Z'),
        afterId: 77n,
        afterRating: 0,
      },
    });

    const page = await service.searchPublicListingsForFacade({
      minRating: 0,
      maxRating: 4.5,
      sortBy: 'rating',
      sortDir: 'asc',
      afterRating: 0,
      afterPublishedAt: '2026-12-02T10:00:00.000Z',
      afterId: '88',
      limit: 1,
    });

    expect(repositoryMock.findPublicListingsKeyset).toHaveBeenCalledWith(
      expect.objectContaining({
        minRating: 0,
        maxRating: 4.5,
        sortBy: 'rating',
        sortDir: 'asc',
        cursor: {
          afterPublishedAt: new Date('2026-12-02T10:00:00.000Z'),
          afterId: 88n,
          afterRating: 0,
        },
        limit: 1,
      }),
    );
    expect(page.nextCursor).toEqual({
      afterPublishedAt: '2026-12-01T10:00:00.000Z',
      afterId: '77',
      afterRating: 0,
    });

    repositoryMock.findPublicListingsKeyset.mockResolvedValueOnce({
      items: [],
      nextCursor: {
        afterPublishedAt: new Date('2026-12-01T10:00:00.000Z'),
        afterId: 77n,
        afterRating: null,
      },
    });

    const nullPage = await service.searchPublicListingsForFacade({
      sortBy: 'rating',
      afterRating: null,
      afterPublishedAt: '2026-12-02T10:00:00.000Z',
      afterId: '88',
      limit: 1,
    });

    expect(repositoryMock.findPublicListingsKeyset).toHaveBeenLastCalledWith(
      expect.objectContaining({
        sortBy: 'rating',
        cursor: {
          afterPublishedAt: new Date('2026-12-02T10:00:00.000Z'),
          afterId: 88n,
          afterRating: null,
        },
      }),
    );
    expect(nullPage.nextCursor).toEqual({
      afterPublishedAt: '2026-12-01T10:00:00.000Z',
      afterId: '77',
      afterRating: null,
    });
  });
});
