import { describe, expect, it } from 'vitest';
import {
  ApartmentIdParamSchema,
  BigIntIdStringSchema,
  CreateListingSchema,
  ListApartmentListingsQuerySchema,
  ListingIdParamSchema,
  ListModerationListingsQuerySchema,
  ListMyListingsQuerySchema,
  ListPublicListingsQuerySchema,
  UpdateListingSchema,
  UpdateListingStatusSchema,
} from './listings.dto.js';

describe('Listings DTO schemas', () => {
  it('validates positive integer ID string params', () => {
    expect(BigIntIdStringSchema.safeParse('42').success).toBe(true);
    expect(BigIntIdStringSchema.safeParse(' 15 ').data).toBe('15');
    expect(BigIntIdStringSchema.safeParse('0').success).toBe(false);
    expect(BigIntIdStringSchema.safeParse('-5').success).toBe(false);
    expect(BigIntIdStringSchema.safeParse('abc').success).toBe(false);

    expect(ListingIdParamSchema.safeParse({ listingId: '9' }).success).toBe(
      true,
    );
    expect(
      ApartmentIdParamSchema.safeParse({ apartmentId: '12' }).success,
    ).toBe(true);
  });

  it('enforces whole vs rooms consistency on CreateListingSchema', () => {
    const validWhole = CreateListingSchema.safeParse({
      apartment_id: '10',
      rental_mode: 'whole',
      title: 'Sunny 2BR in Maadi',
      description: 'Quiet street near metro.',
      rent: 12000,
      deposit: 12000,
    });
    expect(validWhole).toMatchObject({
      success: true,
      data: { payment_frequency: 'monthly' },
    });

    const invalidWholeWithRoom = CreateListingSchema.safeParse({
      apartment_id: '10',
      rental_mode: 'whole',
      room_number: 1,
      title: 'Sunny 2BR in Maadi',
      description: 'Quiet street near metro.',
      rent: 12000,
      deposit: 12000,
    });
    expect(invalidWholeWithRoom.success).toBe(false);

    const invalidRoomWithoutNumber = CreateListingSchema.safeParse({
      apartment_id: '10',
      rental_mode: 'rooms',
      title: 'Private Room in Maadi',
      description: 'Includes shared kitchen.',
      rent: 4500,
      deposit: 4500,
    });
    expect(invalidRoomWithoutNumber.success).toBe(false);

    const validRoom = CreateListingSchema.safeParse({
      apartment_id: '10',
      rental_mode: 'rooms',
      room_number: 2,
      title: 'Private Room in Maadi',
      description: 'Includes shared kitchen.',
      rent: 4500,
      deposit: 4500,
      payment_frequency: 'quarterly',
    });
    expect(validRoom.success).toBe(true);
  });

  it('rejects empty updates and immutable fields on UpdateListingSchema', () => {
    expect(UpdateListingSchema.safeParse({}).success).toBe(false);

    expect(
      UpdateListingSchema.safeParse({
        apartment_id: '10',
        title: 'Updated title',
      }).success,
    ).toBe(false);

    expect(
      UpdateListingSchema.safeParse({
        rental_mode: 'rooms',
        title: 'Updated title',
      }).success,
    ).toBe(false);

    expect(
      UpdateListingSchema.safeParse({
        room_number: 1,
        title: 'Updated title',
      }).success,
    ).toBe(false);

    expect(
      UpdateListingSchema.safeParse({
        rent: 5000,
        rules: null,
      }),
    ).toMatchObject({
      success: true,
      data: { rent: 5000, rules: null },
    });
  });

  it('validates UpdateListingStatusSchema enum values', () => {
    expect(
      UpdateListingStatusSchema.safeParse({ listing_status: 'paused' }).success,
    ).toBe(true);
    expect(
      UpdateListingStatusSchema.safeParse({ listing_status: 'archived' })
        .success,
    ).toBe(true);
    expect(
      UpdateListingStatusSchema.safeParse({ listing_status: 'draft' }).success,
    ).toBe(false);
  });

  it('validates keyset cursor pairs and bounds on listing query DTOs', () => {
    expect(ListMyListingsQuerySchema.safeParse({}).data).toMatchObject({
      limit: 25,
    });
    expect(
      ListMyListingsQuerySchema.safeParse({
        after_created_at: '2026-12-01T10:00:00.000Z',
      }).success,
    ).toBe(false);

    expect(
      ListApartmentListingsQuerySchema.safeParse({
        after_id: '3',
      }).success,
    ).toBe(false);

    expect(
      ListModerationListingsQuerySchema.safeParse({
        created_from: '2026-12-10T00:00:00.000Z',
        created_to: '2026-12-01T00:00:00.000Z',
      }).success,
    ).toBe(false);

    expect(
      ListPublicListingsQuerySchema.safeParse({
        min_rent: '6000',
        max_rent: '4000',
      }).success,
    ).toBe(false);

    expect(
      ListPublicListingsQuerySchema.safeParse({
        after_published_at: '2026-12-01T10:00:00.000Z',
      }).success,
    ).toBe(false);

    const validPublic = ListPublicListingsQuerySchema.safeParse({
      city: 'Cairo',
      furnished: 'true',
      min_rent: '3000',
      max_rent: '7000',
      after_published_at: '2026-12-01T10:00:00.000Z',
      after_id: '42',
      limit: '10',
    });
    expect(validPublic).toMatchObject({
      success: true,
      data: {
        city: 'Cairo',
        furnished: true,
        min_rent: 3000,
        max_rent: 7000,
        after_published_at: '2026-12-01T10:00:00.000Z',
        after_id: '42',
        limit: 10,
      },
    });
  });
});
