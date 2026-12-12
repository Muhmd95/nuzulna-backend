import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { languages } from '../../../../../generated/prisma/enums.js';

const PositiveNumericIdSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d*$/, 'ID must be a positive integer string.');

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
    q: filterTextSchema(150, 'Search query')
      .optional()
      .describe(
        'Case-insensitive search across display name, location, workplace, and bio',
      ),
    after_created_at: z
      .string()
      .datetime()
      .optional()
      .describe('Keyset cursor: created_at of the last item on previous page'),
    after_user_id: PositiveNumericIdSchema.optional().describe(
      'Keyset cursor: user_id of the last item on previous page',
    ),
    limit: z.coerce
      .number()
      .int()
      .min(1, 'Limit must be at least 1.')
      .max(50, 'Limit must be at most 50.')
      .default(20)
      .describe('Maximum number of profiles to return (1-50, default 20)'),
  })
  .refine(
    (data) =>
      (data.after_created_at === undefined) ===
      (data.after_user_id === undefined),
    {
      message:
        'after_created_at and after_user_id must be provided together for keyset pagination.',
      path: ['after_created_at'],
    },
  );

export class MatchPeopleQueryDto extends createZodDto(MatchPeopleQuerySchema) {}

// =========================================================
// Matching Response Schemas & DTOs
// =========================================================

export const MatchPeopleCursorSchema = z.object({
  after_created_at: z
    .string()
    .datetime()
    .describe('Cursor created_at for the next page'),
  after_user_id: z.string().describe('Cursor user_id for the next page'),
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
