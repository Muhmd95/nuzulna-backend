import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import type { PublicListingCatalogItem } from '../../../../properties/public/properties.types.js';
import type { SearchRepository } from '../search.repository.js';
import { SearchService } from '../search.service.js';

function catalogItem(
  overrides: Partial<PublicListingCatalogItem> = {},
): PublicListingCatalogItem {
  const ts = '2026-12-01T10:00:00.000Z';
  return {
    listingId: '77',
    apartmentId: '50',
    roomNumber: null,
    title: 'Sunny Apartment in Maadi',
    rentalMode: 'whole',
    description: 'Bright 2BR apartment close to metro.',
    rent: 12000,
    deposit: 12000,
    paymentFrequency: 'monthly',
    rules: 'No smoking indoors',
    listingStatus: 'published',
    publishedAt: ts,
    pausedAt: null,
    createdAt: ts,
    updatedAt: ts,
    apartment: {
      apartmentId: '50',
      neighborhood: 'Maadi',
      city: 'Cairo',
      floorNumber: 3,
      totalAreaM2: 110,
      bedroomCount: 2,
      bathroomCount: 1,
      furnished: true,
      rating: 4.7,
      photos: [
        {
          photoId: '1',
          apartmentId: '50',
          photoUrl: 'https://cdn.example.com/1.jpg',
          caption: 'Living room',
          displayOrder: 0,
          createdAt: ts,
          updatedAt: ts,
        },
      ],
    },
    room: null,
    ...overrides,
  };
}

function createSut() {
  const repositoryMock = {
    searchPublicListingsKeyset: vi.fn(),
  };
  const log = vi.fn();
  const logger = { log } as unknown as Logger;

  const service = new SearchService(
    repositoryMock as unknown as SearchRepository,
    logger,
  );

  return { service, repositoryMock, log };
}

describe('SearchService', () => {
  it('maps query filters, delegates search, and formats catalog items and cursor', async () => {
    const { service, repositoryMock, log } = createSut();

    repositoryMock.searchPublicListingsKeyset.mockResolvedValue({
      items: [
        catalogItem({
          listingId: '88',
          roomNumber: 2,
          rentalMode: 'rooms',
          room: {
            apartmentId: '50',
            roomNumber: 2,
            capacity: 1,
            areaM2: 18,
            hasPrivateBathroom: true,
            furnished: true,
            description: 'Corner bedroom',
            createdAt: '2026-12-01T10:00:00.000Z',
            updatedAt: '2026-12-01T10:00:00.000Z',
          },
        }),
      ],
      nextCursor: {
        afterPublishedAt: '2026-12-01T10:00:00.000Z',
        afterId: '88',
      },
    });

    const result = await service.searchListings({
      city: 'Cairo',
      rental_mode: 'rooms',
      amenity_ids: ['1', '2'],
      has_private_bathroom: true,
      min_bedrooms: 2,
      q: 'metro',
      limit: 1,
    });

    expect(repositoryMock.searchPublicListingsKeyset).toHaveBeenCalledWith({
      city: 'Cairo',
      rentalMode: 'rooms',
      amenityIds: ['1', '2'],
      hasPrivateBathroom: true,
      minBedrooms: 2,
      query: 'metro',
      limit: 1,
    });

    expect(result).toMatchObject({
      items: [
        {
          listing_id: '88',
          rental_mode: 'rooms',
          room_number: 2,
          apartment: {
            apartment_id: '50',
            city: 'Cairo',
            photos: [{ photo_id: '1' }],
          },
          room: {
            room_number: 2,
            has_private_bathroom: true,
          },
        },
      ],
      next_cursor: {
        after_published_at: '2026-12-01T10:00:00.000Z',
        after_id: '88',
      },
      has_more: true,
    });
    expect(log).toHaveBeenCalledWith(
      { returnedCount: 1, hasMore: true },
      'Searched published listings',
    );
  });

  it('returns null next_cursor when there are no more items', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.searchPublicListingsKeyset.mockResolvedValue({
      items: [catalogItem()],
      nextCursor: null,
    });

    const result = await service.searchListings({ limit: 20 });

    expect(repositoryMock.searchPublicListingsKeyset).toHaveBeenCalledWith({
      limit: 20,
    });
    expect(result.next_cursor).toBeNull();
    expect(result.has_more).toBe(false);
    expect(result.items[0]?.room).toBeNull();
  });

  it('forwards rating filters, sort params, and zero/null after_rating cursor values', async () => {
    const { service, repositoryMock } = createSut();

    repositoryMock.searchPublicListingsKeyset.mockResolvedValueOnce({
      items: [catalogItem()],
      nextCursor: {
        afterPublishedAt: '2026-12-01T10:00:00.000Z',
        afterId: '77',
        afterRating: 0,
      },
    });

    const zeroCursorRes = await service.searchListings({
      min_rating: 0,
      max_rating: 4.8,
      sort_by: 'rating',
      sort_dir: 'asc',
      after_rating: 0,
      after_published_at: '2026-12-02T10:00:00.000Z',
      after_id: '99',
      limit: 1,
    });

    expect(repositoryMock.searchPublicListingsKeyset).toHaveBeenCalledWith({
      minRating: 0,
      maxRating: 4.8,
      sortBy: 'rating',
      sortDir: 'asc',
      afterRating: 0,
      afterPublishedAt: '2026-12-02T10:00:00.000Z',
      afterId: '99',
      limit: 1,
    });
    expect(zeroCursorRes.next_cursor).toEqual({
      after_published_at: '2026-12-01T10:00:00.000Z',
      after_id: '77',
      after_rating: 0,
    });

    repositoryMock.searchPublicListingsKeyset.mockResolvedValueOnce({
      items: [catalogItem()],
      nextCursor: {
        afterPublishedAt: '2026-12-01T10:00:00.000Z',
        afterId: '77',
        afterRating: null,
      },
    });

    const nullCursorRes = await service.searchListings({
      sort_by: 'rating',
      after_rating: null,
      after_published_at: '2026-12-02T10:00:00.000Z',
      after_id: '99',
      limit: 1,
    });

    expect(repositoryMock.searchPublicListingsKeyset).toHaveBeenLastCalledWith({
      sortBy: 'rating',
      afterRating: null,
      afterPublishedAt: '2026-12-02T10:00:00.000Z',
      afterId: '99',
      limit: 1,
    });
    expect(nullCursorRes.next_cursor).toEqual({
      after_published_at: '2026-12-01T10:00:00.000Z',
      after_id: '77',
      after_rating: null,
    });
  });
});
