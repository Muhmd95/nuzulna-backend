import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import {
  listing_status,
  payment_frequency,
  rental_mode,
} from '../../../../../generated/prisma/enums.js';

// =========================================================
// Shared Param, Filter & Keyset Pagination Schemas
// =========================================================

export const BigIntIdStringSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d*$/, 'ID must be a positive integer string.');

const QueryBooleanSchema = z.stringbool({
  truthy: ['true'],
  falsy: ['false'],
});

const LimitField = z.coerce
  .number()
  .int('Limit must be an integer.')
  .min(1, 'Limit must be at least 1.')
  .max(100, 'Limit must be at most 100.')
  .default(25)
  .describe('Maximum number of items to return (1-100)');

const KeysetPaginationFields = {
  after_created_at: z
    .string()
    .trim()
    .datetime('after_created_at must be a valid ISO-8601 UTC timestamp.')
    .optional()
    .describe('Cursor timestamp from the previous page last item'),
  after_id: BigIntIdStringSchema.optional().describe(
    'Cursor ID tie-breaker from the previous page last item',
  ),
  limit: LimitField,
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

const PublishedKeysetPaginationFields = {
  after_published_at: z
    .string()
    .trim()
    .datetime('after_published_at must be a valid ISO-8601 UTC timestamp.')
    .optional()
    .describe('Cursor published_at timestamp from the previous page last item'),
  after_id: BigIntIdStringSchema.optional().describe(
    'Cursor listing ID tie-breaker from the previous page last item',
  ),
  limit: LimitField,
};

function hasCompletePublishedKeysetCursor(query: {
  readonly after_published_at?: string | undefined;
  readonly after_id?: string | undefined;
}): boolean {
  return (
    (query.after_published_at === undefined) === (query.after_id === undefined)
  );
}

const PUBLISHED_KEYSET_CURSOR_PAIR_ERROR = {
  message: 'after_published_at and after_id must be provided together.',
  path: ['after_id'],
};

export const KeysetCursorSchema = z.object({
  after_created_at: z
    .string()
    .datetime()
    .describe('Cursor timestamp for fetching the next page'),
  after_id: z.string().describe('Cursor ID tie-breaker for the next page'),
});

export const PublishedKeysetCursorSchema = z.object({
  after_published_at: z
    .string()
    .datetime()
    .describe('Cursor published_at timestamp for fetching the next page'),
  after_id: z.string().describe('Cursor ID tie-breaker for the next page'),
});

export const ListingIdParamSchema = z.object({
  listingId: BigIntIdStringSchema.describe('Listing ID'),
});

export class ListingIdParamDto extends createZodDto(ListingIdParamSchema) {}

export const ApartmentIdParamSchema = z.object({
  apartmentId: BigIntIdStringSchema.describe('Apartment ID'),
});

export class ApartmentIdParamDto extends createZodDto(ApartmentIdParamSchema) {}

// =========================================================
// Listing Mutation Schemas & DTOs
// =========================================================

const ListingMutableFields = {
  title: z
    .string()
    .trim()
    .min(1, 'Title is required.')
    .max(200, 'Title must be at most 200 characters.')
    .describe('Listing headline'),
  description: z
    .string()
    .trim()
    .min(1, 'Description is required.')
    .max(5000, 'Description must be at most 5000 characters.')
    .describe('Detailed listing description'),
  rent: z
    .number()
    .min(0, 'Rent cannot be negative.')
    .max(99999999.99, 'Rent must be at most 99999999.99.')
    .describe('Advertised rent amount (>= 0)'),
  deposit: z
    .number()
    .min(0, 'Deposit cannot be negative.')
    .max(99999999.99, 'Deposit must be at most 99999999.99.')
    .describe('Required security deposit (>= 0)'),
  payment_frequency: z
    .enum(payment_frequency)
    .describe('Rent payment cadence (monthly, quarterly, annually)'),
  rules: z
    .string()
    .trim()
    .min(1, 'Rules cannot be empty.')
    .max(3000, 'Rules must be at most 3000 characters.')
    .describe('Optional house rules (smoking, guests, quiet hours)'),
};

export const CreateListingSchema = z
  .object({
    apartment_id: BigIntIdStringSchema.describe('Target verified apartment ID'),
    rental_mode: z
      .enum(rental_mode)
      .describe('Rental format: whole apartment or private room'),
    room_number: z
      .number()
      .int('room_number must be an integer.')
      .positive('room_number must be a positive integer.')
      .optional()
      .describe(
        'Private room number (required for rooms mode, omitted for whole)',
      ),
    title: ListingMutableFields.title,
    description: ListingMutableFields.description,
    rent: ListingMutableFields.rent,
    deposit: ListingMutableFields.deposit,
    payment_frequency: ListingMutableFields.payment_frequency.default(
      payment_frequency.monthly,
    ),
    rules: ListingMutableFields.rules.optional(),
  })
  .refine(
    (data) =>
      (data.rental_mode === rental_mode.whole &&
        data.room_number === undefined) ||
      (data.rental_mode === rental_mode.rooms &&
        data.room_number !== undefined),
    {
      message:
        'room_number is required when rental_mode is rooms and must be omitted when rental_mode is whole.',
      path: ['room_number'],
    },
  );

export class CreateListingDto extends createZodDto(CreateListingSchema) {}

export const UpdateListingSchema = z
  .object({
    title: ListingMutableFields.title.optional(),
    description: ListingMutableFields.description.optional(),
    rent: ListingMutableFields.rent.optional(),
    deposit: ListingMutableFields.deposit.optional(),
    payment_frequency: ListingMutableFields.payment_frequency.optional(),
    rules: ListingMutableFields.rules.nullable().optional(),
  })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update.',
  });

export class UpdateListingDto extends createZodDto(UpdateListingSchema) {}

export const UpdateListingStatusSchema = z.object({
  listing_status: z
    .enum(listing_status)
    .describe('Target listing status (published, paused, archived)'),
});

export class UpdateListingStatusDto extends createZodDto(
  UpdateListingStatusSchema,
) {}

// =========================================================
// Listing Query Schemas & DTOs
// =========================================================

export const ListMyListingsQuerySchema = z
  .object({
    listing_status: z
      .enum(listing_status)
      .optional()
      .describe('Optional filter by listing status'),
    rental_mode: z
      .enum(rental_mode)
      .optional()
      .describe('Optional filter by rental mode'),
    apartment_id: BigIntIdStringSchema.optional().describe(
      'Optional filter by owned apartment ID',
    ),
    ...KeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListMyListingsQueryDto extends createZodDto(
  ListMyListingsQuerySchema,
) {}

export const ListApartmentListingsQuerySchema = z
  .object({
    rental_mode: z
      .enum(rental_mode)
      .optional()
      .describe('Optional filter by rental mode'),
    ...KeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListApartmentListingsQueryDto extends createZodDto(
  ListApartmentListingsQuerySchema,
) {}

export const ListModerationListingsQuerySchema = z
  .object({
    listing_status: z
      .enum(listing_status)
      .optional()
      .describe('Optional filter by listing status'),
    rental_mode: z
      .enum(rental_mode)
      .optional()
      .describe('Optional filter by rental mode'),
    apartment_id: BigIntIdStringSchema.optional().describe(
      'Optional filter by apartment ID',
    ),
    landlord_id: BigIntIdStringSchema.optional().describe(
      'Optional filter by owning landlord ID',
    ),
    created_from: z
      .string()
      .trim()
      .datetime('created_from must be a valid ISO-8601 UTC timestamp.')
      .optional()
      .describe('Optional lower bound (inclusive) on created_at'),
    created_to: z
      .string()
      .trim()
      .datetime('created_to must be a valid ISO-8601 UTC timestamp.')
      .optional()
      .describe('Optional upper bound (inclusive) on created_at'),
    ...KeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR)
  .refine(
    (query) =>
      !query.created_from ||
      !query.created_to ||
      new Date(query.created_from) <= new Date(query.created_to),
    {
      message: 'created_from must be less than or equal to created_to.',
      path: ['created_to'],
    },
  );

export class ListModerationListingsQueryDto extends createZodDto(
  ListModerationListingsQuerySchema,
) {}

export const ListPublicListingsQuerySchema = z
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
    ...PublishedKeysetPaginationFields,
  })
  .refine(hasCompletePublishedKeysetCursor, PUBLISHED_KEYSET_CURSOR_PAIR_ERROR)
  .refine(
    (query) =>
      query.min_rent === undefined ||
      query.max_rent === undefined ||
      query.min_rent <= query.max_rent,
    {
      message: 'min_rent must be less than or equal to max_rent.',
      path: ['max_rent'],
    },
  );

export class ListPublicListingsQueryDto extends createZodDto(
  ListPublicListingsQuerySchema,
) {}

// =========================================================
// Listing Response Schemas & DTOs
// =========================================================

export const ListingSummarySchema = z.object({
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
});

export class ListingResponseDto extends createZodDto(ListingSummarySchema) {}

export const ListListingsResponseSchema = z.object({
  items: z.array(ListingSummarySchema).describe('Listings page'),
  next_cursor: KeysetCursorSchema.nullable().describe(
    'Cursor for the next page, or null when no more items exist',
  ),
});

export class ListListingsResponseDto extends createZodDto(
  ListListingsResponseSchema,
) {}

export const ListingPhotoSummarySchema = z.object({
  photo_id: z.string().describe('Apartment photo ID'),
  apartment_id: z.string().describe('Owning apartment ID'),
  photo_url: z.string().describe('CDN photo URL'),
  caption: z.string().nullable().describe('Optional photo caption'),
  display_order: z.number().int().nonnegative().describe('Display sort order'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last update timestamp'),
});

export const ListingRoomSummarySchema = z.object({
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

export const ListingAmenityItemSchema = z.object({
  amenity_id: z.string().describe('Catalog amenity ID'),
  name: z.string().describe('Amenity name'),
  category: z.string().nullable().describe('Amenity category'),
  quantity: z.number().int().min(1).describe('Amenity quantity'),
});

export const PublicListingApartmentSummarySchema = z.object({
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
    .array(ListingPhotoSummarySchema)
    .describe('Ordered apartment photos'),
});

export const PublicListingSummarySchema = ListingSummarySchema.extend({
  apartment: PublicListingApartmentSummarySchema.describe(
    'Public apartment summary (excludes private landlord contact details)',
  ),
  room: ListingRoomSummarySchema.nullable().describe(
    'Private room details when rental_mode is rooms, otherwise null',
  ),
});

export class PublicListingSummaryDto extends createZodDto(
  PublicListingSummarySchema,
) {}

export const ListPublicListingsResponseSchema = z.object({
  items: z
    .array(PublicListingSummarySchema)
    .describe('Published listings catalog page'),
  next_cursor: PublishedKeysetCursorSchema.nullable().describe(
    'Cursor for the next page, or null when no more items exist',
  ),
});

export class ListPublicListingsResponseDto extends createZodDto(
  ListPublicListingsResponseSchema,
) {}

export const ListingDetailApartmentSchema =
  PublicListingApartmentSummarySchema.extend({
    street_address: z.string().describe('Street address'),
    latitude: z.number().describe('Geographic latitude'),
    longitude: z.number().describe('Geographic longitude'),
    amenities: z
      .array(ListingAmenityItemSchema)
      .describe('Linked apartment amenities with quantities'),
  });

export const ListingDetailResponseSchema = ListingSummarySchema.extend({
  apartment: ListingDetailApartmentSchema.describe(
    'Full public apartment specifications, photos, and amenities',
  ),
  room: ListingRoomSummarySchema.nullable().describe(
    'Private room details when rental_mode is rooms, otherwise null',
  ),
});

export class ListingDetailResponseDto extends createZodDto(
  ListingDetailResponseSchema,
) {}
