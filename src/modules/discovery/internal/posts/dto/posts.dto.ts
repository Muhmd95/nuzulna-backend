import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import {
  housing_post_status,
  rental_mode,
} from '../../../../../generated/prisma/enums.js';

export const PostIdStringSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d*$/, 'ID must be a positive integer string.');

const PostKeysetPaginationFields = {
  after_created_at: z
    .string()
    .trim()
    .datetime('after_created_at must be a valid ISO-8601 UTC timestamp.')
    .optional()
    .describe('Cursor created_at timestamp from the previous page last item'),
  after_id: PostIdStringSchema.optional().describe(
    'Cursor post ID tie-breaker from the previous page last item',
  ),
  limit: z.coerce
    .number()
    .int('Limit must be an integer.')
    .min(1, 'Limit must be at least 1.')
    .max(50, 'Limit must be at most 50.')
    .default(20)
    .describe('Maximum number of posts to return (1-50, default 20)'),
};

function hasCompleteKeysetCursor(query: {
  readonly after_created_at?: string | undefined;
  readonly after_id?: string | undefined;
}): boolean {
  return (
    (query.after_created_at === undefined) === (query.after_id === undefined)
  );
}

const KEYSET_CURSOR_PAIR_ERROR = {
  message: 'after_created_at and after_id must be provided together.',
  path: ['after_id'],
};

export const PostIdParamSchema = z.object({
  postId: PostIdStringSchema.describe('Housing-wanted post ID'),
});

export class PostIdParamDto extends createZodDto(PostIdParamSchema) {}

// =========================================================
// Post Mutation Schemas & DTOs
// =========================================================

const PostMutableFields = {
  title: z
    .string()
    .trim()
    .min(1, 'Title is required.')
    .max(200, 'Title must be at most 200 characters.')
    .describe('Headline summarizing the housing request'),
  city: z
    .string()
    .trim()
    .min(1, 'City is required.')
    .max(100, 'City must be at most 100 characters.')
    .describe('Target city'),
  neighborhood: z
    .string()
    .trim()
    .min(1, 'Neighborhood cannot be empty.')
    .max(100, 'Neighborhood must be at most 100 characters.')
    .describe('Optional preferred neighborhood'),
  desired_rental_mode: z
    .enum(rental_mode)
    .describe('Desired rental format (whole or rooms)'),
  budget_min: z
    .number()
    .min(0, 'budget_min cannot be negative.')
    .max(99999999.99, 'budget_min must be at most 99999999.99.')
    .describe('Optional minimum monthly budget (>= 0)'),
  budget_max: z
    .number()
    .min(0, 'budget_max cannot be negative.')
    .max(99999999.99, 'budget_max must be at most 99999999.99.')
    .describe('Maximum budget (>= 0)'),
  desired_start: z
    .string()
    .trim()
    .datetime('desired_start must be a valid ISO-8601 UTC timestamp.')
    .describe('Desired move-in timestamp (ISO-8601 UTC)'),
  desired_end: z
    .string()
    .trim()
    .datetime('desired_end must be a valid ISO-8601 UTC timestamp.')
    .describe('Optional desired move-out timestamp (ISO-8601 UTC)'),
  body: z
    .string()
    .trim()
    .min(1, 'Body cannot be empty.')
    .max(5000, 'Body must be at most 5000 characters.')
    .describe('Optional post body describing requirements'),
  expires_at: z
    .string()
    .trim()
    .datetime('expires_at must be a valid ISO-8601 UTC timestamp.')
    .describe('Optional expiration timestamp (ISO-8601 UTC)'),
};

export const CreatePostSchema = z
  .object({
    title: PostMutableFields.title,
    city: PostMutableFields.city,
    neighborhood: PostMutableFields.neighborhood.optional(),
    desired_rental_mode: PostMutableFields.desired_rental_mode,
    budget_min: PostMutableFields.budget_min.optional(),
    budget_max: PostMutableFields.budget_max,
    desired_start: PostMutableFields.desired_start,
    desired_end: PostMutableFields.desired_end.optional(),
    body: PostMutableFields.body.optional(),
    expires_at: PostMutableFields.expires_at.optional(),
  })
  .refine(
    (data) =>
      data.budget_min === undefined || data.budget_min <= data.budget_max,
    {
      message: 'budget_min must be less than or equal to budget_max.',
      path: ['budget_max'],
    },
  )
  .refine(
    (data) =>
      data.desired_end === undefined ||
      new Date(data.desired_start) < new Date(data.desired_end),
    {
      message: 'desired_start must be strictly before desired_end.',
      path: ['desired_end'],
    },
  );

export class CreatePostDto extends createZodDto(CreatePostSchema) {}

export const UpdatePostSchema = z
  .object({
    title: PostMutableFields.title.optional(),
    city: PostMutableFields.city.optional(),
    neighborhood: PostMutableFields.neighborhood.nullable().optional(),
    desired_rental_mode: PostMutableFields.desired_rental_mode.optional(),
    budget_min: PostMutableFields.budget_min.nullable().optional(),
    budget_max: PostMutableFields.budget_max.optional(),
    desired_start: PostMutableFields.desired_start.optional(),
    desired_end: PostMutableFields.desired_end.nullable().optional(),
    body: PostMutableFields.body.nullable().optional(),
    expires_at: PostMutableFields.expires_at.nullable().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update.',
  })
  .refine(
    (data) =>
      data.budget_min === undefined ||
      data.budget_min === null ||
      data.budget_max === undefined ||
      data.budget_min <= data.budget_max,
    {
      message: 'budget_min must be less than or equal to budget_max.',
      path: ['budget_max'],
    },
  )
  .refine(
    (data) =>
      data.desired_start === undefined ||
      data.desired_end === undefined ||
      data.desired_end === null ||
      new Date(data.desired_start) < new Date(data.desired_end),
    {
      message: 'desired_start must be strictly before desired_end.',
      path: ['desired_end'],
    },
  );

export class UpdatePostDto extends createZodDto(UpdatePostSchema) {}

export const UpdatePostStatusSchema = z.object({
  status: z
    .enum(housing_post_status)
    .describe('Target post status (open, fulfilled, expired)'),
});

export class UpdatePostStatusDto extends createZodDto(UpdatePostStatusSchema) {}

// =========================================================
// Post Query Schemas & DTOs
// =========================================================

export const ListOpenPostsQuerySchema = z
  .object({
    city: z
      .string()
      .trim()
      .min(1, 'City filter cannot be empty.')
      .max(100, 'City filter must be at most 100 characters.')
      .optional()
      .describe('Optional case-insensitive city filter'),
    neighborhood: z
      .string()
      .trim()
      .min(1, 'Neighborhood filter cannot be empty.')
      .max(100, 'Neighborhood filter must be at most 100 characters.')
      .optional()
      .describe('Optional case-insensitive neighborhood filter'),
    desired_rental_mode: z
      .enum(rental_mode)
      .optional()
      .describe('Optional filter by desired rental mode'),
    min_budget: z.coerce
      .number()
      .min(0, 'min_budget cannot be negative.')
      .max(99999999.99, 'min_budget must be at most 99999999.99.')
      .optional()
      .describe('Optional lower bound on post budget_max (inclusive)'),
    max_budget: z.coerce
      .number()
      .min(0, 'max_budget cannot be negative.')
      .max(99999999.99, 'max_budget must be at most 99999999.99.')
      .optional()
      .describe('Optional upper bound on post budget_max (inclusive)'),
    desired_start_from: z
      .string()
      .trim()
      .datetime('desired_start_from must be a valid ISO-8601 UTC timestamp.')
      .optional()
      .describe('Optional lower bound on desired_start (inclusive)'),
    q: z
      .string()
      .trim()
      .min(1, 'Search query cannot be empty.')
      .max(150, 'Search query must be at most 150 characters.')
      .optional()
      .describe(
        'Case-insensitive search across post title, body, city, and neighborhood',
      ),
    ...PostKeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR)
  .refine(
    (query) =>
      query.min_budget === undefined ||
      query.max_budget === undefined ||
      query.min_budget <= query.max_budget,
    {
      message: 'min_budget must be less than or equal to max_budget.',
      path: ['max_budget'],
    },
  );

export class ListOpenPostsQueryDto extends createZodDto(
  ListOpenPostsQuerySchema,
) {}

export const ListMyPostsQuerySchema = z
  .object({
    status: z
      .enum(housing_post_status)
      .optional()
      .describe('Optional filter by post status'),
    ...PostKeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListMyPostsQueryDto extends createZodDto(ListMyPostsQuerySchema) {}

// =========================================================
// Post Response Schemas & DTOs
// =========================================================

export const PostKeysetCursorSchema = z.object({
  after_created_at: z
    .string()
    .datetime()
    .describe('Cursor created_at timestamp for fetching the next page'),
  after_id: z
    .string()
    .describe('Cursor post ID tie-breaker for fetching the next page'),
});

export const PostAuthorSummarySchema = z.object({
  user_id: z.string().describe('Author user ID'),
  display_name: z.string().describe('Author public display name'),
  profile_picture_url: z
    .string()
    .nullable()
    .describe('Author profile picture URL, or null'),
  rating_value: z
    .number()
    .min(0)
    .max(5)
    .nullable()
    .describe('Author cached rating (0.00-5.00), or null'),
});

export const PostResponseSchema = z.object({
  post_id: z.string().describe('Housing-wanted post ID'),
  author_user_id: z.string().describe('Author user ID'),
  title: z.string().describe('Post headline'),
  city: z.string().describe('Target city'),
  neighborhood: z
    .string()
    .nullable()
    .describe('Preferred neighborhood, or null'),
  desired_rental_mode: z
    .enum(rental_mode)
    .describe('Desired rental format (whole or rooms)'),
  budget_min: z
    .number()
    .nonnegative()
    .nullable()
    .describe('Optional minimum budget'),
  budget_max: z.number().nonnegative().describe('Maximum budget'),
  desired_start: z
    .string()
    .datetime()
    .describe('Desired move-in timestamp (UTC)'),
  desired_end: z
    .string()
    .datetime()
    .nullable()
    .describe('Optional desired move-out timestamp (UTC)'),
  body: z.string().nullable().describe('Optional post details body'),
  status: z.enum(housing_post_status).describe('Post lifecycle status'),
  expires_at: z
    .string()
    .datetime()
    .nullable()
    .describe('Optional expiration timestamp (UTC)'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last update timestamp'),
  author: PostAuthorSummarySchema.nullable().describe(
    'Public author summary (excludes private contact details)',
  ),
});

export class PostResponseDto extends createZodDto(PostResponseSchema) {}

export const ListPostsResponseSchema = z.object({
  items: z.array(PostResponseSchema).describe('Housing-wanted posts page'),
  next_cursor: PostKeysetCursorSchema.nullable().describe(
    'Cursor for the next page, or null when no more items exist',
  ),
  has_more: z.boolean().describe('Whether another page is available'),
});

export class ListPostsResponseDto extends createZodDto(
  ListPostsResponseSchema,
) {}
