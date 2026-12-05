import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { languages } from '../../../../../generated/prisma/enums.js';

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
