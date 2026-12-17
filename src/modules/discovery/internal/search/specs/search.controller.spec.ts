import { describe, expect, it, vi } from 'vitest';
import type { SearchListingsQueryDto } from '../dto/search.dto.js';
import { SearchController } from '../search.controller.js';
import type { SearchService } from '../search.service.js';

describe('SearchController', () => {
  it('delegates GET /discovery/search to SearchService', async () => {
    const serviceMock = {
      searchListings: vi.fn(),
    };
    const controller = new SearchController(
      serviceMock as unknown as SearchService,
    );

    const query = {
      city: 'Cairo',
      amenity_ids: ['1', '2'],
      limit: 20,
    } as SearchListingsQueryDto;
    const response = { items: [], next_cursor: null, has_more: false };
    serviceMock.searchListings.mockResolvedValue(response);

    await expect(controller.searchListings(query)).resolves.toBe(response);
    expect(serviceMock.searchListings).toHaveBeenCalledWith(query);
  });
});
