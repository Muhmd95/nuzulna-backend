import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const PropertyReviewIdStringSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d*$/, 'ID must be a positive integer string.');

const SubRatingSchema = z
  .number()
  .int('Rating must be an integer.')
  .min(1, 'Rating must be at least 1.')
  .max(5, 'Rating must be at most 5.');

const ReviewCommentSchema = z
  .string()
  .trim()
  .min(1, 'Comment cannot be empty.')
  .max(2000, 'Comment must be at most 2000 characters.');

const PropertyReviewKeysetPaginationFields = {
  after_created_at: z
    .string()
    .trim()
    .datetime('after_created_at must be a valid ISO-8601 UTC timestamp.')
    .optional()
    .describe('Cursor created_at timestamp from the previous page last item'),
  after_review_id: PropertyReviewIdStringSchema.optional().describe(
    'Cursor review ID tie-breaker from the previous page last item',
  ),
  limit: z.coerce
    .number()
    .int('Limit must be an integer.')
    .min(1, 'Limit must be at least 1.')
    .max(50, 'Limit must be at most 50.')
    .default(20)
    .describe('Maximum number of reviews to return (1-50, default 20)'),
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

// =========================================================
// Route Param Schemas & DTOs
// =========================================================

export const PropertyReviewIdParamSchema = z.object({
  reviewId: PropertyReviewIdStringSchema.describe('Property review ID'),
});

export class PropertyReviewIdParamDto extends createZodDto(
  PropertyReviewIdParamSchema,
) {}

export const PropertyApartmentIdParamSchema = z.object({
  apartmentId: PropertyReviewIdStringSchema.describe('Apartment ID'),
});

export class PropertyApartmentIdParamDto extends createZodDto(
  PropertyApartmentIdParamSchema,
) {}

// =========================================================
// Mutation Schemas & DTOs
// =========================================================

export const CreatePropertyReviewSchema = z.object({
  contract_id: PropertyReviewIdStringSchema.describe(
    'Completed rental contract ID',
  ),
  condition_rating: SubRatingSchema.describe(
    'Apartment condition rating (1-5 integer)',
  ),
  accuracy_rating: SubRatingSchema.describe(
    'Listing accuracy rating (1-5 integer)',
  ),
  cleanliness_rating: SubRatingSchema.describe(
    'Apartment cleanliness rating (1-5 integer)',
  ),
  noise_rating: SubRatingSchema.describe(
    'Quietness / noise rating (1-5 integer)',
  ),
  comment: ReviewCommentSchema.optional().describe(
    'Optional written review comment (1-2000 characters)',
  ),
});

export class CreatePropertyReviewDto extends createZodDto(
  CreatePropertyReviewSchema,
) {}

export const UpdatePropertyReviewSchema = z
  .object({
    comment: ReviewCommentSchema.nullable()
      .optional()
      .describe('Updated written review comment, or null to clear'),
    condition_rating: SubRatingSchema.optional().describe(
      'Updated apartment condition rating (1-5 integer)',
    ),
    accuracy_rating: SubRatingSchema.optional().describe(
      'Updated listing accuracy rating (1-5 integer)',
    ),
    cleanliness_rating: SubRatingSchema.optional().describe(
      'Updated apartment cleanliness rating (1-5 integer)',
    ),
    noise_rating: SubRatingSchema.optional().describe(
      'Updated quietness / noise rating (1-5 integer)',
    ),
  })
  .strict()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'At least one field must be provided for update.',
  });

export class UpdatePropertyReviewDto extends createZodDto(
  UpdatePropertyReviewSchema,
) {}

// =========================================================
// Query Schemas & DTOs
// =========================================================

export const ListApartmentPropertyReviewsQuerySchema = z
  .object({
    ...PropertyReviewKeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListApartmentPropertyReviewsQueryDto extends createZodDto(
  ListApartmentPropertyReviewsQuerySchema,
) {}

export const ListMyPropertyReviewsQuerySchema = z
  .object({
    apartment_id: PropertyReviewIdStringSchema.optional().describe(
      'Optional filter by reviewed apartment ID',
    ),
    ...PropertyReviewKeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListMyPropertyReviewsQueryDto extends createZodDto(
  ListMyPropertyReviewsQuerySchema,
) {}

export const ListModerationPropertyReviewsQuerySchema = z
  .object({
    apartment_id: PropertyReviewIdStringSchema.optional().describe(
      'Optional filter by reviewed apartment ID',
    ),
    reviewer_user_id: PropertyReviewIdStringSchema.optional().describe(
      'Optional filter by reviewer user ID',
    ),
    contract_id: PropertyReviewIdStringSchema.optional().describe(
      'Optional filter by rental contract ID',
    ),
    min_rating: z.coerce
      .number()
      .min(1, 'min_rating must be at least 1.0.')
      .max(5, 'min_rating must be at most 5.0.')
      .optional()
      .describe('Optional minimum overall rating filter (1.0-5.0)'),
    max_rating: z.coerce
      .number()
      .min(1, 'max_rating must be at least 1.0.')
      .max(5, 'max_rating must be at most 5.0.')
      .optional()
      .describe('Optional maximum overall rating filter (1.0-5.0)'),
    ...PropertyReviewKeysetPaginationFields,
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

export class ListModerationPropertyReviewsQueryDto extends createZodDto(
  ListModerationPropertyReviewsQuerySchema,
) {}

// =========================================================
// Response Schemas & DTOs
// =========================================================

export const PropertyReviewKeysetCursorSchema = z.object({
  after_created_at: z
    .string()
    .datetime()
    .describe('Cursor created_at timestamp for fetching the next page'),
  after_review_id: z
    .string()
    .describe('Cursor review ID tie-breaker for fetching the next page'),
});

export const PropertyReviewAuthorSummarySchema = z.object({
  user_id: z.string().describe('Author user ID'),
  display_name: z.string().describe('Author public display name'),
  profile_picture_url: z
    .string()
    .nullable()
    .describe('Author profile picture URL, or null'),
});

export const PropertyReviewResponseSchema = z.object({
  review_id: z.string().describe('Property review ID'),
  contract_id: z.string().describe('Associated rental contract ID'),
  apartment_id: z.string().describe('Reviewed apartment ID'),
  listing_id: z.string().describe('Reviewed listing ID'),
  rating: z.number().min(1).max(5).describe('Server-computed overall rating'),
  comment: z.string().nullable().describe('Written review comment, or null'),
  condition_rating: z
    .number()
    .int()
    .min(1)
    .max(5)
    .nullable()
    .describe('Condition sub-rating (1-5)'),
  accuracy_rating: z
    .number()
    .int()
    .min(1)
    .max(5)
    .nullable()
    .describe('Accuracy sub-rating (1-5)'),
  cleanliness_rating: z
    .number()
    .int()
    .min(1)
    .max(5)
    .nullable()
    .describe('Cleanliness sub-rating (1-5)'),
  noise_rating: z
    .number()
    .int()
    .min(1)
    .max(5)
    .nullable()
    .describe('Noise sub-rating (1-5)'),
  author: PropertyReviewAuthorSummarySchema.nullable().describe(
    'Privacy-safe author summary (excludes private contact details)',
  ),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last update timestamp'),
});

export class PropertyReviewResponseDto extends createZodDto(
  PropertyReviewResponseSchema,
) {}

export const ListPropertyReviewsResponseSchema = z.object({
  items: z
    .array(PropertyReviewResponseSchema)
    .describe('Property reviews page'),
  next_cursor: PropertyReviewKeysetCursorSchema.nullable().describe(
    'Cursor for the next page, or null when no more items exist',
  ),
  has_more: z.boolean().describe('Whether another page is available'),
});

export class ListPropertyReviewsResponseDto extends createZodDto(
  ListPropertyReviewsResponseSchema,
) {}

export const PropertyRatingAveragesSchema = z.object({
  condition: z
    .number()
    .min(1)
    .max(5)
    .nullable()
    .describe('Mean condition sub-rating, or null'),
  accuracy: z
    .number()
    .min(1)
    .max(5)
    .nullable()
    .describe('Mean accuracy sub-rating, or null'),
  cleanliness: z
    .number()
    .min(1)
    .max(5)
    .nullable()
    .describe('Mean cleanliness sub-rating, or null'),
  noise: z
    .number()
    .min(1)
    .max(5)
    .nullable()
    .describe('Mean noise sub-rating, or null'),
});

export const PropertyRatingSummaryResponseSchema = z.object({
  apartment_id: z.string().describe('Apartment ID'),
  average_rating: z
    .number()
    .min(1)
    .max(5)
    .nullable()
    .describe('Average overall rating, or null when no reviews exist'),
  review_count: z
    .number()
    .int()
    .nonnegative()
    .describe('Total number of property reviews for the apartment'),
  averages: PropertyRatingAveragesSchema.describe(
    'Per-criterion average sub-ratings',
  ),
});

export class PropertyRatingSummaryResponseDto extends createZodDto(
  PropertyRatingSummaryResponseSchema,
) {}
