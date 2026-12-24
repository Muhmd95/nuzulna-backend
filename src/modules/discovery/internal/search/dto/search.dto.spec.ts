import { describe, expect, it } from 'vitest';
import {
  SearchListingsQuerySchema,
  SearchListingsResponseSchema,
} from './search.dto.js';

describe('Search DTO schemas', () => {
  it('applies defaults and parses filters including comma-separated and repeated amenity_ids', () => {
    expect(SearchListingsQuerySchema.safeParse({})).toMatchObject({
      success: true,
      data: { limit: 20 },
    });

    const commaAmenities = SearchListingsQuerySchema.safeParse({
      city: ' Cairo ',
      neighborhood: ' Maadi ',
      rental_mode: 'rooms',
      payment_frequency: 'monthly',
      min_rent: '3000',
      max_rent: '7000',
      furnished: 'true',
      amenity_ids: ' 1 , 2 , 1 ',
      has_private_bathroom: 'true',
      min_bedrooms: '2',
      min_bathrooms: '1',
      q: ' metro ',
      after_published_at: '2026-12-01T10:00:00.000Z',
      after_id: ' 77 ',
      limit: '15',
    });

    expect(commaAmenities).toMatchObject({
      success: true,
      data: {
        city: 'Cairo',
        neighborhood: 'Maadi',
        rental_mode: 'rooms',
        payment_frequency: 'monthly',
        min_rent: 3000,
        max_rent: 7000,
        furnished: true,
        amenity_ids: ['1', '2'],
        has_private_bathroom: true,
        min_bedrooms: 2,
        min_bathrooms: 1,
        q: 'metro',
        after_published_at: '2026-12-01T10:00:00.000Z',
        after_id: '77',
        limit: 15,
      },
    });

    const repeatedAmenities = SearchListingsQuerySchema.safeParse({
      amenity_ids: ['3', '4,5'],
    });
    expect(repeatedAmenities).toMatchObject({
      success: true,
      data: { amenity_ids: ['3', '4', '5'] },
    });
  });

  it('rejects invalid rent ranges, partial cursors, invalid amenity IDs, and out-of-range limits', () => {
    expect(
      SearchListingsQuerySchema.safeParse({
        min_rent: '8000',
        max_rent: '5000',
      }).success,
    ).toBe(false);

    expect(
      SearchListingsQuerySchema.safeParse({
        after_published_at: '2026-12-01T10:00:00.000Z',
      }).success,
    ).toBe(false);

    expect(
      SearchListingsQuerySchema.safeParse({
        after_id: '77',
      }).success,
    ).toBe(false);

    expect(
      SearchListingsQuerySchema.safeParse({
        amenity_ids: '1,0',
      }).success,
    ).toBe(false);

    expect(
      SearchListingsQuerySchema.safeParse({
        amenity_ids: '',
      }).success,
    ).toBe(false);

    expect(SearchListingsQuerySchema.safeParse({ limit: '51' }).success).toBe(
      false,
    );
    expect(
      SearchListingsQuerySchema.safeParse({ min_bedrooms: '-1' }).success,
    ).toBe(false);
    expect(SearchListingsQuerySchema.safeParse({ q: '   ' }).success).toBe(
      false,
    );
  });

  it('validates SearchListingsResponseSchema structure', () => {
    const valid = SearchListingsResponseSchema.safeParse({
      items: [
        {
          listing_id: '77',
          apartment_id: '50',
          room_number: null,
          title: 'Sunny Apartment in Maadi',
          rental_mode: 'whole',
          description: 'Bright 2BR apartment close to metro.',
          rent: 12000,
          deposit: 12000,
          payment_frequency: 'monthly',
          rules: null,
          listing_status: 'published',
          published_at: '2026-12-01T10:00:00.000Z',
          paused_at: null,
          created_at: '2026-12-01T10:00:00.000Z',
          updated_at: '2026-12-01T10:00:00.000Z',
          apartment: {
            apartment_id: '50',
            neighborhood: 'Maadi',
            city: 'Cairo',
            floor_number: 3,
            total_area_m2: 110,
            bedroom_count: 2,
            bathroom_count: 1,
            furnished: true,
            rating: 4.7,
            photos: [],
          },
          room: null,
        },
      ],
      next_cursor: null,
      has_more: false,
    });

    expect(valid.success).toBe(true);
  });

  it('accepts valid rating filters, sort options, and numeric or null after_rating cursors', () => {
    const parsedZero = SearchListingsQuerySchema.parse({
      min_rating: '0',
      max_rating: '5',
      sort_by: 'rating',
      sort_dir: 'asc',
      after_rating: '0',
      after_published_at: '2026-12-01T10:00:00.000Z',
      after_id: '10',
    });
    expect(parsedZero).toMatchObject({
      min_rating: 0,
      max_rating: 5,
      sort_by: 'rating',
      sort_dir: 'asc',
      after_rating: 0,
      after_published_at: '2026-12-01T10:00:00.000Z',
      after_id: '10',
    });

    const parsedDecimal = SearchListingsQuerySchema.parse({
      min_rating: '4.5',
      sort_by: 'rating',
      sort_dir: 'desc',
      after_rating: '4.5',
      after_published_at: '2026-12-01T10:00:00.000Z',
      after_id: '12',
    });
    expect(parsedDecimal.after_rating).toBe(4.5);

    const parsedNull = SearchListingsQuerySchema.parse({
      sort_by: 'rating',
      after_rating: 'null',
      after_published_at: '2026-12-01T10:00:00.000Z',
      after_id: '13',
    });
    expect(parsedNull.after_rating).toBeNull();
  });

  it('rejects invalid rating bounds, malformed after_rating, and invalid cursor pairing', () => {
    expect(
      SearchListingsQuerySchema.safeParse({
        min_rating: '4.5',
        max_rating: '3',
      }).success,
    ).toBe(false);
    expect(
      SearchListingsQuerySchema.safeParse({ min_rating: '-0.1' }).success,
    ).toBe(false);
    expect(
      SearchListingsQuerySchema.safeParse({ max_rating: '5.1' }).success,
    ).toBe(false);
    expect(
      SearchListingsQuerySchema.safeParse({
        sort_by: 'rating',
        after_rating: '',
        after_published_at: '2026-12-01T10:00:00.000Z',
        after_id: '10',
      }).success,
    ).toBe(false);
    expect(
      SearchListingsQuerySchema.safeParse({
        sort_by: 'rating',
        after_rating: '6',
        after_published_at: '2026-12-01T10:00:00.000Z',
        after_id: '10',
      }).success,
    ).toBe(false);
    expect(
      SearchListingsQuerySchema.safeParse({
        sort_by: 'rating',
        after_published_at: '2026-12-01T10:00:00.000Z',
        after_id: '10',
      }).success,
    ).toBe(false);
    expect(
      SearchListingsQuerySchema.safeParse({
        sort_by: 'rating',
        after_rating: '4.2',
      }).success,
    ).toBe(false);
    expect(
      SearchListingsQuerySchema.safeParse({
        after_rating: '4.2',
        after_published_at: '2026-12-01T10:00:00.000Z',
        after_id: '10',
      }).success,
    ).toBe(false);
    expect(
      SearchListingsQuerySchema.safeParse({
        sort_by: 'published_at',
        after_rating: '4.2',
        after_published_at: '2026-12-01T10:00:00.000Z',
        after_id: '10',
      }).success,
    ).toBe(false);
  });
});
