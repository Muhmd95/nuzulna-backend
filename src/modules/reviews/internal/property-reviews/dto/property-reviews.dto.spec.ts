import { describe, expect, it } from 'vitest';
import {
  CreatePropertyReviewSchema,
  ListApartmentPropertyReviewsQuerySchema,
  ListModerationPropertyReviewsQuerySchema,
  ListMyPropertyReviewsQuerySchema,
  ListPropertyReviewsResponseSchema,
  PropertyApartmentIdParamSchema,
  PropertyRatingSummaryResponseSchema,
  PropertyReviewIdParamSchema,
  PropertyReviewResponseSchema,
  UpdatePropertyReviewSchema,
} from './property-reviews.dto.js';

describe('PropertyReviews DTO schemas', () => {
  it('validates route parameter schemas', () => {
    expect(
      PropertyReviewIdParamSchema.safeParse({ reviewId: ' 12 ' }),
    ).toMatchObject({
      success: true,
      data: { reviewId: '12' },
    });
    expect(
      PropertyReviewIdParamSchema.safeParse({ reviewId: '0' }).success,
    ).toBe(false);
    expect(
      PropertyReviewIdParamSchema.safeParse({ reviewId: 'abc' }).success,
    ).toBe(false);

    expect(
      PropertyApartmentIdParamSchema.safeParse({ apartmentId: '42' }),
    ).toMatchObject({
      success: true,
      data: { apartmentId: '42' },
    });
    expect(
      PropertyApartmentIdParamSchema.safeParse({ apartmentId: '-5' }).success,
    ).toBe(false);
  });

  it('validates CreatePropertyReviewSchema with required 1..5 sub-ratings and optional trimmed comment', () => {
    const valid = CreatePropertyReviewSchema.safeParse({
      contract_id: ' 101 ',
      condition_rating: 5,
      accuracy_rating: 4,
      cleanliness_rating: 5,
      noise_rating: 4,
      comment: '  Bright and quiet apartment.  ',
    });
    expect(valid).toMatchObject({
      success: true,
      data: {
        contract_id: '101',
        condition_rating: 5,
        accuracy_rating: 4,
        cleanliness_rating: 5,
        noise_rating: 4,
        comment: 'Bright and quiet apartment.',
      },
    });

    expect(
      CreatePropertyReviewSchema.safeParse({
        contract_id: '101',
        condition_rating: 5,
        accuracy_rating: 4,
        cleanliness_rating: 5,
      }).success,
    ).toBe(false);

    expect(
      CreatePropertyReviewSchema.safeParse({
        contract_id: '101',
        condition_rating: 6,
        accuracy_rating: 4,
        cleanliness_rating: 5,
        noise_rating: 4,
      }).success,
    ).toBe(false);

    expect(
      CreatePropertyReviewSchema.safeParse({
        contract_id: '101',
        condition_rating: 4.5,
        accuracy_rating: 4,
        cleanliness_rating: 5,
        noise_rating: 4,
      }).success,
    ).toBe(false);

    expect(
      CreatePropertyReviewSchema.safeParse({
        contract_id: '101',
        condition_rating: 4,
        accuracy_rating: 4,
        cleanliness_rating: 5,
        noise_rating: 4,
        comment: '   ',
      }).success,
    ).toBe(false);
  });

  it('validates UpdatePropertyReviewSchema partial updates, nullable comment, and empty/unknown rejection', () => {
    expect(UpdatePropertyReviewSchema.safeParse({}).success).toBe(false);
    expect(
      UpdatePropertyReviewSchema.safeParse({ comment: undefined }).success,
    ).toBe(false);
    expect(UpdatePropertyReviewSchema.safeParse({ rating: 5 }).success).toBe(
      false,
    );

    expect(
      UpdatePropertyReviewSchema.safeParse({ comment: null }),
    ).toMatchObject({
      success: true,
      data: { comment: null },
    });

    expect(
      UpdatePropertyReviewSchema.safeParse({
        condition_rating: 3,
        comment: '  Updated comment  ',
      }),
    ).toMatchObject({
      success: true,
      data: {
        condition_rating: 3,
        comment: 'Updated comment',
      },
    });
  });

  it('validates keyset query schemas, cursor pairing, and moderation rating bounds', () => {
    expect(ListApartmentPropertyReviewsQuerySchema.safeParse({})).toMatchObject(
      {
        success: true,
        data: { limit: 20 },
      },
    );

    expect(
      ListApartmentPropertyReviewsQuerySchema.safeParse({
        after_created_at: '2026-12-10T00:00:00.000Z',
      }).success,
    ).toBe(false);

    expect(
      ListMyPropertyReviewsQuerySchema.safeParse({
        apartment_id: '42',
        after_created_at: '2026-12-10T00:00:00.000Z',
        after_review_id: '12',
        limit: '10',
      }),
    ).toMatchObject({
      success: true,
      data: {
        apartment_id: '42',
        after_created_at: '2026-12-10T00:00:00.000Z',
        after_review_id: '12',
        limit: 10,
      },
    });

    expect(
      ListModerationPropertyReviewsQuerySchema.safeParse({
        min_rating: '4.5',
        max_rating: '3.0',
      }).success,
    ).toBe(false);

    expect(
      ListModerationPropertyReviewsQuerySchema.safeParse({
        apartment_id: '42',
        reviewer_user_id: '9',
        contract_id: '101',
        min_rating: '3.5',
        max_rating: '5',
        limit: '50',
      }),
    ).toMatchObject({
      success: true,
      data: {
        apartment_id: '42',
        reviewer_user_id: '9',
        contract_id: '101',
        min_rating: 3.5,
        max_rating: 5,
        limit: 50,
      },
    });

    expect(
      ListModerationPropertyReviewsQuerySchema.safeParse({
        limit: '51',
      }).success,
    ).toBe(false);
  });

  it('validates response schemas', () => {
    const review = {
      review_id: '1',
      contract_id: '101',
      apartment_id: '42',
      listing_id: '77',
      rating: 4.5,
      comment: 'Great stay',
      condition_rating: 5,
      accuracy_rating: 4,
      cleanliness_rating: 5,
      noise_rating: 4,
      author: {
        user_id: '9',
        display_name: 'Nour',
        profile_picture_url: null,
      },
      created_at: '2026-12-17T00:00:00.000Z',
      updated_at: '2026-12-17T00:00:00.000Z',
    };

    expect(PropertyReviewResponseSchema.safeParse(review).success).toBe(true);
    expect(
      ListPropertyReviewsResponseSchema.safeParse({
        items: [review],
        next_cursor: null,
        has_more: false,
      }).success,
    ).toBe(true);

    expect(
      PropertyRatingSummaryResponseSchema.safeParse({
        apartment_id: '42',
        average_rating: 4.5,
        review_count: 2,
        averages: {
          condition: 5,
          accuracy: 4,
          cleanliness: 5,
          noise: 4,
        },
      }).success,
    ).toBe(true);
  });
});
