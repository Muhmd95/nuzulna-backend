import { describe, expect, it, vi } from 'vitest';
import type { PropertiesFacade } from '../../../../properties/properties.facade.js';
import { SearchRepository } from '../search.repository.js';

describe('SearchRepository', () => {
  it('delegates listing search to PropertiesFacade and omits undefined optional filters', async () => {
    const propertiesFacadeMock = {
      searchPublicListingsKeyset: vi.fn(),
    };
    const repository = new SearchRepository(
      propertiesFacadeMock as unknown as PropertiesFacade,
    );

    const page = { items: [], nextCursor: null };
    propertiesFacadeMock.searchPublicListingsKeyset.mockResolvedValue(page);

    await expect(
      repository.searchPublicListingsKeyset({
        city: 'Cairo',
        rentalMode: 'rooms',
        amenityIds: ['1', '2'],
        hasPrivateBathroom: true,
        minBedrooms: 2,
        query: 'metro',
        limit: 20,
      }),
    ).resolves.toEqual(page);

    expect(
      propertiesFacadeMock.searchPublicListingsKeyset,
    ).toHaveBeenCalledWith({
      city: 'Cairo',
      rentalMode: 'rooms',
      amenityIds: ['1', '2'],
      hasPrivateBathroom: true,
      minBedrooms: 2,
      query: 'metro',
      limit: 20,
    });
  });

  it('forwards rating filters, sort params, and zero/null afterRating cursors', async () => {
    const propertiesFacadeMock = {
      searchPublicListingsKeyset: vi
        .fn()
        .mockResolvedValue({ items: [], nextCursor: null }),
    };
    const repository = new SearchRepository(
      propertiesFacadeMock as unknown as PropertiesFacade,
    );

    await repository.searchPublicListingsKeyset({
      minRating: 0,
      maxRating: 5,
      sortBy: 'rating',
      sortDir: 'desc',
      afterRating: null,
      afterPublishedAt: '2026-12-01T10:00:00.000Z',
      afterId: '10',
      limit: 5,
    });

    expect(
      propertiesFacadeMock.searchPublicListingsKeyset,
    ).toHaveBeenCalledWith({
      minRating: 0,
      maxRating: 5,
      sortBy: 'rating',
      sortDir: 'desc',
      afterRating: null,
      afterPublishedAt: '2026-12-01T10:00:00.000Z',
      afterId: '10',
      limit: 5,
    });
  });
});
