import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import {
  listing_status,
  payment_frequency,
  rental_mode,
} from '../../../../../generated/prisma/enums.js';
import {
  KeysetAfterIdField,
  KeysetAfterRatingField,
  KeysetCursorRatingField,
  KeysetLimitSchema,
  PositiveNumericIdSchema,
  SortDirectionSchema,
  createKeysetTimestampField,
  hasCompleteCursorPair,
  keysetCursorPairError,
} from '../../../../../shared/schemas/common.schemas.js';

const QueryBooleanSchema = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');

const AmenityIdsQuerySchema = z
  .union([z.string(), z.array(z.string())])
  .transform((raw) => {
    const tokens = Array.isArray(raw)
      ? raw.flatMap((entry) => entry.split(','))
      : raw.split(',');
    return Array.from(new Set(tokens.map((token) => token.trim())));
  })
  .pipe(
    z
      .array(PositiveNumericIdSchema)
      .min(1, 'amenity_ids must contain at least one ID.')
      .max(20, 'amenity_ids may contain at most 20 IDs.'),
  );

function filterTextSchema(max: number, label: string) {
  return z
    .string()
    .trim()
    .min(1, `${label} filter cannot be empty.`)
    .max(max, `${label} filter must be at most ${max} characters.`);
}

// =========================================================
// Search Query Schemas & DTOs
// =========================================================

export const SearchListingsQuerySchema = z
  .object({
    city: filterTextSchema(100, 'City')
      .optional()
      .describe('Optional case-insensitive city filter'),
    neighborhood: filterTextSchema(100, 'Neighborhood')
      .optional()
      .describe('Optional case-insensitive neighborhood filter'),
    rental_mode: z
      .enum(rental_mode)
      .optional()
      .describe('Optional filter by rental mode'),
    payment_frequency: z
      .enum(payment_frequency)
      .optional()
      .describe('Optional filter by payment frequency'),
    min_rent: z.coerce
      .number()
      .min(0, 'min_rent cannot be negative.')
      .max(99999999.99, 'min_rent must be at most 99999999.99.')
      .optional()
      .describe('Optional minimum rent (inclusive)'),
    max_rent: z.coerce
      .number()
      .min(0, 'max_rent cannot be negative.')
      .max(99999999.99, 'max_rent must be at most 99999999.99.')
      .optional()
      .describe('Optional maximum rent (inclusive)'),
    furnished: QueryBooleanSchema.optional().describe(
      'Optional furnished filter (true or false)',
    ),
    amenity_ids: AmenityIdsQuerySchema.optional().describe(
      'Optional amenity IDs (comma-separated or repeated) that the apartment must include',
    ),
    has_private_bathroom: QueryBooleanSchema.optional().describe(
      'Optional filter for private-room listings with or without a private bathroom',
    ),
    min_bedrooms: z.coerce
      .number()
      .int('min_bedrooms must be an integer.')
      .min(0, 'min_bedrooms cannot be negative.')
      .max(50, 'min_bedrooms must be at most 50.')
      .optional()
      .describe('Optional minimum apartment bedroom count (inclusive)'),
    min_bathrooms: z.coerce
      .number()
      .int('min_bathrooms must be an integer.')
      .min(0, 'min_bathrooms cannot be negative.')
      .max(50, 'min_bathrooms must be at most 50.')
      .optional()
      .describe('Optional minimum apartment bathroom count (inclusive)'),
    min_rating: z.coerce
      .number()
      .min(0, 'min_rating cannot be negative.')
      .max(5, 'min_rating must be at most 5.')
      .optional()
      .describe('Optional minimum apartment rating (0.00-5.00, inclusive)'),
    max_rating: z.coerce
      .number()
      .min(0, 'max_rating cannot be negative.')
      .max(5, 'max_rating must be at most 5.')
      .optional()
      .describe('Optional maximum apartment rating (0.00-5.00, inclusive)'),
    sort_by: z
      .enum(['published_at', 'rating'])
      .optional()
      .describe(
        "Sort field ('published_at' or 'rating'; defaults to 'published_at')",
      ),
    sort_dir: SortDirectionSchema.optional(),
    q: filterTextSchema(150, 'Search query')
      .optional()
      .describe(
        'Case-insensitive search across listing title, description, city, and neighborhood',
      ),
    after_published_at: createKeysetTimestampField('after_published_at'),
    after_id: KeysetAfterIdField,
    after_rating: KeysetAfterRatingField,
    limit: KeysetLimitSchema,
  })
  .refine(
    (query) => hasCompleteCursorPair(query.after_published_at, query.after_id),
    keysetCursorPairError('after_published_at'),
  )
  .refine(
    (query) =>
      query.min_rent === undefined ||
      query.max_rent === undefined ||
      query.min_rent <= query.max_rent,
    {
      message: 'min_rent must be less than or equal to max_rent.',
      path: ['max_rent'],
    },
  )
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
      (query.after_published_at !== undefined) ===
        (query.after_rating !== undefined),
    {
      message:
        'after_rating, after_published_at, and after_id must be provided together when sort_by is rating.',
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

export class SearchListingsQueryDto extends createZodDto(
  SearchListingsQuerySchema,
) {}

// =========================================================
// Search Response Schemas & DTOs
// =========================================================

export const SearchPublishedCursorSchema = z.object({
  after_published_at: z
    .string()
    .datetime()
    .describe('Cursor published_at timestamp for fetching the next page'),
  after_id: z
    .string()
    .describe('Cursor listing ID tie-breaker for the next page'),
  after_rating: KeysetCursorRatingField,
});

export const SearchListingPhotoSchema = z.object({
  photo_id: z.string().describe('Apartment photo ID'),
  apartment_id: z.string().describe('Owning apartment ID'),
  photo_url: z.string().describe('CDN photo URL'),
  caption: z.string().nullable().describe('Optional photo caption'),
  display_order: z.number().int().nonnegative().describe('Display sort order'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last update timestamp'),
});

export const SearchListingApartmentSchema = z.object({
  apartment_id: z.string().describe('Apartment ID'),
  neighborhood: z.string().describe('Neighborhood'),
  city: z.string().describe('City'),
  floor_number: z.number().int().describe('Floor number'),
  total_area_m2: z.number().describe('Total apartment area in square meters'),
  bedroom_count: z.number().int().nonnegative().describe('Bedroom count'),
  bathroom_count: z.number().int().nonnegative().describe('Bathroom count'),
  furnished: z.boolean().describe('Apartment furnished flag'),
  rating: z
    .number()
    .nullable()
    .describe('Aggregate apartment rating (0.00-5.00 or null)'),
  photos: z
    .array(SearchListingPhotoSchema)
    .describe('Ordered apartment photos'),
});

export const SearchListingRoomSchema = z.object({
  apartment_id: z.string().describe('Parent apartment ID'),
  room_number: z.number().int().positive().describe('Room number'),
  capacity: z.number().int().describe('Room capacity (fixed at 1)'),
  area_m2: z
    .number()
    .nullable()
    .describe('Room area in square meters, or null'),
  has_private_bathroom: z
    .boolean()
    .describe('Whether the room has a private bathroom'),
  furnished: z.boolean().describe('Whether the room is furnished'),
  description: z.string().nullable().describe('Optional room description'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last update timestamp'),
});

export const SearchListingItemSchema = z.object({
  listing_id: z.string().describe('Listing ID'),
  apartment_id: z.string().describe('Parent apartment ID'),
  room_number: z
    .number()
    .int()
    .positive()
    .nullable()
    .describe('Private room number, or null for whole apartment mode'),
  title: z.string().describe('Listing headline'),
  rental_mode: z.enum(rental_mode).describe('Rental format'),
  description: z.string().describe('Listing description'),
  rent: z.number().nonnegative().describe('Advertised rent amount'),
  deposit: z.number().nonnegative().describe('Security deposit amount'),
  payment_frequency: z
    .enum(payment_frequency)
    .describe('Rent payment frequency'),
  rules: z.string().nullable().describe('House rules, if specified'),
  listing_status: z.enum(listing_status).describe('Publication status'),
  published_at: z
    .string()
    .datetime()
    .nullable()
    .describe('UTC timestamp when listing was published'),
  paused_at: z
    .string()
    .datetime()
    .nullable()
    .describe('UTC timestamp when listing was paused, or null'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last update timestamp'),
  apartment: SearchListingApartmentSchema.describe(
    'Public apartment summary (excludes private landlord contact details)',
  ),
  room: SearchListingRoomSchema.nullable().describe(
    'Private room details when rental_mode is rooms, otherwise null',
  ),
});

export class SearchListingItemDto extends createZodDto(
  SearchListingItemSchema,
) {}

export const SearchListingsResponseSchema = z.object({
  items: z
    .array(SearchListingItemSchema)
    .describe('Published listings matching search criteria'),
  next_cursor: SearchPublishedCursorSchema.nullable().describe(
    'Cursor for the next page, or null when no more items exist',
  ),
  has_more: z.boolean().describe('Whether another page is available'),
});

export class SearchListingsResponseDto extends createZodDto(
  SearchListingsResponseSchema,
) {}
