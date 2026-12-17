import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';

export const PositiveIdStringSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d*$/, 'ID must be a positive integer string.');

const PersonReviewKeysetPaginationFields = {
  after_created_at: z
    .string()
    .trim()
    .datetime('after_created_at must be a valid ISO-8601 UTC timestamp.')
    .optional()
    .describe('Cursor created_at timestamp from the previous page last item'),
  after_review_id: PositiveIdStringSchema.optional().describe(
    'Cursor review ID tie-breaker from the previous page last item',
  ),
  limit: z.coerce
    .number()
    .int('Limit must be an integer.')
    .min(1, 'Limit must be at least 1.')
    .max(50, 'Limit must be at most 50.')
    .default(20)
    .describe('Maximum number of person reviews to return (1-50, default 20)'),
};

function hasCompleteKeysetCursor(query: {
  readonly after_created_at?: string | undefined;
  readonly after_review_id?: string | undefined;
}): boolean {
  return (
    (query.after_created_at === undefined) ===
    (query.after_review_id === undefined)
  );
}

const KEYSET_CURSOR_PAIR_ERROR = {
  message: 'after_created_at and after_review_id must be provided together.',
  path: ['after_review_id'],
};

function subRatingSchema(fieldName: string): z.ZodNumber {
  return z
    .number()
    .int(`${fieldName} must be an integer.`)
    .min(1, `${fieldName} must be at least 1.`)
    .max(5, `${fieldName} must be at most 5.`);
}

const CommentStringSchema = z
  .string()
  .trim()
  .min(1, 'Comment cannot be empty.')
  .max(2000, 'Comment must be at most 2000 characters.');

// =========================================================
// Route Parameter Schemas & DTOs
// =========================================================

export const ReviewIdParamSchema = z.object({
  reviewId: PositiveIdStringSchema.describe('Person review ID'),
});

export class ReviewIdParamDto extends createZodDto(ReviewIdParamSchema) {}

export const ReviewedUserIdParamSchema = z.object({
  userId: PositiveIdStringSchema.describe('Reviewed co-tenant user ID'),
});

export class ReviewedUserIdParamDto extends createZodDto(
  ReviewedUserIdParamSchema,
) {}

// =========================================================
// Mutation Schemas & DTOs
// =========================================================

export const CreatePersonReviewSchema = z.object({
  contract_id: PositiveIdStringSchema.describe(
    'Completed contract ID belonging to the reviewer',
  ),
  reviewed_user_id: PositiveIdStringSchema.describe(
    'Co-tenant user ID being reviewed',
  ),
  communication_rating: subRatingSchema('communication_rating').describe(
    'Communication sub-rating (1-5)',
  ),
  respect_rating: subRatingSchema('respect_rating').describe(
    'Respect sub-rating (1-5)',
  ),
  cleanliness_rating: subRatingSchema('cleanliness_rating').describe(
    'Cleanliness sub-rating (1-5)',
  ),
  rules_adherence_rating: subRatingSchema('rules_adherence_rating').describe(
    'Rules adherence sub-rating (1-5)',
  ),
  comment: CommentStringSchema.optional().describe(
    'Optional review comment (1-2000 characters)',
  ),
});

export class CreatePersonReviewDto extends createZodDto(
  CreatePersonReviewSchema,
) {}

export const UpdatePersonReviewSchema = z
  .object({
    comment: CommentStringSchema.nullable()
      .optional()
      .describe('Updated comment (1-2000 characters), or null to clear'),
    communication_rating: subRatingSchema('communication_rating')
      .optional()
      .describe('Updated communication sub-rating (1-5)'),
    respect_rating: subRatingSchema('respect_rating')
      .optional()
      .describe('Updated respect sub-rating (1-5)'),
    cleanliness_rating: subRatingSchema('cleanliness_rating')
      .optional()
      .describe('Updated cleanliness sub-rating (1-5)'),
    rules_adherence_rating: subRatingSchema('rules_adherence_rating')
      .optional()
      .describe('Updated rules adherence sub-rating (1-5)'),
  })
  .strict()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'At least one field must be provided for update.',
  });

export class UpdatePersonReviewDto extends createZodDto(
  UpdatePersonReviewSchema,
) {}

// =========================================================
// Query Schemas & DTOs
// =========================================================

export const ListMyPersonReviewsQuerySchema = z
  .object({
    reviewed_user_id: PositiveIdStringSchema.optional().describe(
      'Optional filter by reviewed co-tenant user ID',
    ),
    ...PersonReviewKeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListMyPersonReviewsQueryDto extends createZodDto(
  ListMyPersonReviewsQuerySchema,
) {}

export const ListUserPersonReviewsQuerySchema = z
  .object({
    ...PersonReviewKeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListUserPersonReviewsQueryDto extends createZodDto(
  ListUserPersonReviewsQuerySchema,
) {}

export const ListModerationPersonReviewsQuerySchema = z
  .object({
    reviewed_user_id: PositiveIdStringSchema.optional().describe(
      'Optional filter by reviewed user ID',
    ),
    reviewer_user_id: PositiveIdStringSchema.optional().describe(
      'Optional filter by reviewer (author) user ID',
    ),
    contract_id: PositiveIdStringSchema.optional().describe(
      'Optional filter by contract ID',
    ),
    min_rating: z.coerce
      .number()
      .min(1, 'min_rating must be at least 1.')
      .max(5, 'min_rating must be at most 5.')
      .optional()
      .describe('Optional minimum overall rating (1.0-5.0, inclusive)'),
    max_rating: z.coerce
      .number()
      .min(1, 'max_rating must be at least 1.')
      .max(5, 'max_rating must be at most 5.')
      .optional()
      .describe('Optional maximum overall rating (1.0-5.0, inclusive)'),
    ...PersonReviewKeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR)
  .refine(
    (query) =>
      query.min_rating === undefined ||
      query.max_rating === undefined ||
      query.min_rating <= query.max_rating,
    {
      message: 'min_rating must be less than or equal to max_rating.',
      path: ['max_rating'],
    },
  );

export class ListModerationPersonReviewsQueryDto extends createZodDto(
  ListModerationPersonReviewsQuerySchema,
) {}

// =========================================================
// Response Schemas & DTOs
// =========================================================

export const PersonReviewUserSummarySchema = z.object({
  user_id: z.string().describe('User ID'),
  display_name: z.string().describe('Public display name'),
  profile_picture_url: z
    .string()
    .nullable()
    .describe('Profile picture URL, or null'),
});

export const PersonReviewResponseSchema = z.object({
  review_id: z.string().describe('Person review ID'),
  contract_id: z.string().describe('Reviewer completed contract ID'),
  reviewed_user_id: z.string().describe('Reviewed co-tenant user ID'),
  apartment_id: z
    .string()
    .describe('Apartment ID where both co-tenants stayed'),
  rating: z
    .number()
    .min(1)
    .max(5)
    .describe('Server-computed overall rating (1.0-5.0)'),
  comment: z.string().nullable().describe('Optional review comment, or null'),
  communication_rating: z
    .number()
    .int()
    .min(1)
    .max(5)
    .nullable()
    .describe('Communication sub-rating (1-5)'),
  respect_rating: z
    .number()
    .int()
    .min(1)
    .max(5)
    .nullable()
    .describe('Respect sub-rating (1-5)'),
  cleanliness_rating: z
    .number()
    .int()
    .min(1)
    .max(5)
    .nullable()
    .describe('Cleanliness sub-rating (1-5)'),
  rules_adherence_rating: z
    .number()
    .int()
    .min(1)
    .max(5)
    .nullable()
    .describe('Rules adherence sub-rating (1-5)'),
  author: PersonReviewUserSummarySchema.nullable().describe(
    'Privacy-safe reviewer summary (excludes contact details)',
  ),
  reviewed_user: PersonReviewUserSummarySchema.nullable().describe(
    'Privacy-safe reviewed user summary (excludes contact details)',
  ),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last update timestamp'),
});

export class PersonReviewResponseDto extends createZodDto(
  PersonReviewResponseSchema,
) {}

export const PersonReviewKeysetCursorSchema = z.object({
  after_created_at: z
    .string()
    .datetime()
    .describe('Cursor created_at timestamp for fetching the next page'),
  after_review_id: z
    .string()
    .describe('Cursor review ID tie-breaker for fetching the next page'),
});

export const ListPersonReviewsResponseSchema = z.object({
  items: z.array(PersonReviewResponseSchema).describe('Person reviews page'),
  next_cursor: PersonReviewKeysetCursorSchema.nullable().describe(
    'Cursor for the next page, or null when no more items exist',
  ),
  has_more: z.boolean().describe('Whether another page is available'),
});

export class ListPersonReviewsResponseDto extends createZodDto(
  ListPersonReviewsResponseSchema,
) {}

export const UserRatingAveragesSchema = z.object({
  communication: z
    .number()
    .min(1)
    .max(5)
    .nullable()
    .describe('Average communication rating (1.0-5.0), or null'),
  respect: z
    .number()
    .min(1)
    .max(5)
    .nullable()
    .describe('Average respect rating (1.0-5.0), or null'),
  cleanliness: z
    .number()
    .min(1)
    .max(5)
    .nullable()
    .describe('Average cleanliness rating (1.0-5.0), or null'),
  rules_adherence: z
    .number()
    .min(1)
    .max(5)
    .nullable()
    .describe('Average rules adherence rating (1.0-5.0), or null'),
});

export const UserRatingSummaryResponseSchema = z.object({
  user_id: z.string().describe('Reviewed user ID'),
  average_rating: z
    .number()
    .min(1)
    .max(5)
    .nullable()
    .describe('Overall average rating across all received reviews, or null'),
  review_count: z
    .number()
    .int()
    .nonnegative()
    .describe('Total number of person reviews received'),
  averages: UserRatingAveragesSchema.describe('Per-criterion average ratings'),
});

export class UserRatingSummaryResponseDto extends createZodDto(
  UserRatingSummaryResponseSchema,
) {}
