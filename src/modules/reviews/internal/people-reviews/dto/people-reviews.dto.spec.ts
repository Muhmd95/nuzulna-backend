import { describe, expect, it } from 'vitest';
import {
  CreatePersonReviewSchema,
  ListModerationPersonReviewsQuerySchema,
  ListMyPersonReviewsQuerySchema,
  ListPersonReviewsResponseSchema,
  ListUserPersonReviewsQuerySchema,
  ReviewedUserIdParamSchema,
  ReviewIdParamSchema,
  UpdatePersonReviewSchema,
  UserRatingSummaryResponseSchema,
} from './people-reviews.dto.js';

describe('PeopleReviews DTO schemas', () => {
  it('validates route param ID schemas', () => {
    expect(ReviewIdParamSchema.safeParse({ reviewId: ' 42 ' })).toMatchObject({
      success: true,
      data: { reviewId: '42' },
    });
    expect(ReviewIdParamSchema.safeParse({ reviewId: '0' }).success).toBe(
      false,
    );
    expect(ReviewIdParamSchema.safeParse({ reviewId: 'abc' }).success).toBe(
      false,
    );

    expect(ReviewedUserIdParamSchema.safeParse({ userId: '15' })).toMatchObject(
      {
        success: true,
        data: { userId: '15' },
      },
    );
    expect(ReviewedUserIdParamSchema.safeParse({ userId: '-1' }).success).toBe(
      false,
    );
  });

  it('validates CreatePersonReviewSchema required sub-ratings and optional comment', () => {
    const valid = CreatePersonReviewSchema.safeParse({
      contract_id: '10',
      reviewed_user_id: '25',
      communication_rating: 5,
      respect_rating: 4,
      cleanliness_rating: 4,
      rules_adherence_rating: 5,
      comment: ' Great roommate, always respectful. ',
    });
    expect(valid).toMatchObject({
      success: true,
      data: {
        contract_id: '10',
        reviewed_user_id: '25',
        communication_rating: 5,
        respect_rating: 4,
        cleanliness_rating: 4,
        rules_adherence_rating: 5,
        comment: 'Great roommate, always respectful.',
      },
    });

    // Missing sub-rating
    expect(
      CreatePersonReviewSchema.safeParse({
        contract_id: '10',
        reviewed_user_id: '25',
        communication_rating: 5,
        respect_rating: 4,
        cleanliness_rating: 4,
      }).success,
    ).toBe(false);

    // Non-integer or out-of-range sub-rating
    expect(
      CreatePersonReviewSchema.safeParse({
        contract_id: '10',
        reviewed_user_id: '25',
        communication_rating: 4.5,
        respect_rating: 4,
        cleanliness_rating: 4,
        rules_adherence_rating: 5,
      }).success,
    ).toBe(false);

    expect(
      CreatePersonReviewSchema.safeParse({
        contract_id: '10',
        reviewed_user_id: '25',
        communication_rating: 6,
        respect_rating: 4,
        cleanliness_rating: 4,
        rules_adherence_rating: 5,
      }).success,
    ).toBe(false);

    // Empty trimmed comment
    expect(
      CreatePersonReviewSchema.safeParse({
        contract_id: '10',
        reviewed_user_id: '25',
        communication_rating: 5,
        respect_rating: 4,
        cleanliness_rating: 4,
        rules_adherence_rating: 5,
        comment: '   ',
      }).success,
    ).toBe(false);
  });

  it('validates UpdatePersonReviewSchema non-empty strict updates and nullable comment', () => {
    expect(UpdatePersonReviewSchema.safeParse({}).success).toBe(false);
    expect(UpdatePersonReviewSchema.safeParse({ rating: 5 }).success).toBe(
      false,
    );

    expect(
      UpdatePersonReviewSchema.safeParse({
        comment: null,
      }),
    ).toMatchObject({
      success: true,
      data: { comment: null },
    });

    expect(
      UpdatePersonReviewSchema.safeParse({
        respect_rating: 5,
        comment: ' Updated comment ',
      }),
    ).toMatchObject({
      success: true,
      data: { respect_rating: 5, comment: 'Updated comment' },
    });

    expect(
      UpdatePersonReviewSchema.safeParse({
        communication_rating: 0,
      }).success,
    ).toBe(false);
  });

  it('validates list queries, keyset cursor pairing, and moderation rating bounds', () => {
    expect(ListUserPersonReviewsQuerySchema.safeParse({})).toMatchObject({
      success: true,
      data: { limit: 20 },
    });

    expect(
      ListUserPersonReviewsQuerySchema.safeParse({
        after_created_at: '2026-12-17T00:00:00.000Z',
      }).success,
    ).toBe(false);

    expect(
      ListUserPersonReviewsQuerySchema.safeParse({
        after_review_id: '15',
      }).success,
    ).toBe(false);

    expect(
      ListMyPersonReviewsQuerySchema.safeParse({
        reviewed_user_id: '25',
        after_created_at: '2026-12-17T00:00:00.000Z',
        after_review_id: '15',
        limit: '10',
      }),
    ).toMatchObject({
      success: true,
      data: {
        reviewed_user_id: '25',
        after_created_at: '2026-12-17T00:00:00.000Z',
        after_review_id: '15',
        limit: 10,
      },
    });

    expect(
      ListModerationPersonReviewsQuerySchema.safeParse({
        min_rating: '4.5',
        max_rating: '3.0',
      }).success,
    ).toBe(false);

    expect(
      ListModerationPersonReviewsQuerySchema.safeParse({
        reviewed_user_id: '25',
        reviewer_user_id: '10',
        contract_id: '99',
        min_rating: '2.5',
        max_rating: '4.5',
        limit: '50',
      }),
    ).toMatchObject({
      success: true,
      data: {
        reviewed_user_id: '25',
        reviewer_user_id: '10',
        contract_id: '99',
        min_rating: 2.5,
        max_rating: 4.5,
        limit: 50,
      },
    });
  });

  it('validates response DTO schemas', () => {
    expect(
      ListPersonReviewsResponseSchema.safeParse({
        items: [
          {
            review_id: '1',
            contract_id: '10',
            reviewed_user_id: '25',
            apartment_id: '7',
            rating: 4.5,
            comment: 'Great roommate',
            communication_rating: 5,
            respect_rating: 4,
            cleanliness_rating: 4,
            rules_adherence_rating: 5,
            author: {
              user_id: '42',
              display_name: 'Nour',
              profile_picture_url: null,
            },
            reviewed_user: {
              user_id: '25',
              display_name: 'Omar',
              profile_picture_url: 'https://cdn.example.test/omar.jpg',
            },
            created_at: '2026-12-17T00:00:00.000Z',
            updated_at: '2026-12-17T00:00:00.000Z',
          },
        ],
        next_cursor: {
          after_created_at: '2026-12-17T00:00:00.000Z',
          after_review_id: '1',
        },
        has_more: true,
      }).success,
    ).toBe(true);

    expect(
      UserRatingSummaryResponseSchema.safeParse({
        user_id: '25',
        average_rating: 4.5,
        review_count: 2,
        averages: {
          communication: 4.5,
          respect: 4.5,
          cleanliness: 4,
          rules_adherence: 5,
        },
      }).success,
    ).toBe(true);
  });
});
