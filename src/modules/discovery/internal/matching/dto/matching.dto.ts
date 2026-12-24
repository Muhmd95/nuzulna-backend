import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { languages } from '../../../../../generated/prisma/enums.js';
import {
  KEYSET_CURSOR_PAIR_ERROR,
  KeysetAfterRatingField,
  KeysetCursorRatingField,
  KeysetCursorSchema,
  KeysetPaginationFields,
  SortDirectionSchema,
  hasCompleteKeysetCursor,
} from '../../../../../shared/schemas/common.schemas.js';

const QueryBooleanSchema = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');

const ProfileLanguageSchema = z
  .enum(languages)
  .describe('Spoken language code (english or arabic)');

function filterTextSchema(max: number, label: string) {
  return z
    .string()
    .trim()
    .min(1, `${label} must not be empty.`)
    .max(max, `${label} must be at most ${max} characters.`);
}

// =========================================================
// Matching Query Schemas & DTOs
// =========================================================

export const MatchPeopleQuerySchema = z
  .object({
    open_to_housemates: QueryBooleanSchema.optional().describe(
      'Filter by whether the user is open to housemate discovery',
    ),
    ok_with_smoking: QueryBooleanSchema.optional().describe(
      'Filter by smoking preference',
    ),
    ok_with_pets: QueryBooleanSchema.optional().describe(
      'Filter by pets preference',
    ),
    ok_with_guests: QueryBooleanSchema.optional().describe(
      'Filter by guests preference',
    ),
    ok_with_late_hours: QueryBooleanSchema.optional().describe(
      'Filter by late hours preference',
    ),
    language: ProfileLanguageSchema.optional().describe(
      'Filter by spoken language',
    ),
    location: filterTextSchema(150, 'Location')
      .optional()
      .describe('Filter by city or area substring (case-insensitive)'),
    workplace: filterTextSchema(150, 'Workplace')
      .optional()
      .describe(
        'Filter by workplace or university substring (case-insensitive)',
      ),
    min_rating: z.coerce
      .number()
      .min(0, 'min_rating cannot be negative.')
      .max(5, 'min_rating must be at most 5.')
      .optional()
      .describe('Optional minimum person rating (0.00-5.00, inclusive)'),
    max_rating: z.coerce
      .number()
      .min(0, 'max_rating cannot be negative.')
      .max(5, 'max_rating must be at most 5.')
      .optional()
      .describe('Optional maximum person rating (0.00-5.00, inclusive)'),
    sort_by: z
      .enum(['created_at', 'rating'])
      .optional()
      .describe(
        "Sort field ('created_at' or 'rating'; defaults to 'created_at')",
      ),
    sort_dir: SortDirectionSchema.optional(),
    q: filterTextSchema(150, 'Search query')
      .optional()
      .describe(
        'Case-insensitive search across display name, location, workplace, and bio',
      ),
    after_rating: KeysetAfterRatingField,
    ...KeysetPaginationFields,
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
  )
  .refine(
    (query) =>
      query.sort_by !== 'rating' ||
      (query.after_created_at !== undefined) ===
        (query.after_rating !== undefined),
    {
      message:
        'after_rating, after_created_at, and after_id must be provided together when sort_by is rating.',
      path: ['after_rating'],
    },
  )
  .refine(
    (query) => query.sort_by === 'rating' || query.after_rating === undefined,
    {
      message: 'after_rating can only be provided when sort_by is rating.',
      path: ['after_rating'],
    },
  );

export class MatchPeopleQueryDto extends createZodDto(MatchPeopleQuerySchema) {}

// =========================================================
// Matching Response Schemas & DTOs
// =========================================================

export const MatchPeopleCursorSchema = KeysetCursorSchema.extend({
  after_rating: KeysetCursorRatingField,
});

export const MatchPersonItemSchema = z.object({
  user_id: z.string().describe('User ID owning the profile'),
  display_name: z.string().describe('Name shown on the profile'),
  first_name: z.string().nullable().describe('First name'),
  second_name: z.string().nullable().describe('Second name'),
  about: z.string().nullable().describe('Profile bio'),
  location: z.string().nullable().describe('City or area'),
  is_public: z.boolean().describe('Whether the profile is publicly visible'),
  profile_picture_url: z
    .string()
    .nullable()
    .describe('Cloudinary HTTPS URL for the profile picture'),
  open_to_housemates: z
    .boolean()
    .describe('Whether the user is open to housemate discovery'),
  ok_with_smoking: z
    .boolean()
    .nullable()
    .describe('Okay with smoking indoors; null = not answered'),
  ok_with_pets: z
    .boolean()
    .nullable()
    .describe('Okay with pets in the apartment; null = not answered'),
  ok_with_guests: z
    .boolean()
    .nullable()
    .describe('Okay with frequent visitors; null = not answered'),
  ok_with_late_hours: z
    .boolean()
    .nullable()
    .describe('Okay with late hours; null = not answered'),
  workplace: z.string().nullable().describe('Workplace or university'),
  rating_value: z
    .number()
    .min(0)
    .max(5)
    .nullable()
    .describe('Cached person rating (0.00 to 5.00)'),
  profile_languages: z
    .array(ProfileLanguageSchema)
    .describe('Spoken languages'),
  compatibility_score: z
    .number()
    .int()
    .min(0)
    .max(100)
    .nullable()
    .describe(
      'Compatibility score (0-100) against the caller profile, or null when no comparable preferences exist',
    ),
  matched_preferences: z
    .array(z.string())
    .describe('Preference or attribute keys that match the caller profile'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last-update timestamp'),
});

export class MatchPersonItemDto extends createZodDto(MatchPersonItemSchema) {}

export const MatchPeopleResponseSchema = z.object({
  items: z
    .array(MatchPersonItemSchema)
    .describe('Public user profiles with compatibility matching metadata'),
  next_cursor: MatchPeopleCursorSchema.nullable().describe(
    'Cursor for fetching the next page, or null when exhausted',
  ),
  has_more: z
    .boolean()
    .describe('Whether more matching profiles exist beyond this page'),
});

export class MatchPeopleResponseDto extends createZodDto(
  MatchPeopleResponseSchema,
) {}
