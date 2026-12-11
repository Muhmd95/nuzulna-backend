import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import {
  landlord_owner_type,
  languages,
} from '../../../../../generated/prisma/enums.js';

const ProfileLanguageSchema = z
  .enum(languages)
  .describe('Spoken language code (english or arabic)');

export const ProfileLanguagesSchema = z
  .array(ProfileLanguageSchema)
  .max(2, 'At most 2 languages can be selected.')
  .refine(
    (items) => new Set(items).size === items.length,
    'Duplicate languages are not allowed.',
  )
  .describe('Spoken languages, replacing the previous set on PUT/PATCH');

function profileTextSchema(max: number, label: string) {
  return z
    .string()
    .trim()
    .min(1, `${label} must not be empty.`)
    .max(max, `${label} must be at most ${max} characters.`);
}

function nullableProfileTextSchema(max: number, label: string) {
  return profileTextSchema(max, label).nullable();
}

/** Tri-state living preference: true = okay, false = not okay, null = not answered. */
function livingPreferenceSchema(question: string) {
  return z
    .boolean()
    .nullable()
    .describe(`${question}; null means the user has not answered`);
}

const ProfilePhoneNumberSchema = z
  .string()
  .trim()
  .min(7, 'Phone number must be at least 7 characters.')
  .max(20, 'Phone number must be at most 20 characters.')
  .regex(
    /^[0-9+\-\s()]{7,20}$/,
    'Phone number may contain only digits, spaces, +, -, and parentheses.',
  )
  .nullable();

// =========================================================
// Self profile
// =========================================================

export const PutMyProfileSchema = z.object({
  display_name: profileTextSchema(100, 'Display name').describe(
    'Name shown on the profile; required to complete the profile',
  ),
  first_name: nullableProfileTextSchema(50, 'First name')
    .optional()
    .describe('Optional first name'),
  second_name: nullableProfileTextSchema(50, 'Second name')
    .optional()
    .describe('Optional second name'),
  about: nullableProfileTextSchema(2000, 'About')
    .optional()
    .describe('Optional profile bio'),
  location: nullableProfileTextSchema(150, 'Location')
    .optional()
    .describe('Optional city or area'),
  workplace: nullableProfileTextSchema(150, 'Workplace')
    .optional()
    .describe('Optional workplace or university'),
  is_public: z
    .boolean()
    .optional()
    .describe('Whether other users may see the full profile'),
  ok_with_smoking: livingPreferenceSchema(
    'Okay with smoking indoors',
  ).optional(),
  ok_with_pets: livingPreferenceSchema(
    'Okay with pets in the apartment',
  ).optional(),
  ok_with_guests: livingPreferenceSchema(
    'Okay with frequent visitors',
  ).optional(),
  ok_with_late_hours: livingPreferenceSchema('Okay with late hours').optional(),
  phone_number: ProfilePhoneNumberSchema.optional().describe(
    'Optional unique contact phone number',
  ),
  profile_languages: ProfileLanguagesSchema.optional().describe(
    'Spoken languages; omitted means an empty set on PUT',
  ),
});

export class PutMyProfileDto extends createZodDto(PutMyProfileSchema) {}

export const PatchMyProfileSchema = z
  .object({
    display_name: profileTextSchema(100, 'Display name')
      .optional()
      .describe('Name shown on the profile'),
    first_name: nullableProfileTextSchema(50, 'First name')
      .optional()
      .describe('Optional first name'),
    second_name: nullableProfileTextSchema(50, 'Second name')
      .optional()
      .describe('Optional second name'),
    about: nullableProfileTextSchema(2000, 'About')
      .optional()
      .describe('Optional profile bio'),
    location: nullableProfileTextSchema(150, 'Location')
      .optional()
      .describe('Optional city or area'),
    workplace: nullableProfileTextSchema(150, 'Workplace')
      .optional()
      .describe('Optional workplace or university'),
    is_public: z
      .boolean()
      .optional()
      .describe('Whether other users may see the full profile'),
    ok_with_smoking: livingPreferenceSchema(
      'Okay with smoking indoors',
    ).optional(),
    ok_with_pets: livingPreferenceSchema(
      'Okay with pets in the apartment',
    ).optional(),
    ok_with_guests: livingPreferenceSchema(
      'Okay with frequent visitors',
    ).optional(),
    ok_with_late_hours: livingPreferenceSchema(
      'Okay with late hours',
    ).optional(),
    phone_number: ProfilePhoneNumberSchema.optional().describe(
      'Optional unique contact phone number',
    ),
    profile_languages: ProfileLanguagesSchema.optional().describe(
      'Spoken languages; when provided, replaces the previous set',
    ),
  })
  .refine(
    (data) => Object.keys(data).length > 0,
    'At least one profile field must be provided.',
  );

export class PatchMyProfileDto extends createZodDto(PatchMyProfileSchema) {}

export const ProfileResponseSchema = z.object({
  user_id: z.string().describe('User ID owning the profile'),
  display_name: z.string().describe('Name shown on the profile'),
  first_name: z.string().nullable().describe('First name'),
  second_name: z.string().nullable().describe('Second name'),
  about: z.string().nullable().describe('Profile bio'),
  location: z.string().nullable().describe('City or area'),
  is_public: z
    .boolean()
    .describe('Whether other users may see the full profile'),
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
  phone_number: z
    .string()
    .nullable()
    .describe('Contact phone number stored on user account'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last-update timestamp'),
});

export class ProfileResponseDto extends createZodDto(ProfileResponseSchema) {}

// =========================================================
// Profile picture
// =========================================================

export const ProfilePictureResponseSchema = z.object({
  profile_picture_url: z
    .string()
    .nullable()
    .describe('Cloudinary HTTPS URL for the stored profile picture'),
  updated_at: z.string().datetime().describe('UTC last-update timestamp'),
});

export class ProfilePictureResponseDto extends createZodDto(
  ProfilePictureResponseSchema,
) {}

// =========================================================
// Housemate visibility & discovery
// =========================================================

const PositiveNumericIdSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d*$/, 'ID must be a positive integer string.');

const QueryBooleanSchema = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');

export const PatchMyHousemateSchema = z.object({
  open_to_housemates: z
    .boolean()
    .describe('Explicitly enable or disable housemate discovery'),
});

export class PatchMyHousemateDto extends createZodDto(PatchMyHousemateSchema) {}

export const UserIdParamSchema = z.object({
  userId: PositiveNumericIdSchema.describe('Target user ID'),
});

export class UserIdParamDto extends createZodDto(UserIdParamSchema) {}

export const ReducedProfileResponseSchema = ProfileResponseSchema.pick({
  user_id: true,
  display_name: true,
  is_public: true,
  profile_picture_url: true,
  rating_value: true,
});

export class ReducedProfileResponseDto extends createZodDto(
  ReducedProfileResponseSchema,
) {}

export const ListHousematesQuerySchema = z
  .object({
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
    location: profileTextSchema(150, 'Location')
      .optional()
      .describe('Filter by city or area substring (case-insensitive)'),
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

export class ListHousematesQueryDto extends createZodDto(
  ListHousematesQuerySchema,
) {}

export const HousematesCursorSchema = z.object({
  after_created_at: z
    .string()
    .datetime()
    .describe('Cursor created_at for the next page'),
  after_user_id: z.string().describe('Cursor user_id for the next page'),
});

export const ListHousematesResponseSchema = z.object({
  items: z
    .array(ProfileResponseSchema)
    .describe('Public profiles open to housemate discovery'),
  next_cursor: HousematesCursorSchema.nullable().describe(
    'Cursor for fetching the next page, or null when exhausted',
  ),
  has_more: z
    .boolean()
    .describe('Whether more matching profiles exist beyond this page'),
});

export class ListHousematesResponseDto extends createZodDto(
  ListHousematesResponseSchema,
) {}

// =========================================================
// Landlord self-service
// =========================================================

export const LandlordProfileResponseSchema = z.object({
  landlord_id: z.string().describe('Landlord ID (matches user_id)'),
  owner_type: z
    .enum(landlord_owner_type)
    .describe('Landlord ownership type (individual or agency)'),
  business_name: z
    .string()
    .nullable()
    .describe('Agency or business name when applicable'),
  business_phone: z.string().describe('Landlord business contact phone'),
  registration_no: z
    .string()
    .nullable()
    .describe('Optional commercial registration number'),
  about: z.string().nullable().describe('Optional landlord bio or description'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last-update timestamp'),
});

export class LandlordProfileResponseDto extends createZodDto(
  LandlordProfileResponseSchema,
) {}
