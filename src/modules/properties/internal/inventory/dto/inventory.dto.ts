import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';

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
  limit: z.coerce
    .number()
    .int('Limit must be an integer.')
    .min(1, 'Limit must be at least 1.')
    .max(100, 'Limit must be at most 100.')
    .default(25)
    .describe('Maximum number of items to return (1-100)'),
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

export const KeysetPaginationQuerySchema = z
  .object(KeysetPaginationFields)
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export const KeysetCursorSchema = z.object({
  after_created_at: z
    .string()
    .datetime()
    .describe('Cursor timestamp for fetching the next page'),
  after_id: z.string().describe('Cursor ID tie-breaker for the next page'),
});

export const ApartmentIdParamSchema = z.object({
  apartmentId: BigIntIdStringSchema.describe('Apartment ID'),
});

export class ApartmentIdParamDto extends createZodDto(ApartmentIdParamSchema) {}

export const RoomParamsSchema = ApartmentIdParamSchema.extend({
  roomNumber: z.coerce
    .number()
    .int('Room number must be an integer.')
    .positive('Room number must be a positive integer.')
    .describe('Private room number within the apartment'),
});

export class RoomParamsDto extends createZodDto(RoomParamsSchema) {}

export const PhotoIdParamSchema = ApartmentIdParamSchema.extend({
  photoId: BigIntIdStringSchema.describe('Apartment photo ID'),
});

export class PhotoIdParamDto extends createZodDto(PhotoIdParamSchema) {}

export const AmenityIdParamSchema = z.object({
  amenityId: BigIntIdStringSchema.describe('Catalog amenity ID'),
});

export class AmenityIdParamDto extends createZodDto(AmenityIdParamSchema) {}

export const ApartmentAmenityParamsSchema = ApartmentIdParamSchema.extend({
  amenityId: BigIntIdStringSchema.describe('Catalog amenity ID'),
});

export class ApartmentAmenityParamsDto extends createZodDto(
  ApartmentAmenityParamsSchema,
) {}

// =========================================================
// Amenities Catalog DTOs
// =========================================================

export const ListAmenitiesQuerySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Name filter cannot be empty.')
      .max(100, 'Name filter must be at most 100 characters.')
      .optional()
      .describe('Optional case-insensitive partial match on amenity name'),
    category: z
      .string()
      .trim()
      .min(1, 'Category filter cannot be empty.')
      .max(50, 'Category filter must be at most 50 characters.')
      .optional()
      .describe('Optional case-insensitive match on amenity category'),
    ...KeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListAmenitiesQueryDto extends createZodDto(
  ListAmenitiesQuerySchema,
) {}

export const CreateAmenitySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Amenity name is required.')
    .max(100, 'Amenity name must be at most 100 characters.')
    .describe('Unique catalog amenity name'),
  category: z
    .string()
    .trim()
    .min(1, 'Category cannot be empty.')
    .max(50, 'Category must be at most 50 characters.')
    .optional()
    .describe('Optional amenity category (e.g., appliances, safety, comfort)'),
});

export class CreateAmenityDto extends createZodDto(CreateAmenitySchema) {}

export const UpdateAmenitySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Amenity name cannot be empty.')
      .max(100, 'Amenity name must be at most 100 characters.')
      .optional()
      .describe('Updated unique catalog amenity name'),
    category: z
      .string()
      .trim()
      .min(1, 'Category cannot be empty.')
      .max(50, 'Category must be at most 50 characters.')
      .nullable()
      .optional()
      .describe('Updated amenity category or null to clear'),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update.',
  });

export class UpdateAmenityDto extends createZodDto(UpdateAmenitySchema) {}

export const AmenitySummarySchema = z.object({
  amenity_id: z.string().describe('Catalog amenity ID'),
  name: z.string().describe('Amenity name'),
  category: z.string().nullable().describe('Amenity category'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last update timestamp'),
});

export class AmenityResponseDto extends createZodDto(AmenitySummarySchema) {}

export const ListAmenitiesResponseSchema = z.object({
  items: z.array(AmenitySummarySchema).describe('Catalog amenities page'),
  next_cursor: KeysetCursorSchema.nullable().describe(
    'Cursor for the next page, or null when no more items exist',
  ),
});

export class ListAmenitiesResponseDto extends createZodDto(
  ListAmenitiesResponseSchema,
) {}

// =========================================================
// Apartment Photos DTOs
// =========================================================

export const CreatePhotoUploadUrlSchema = z.object({
  content_type: z
    .enum(['image/jpeg', 'image/png', 'image/webp', 'image/avif'], {
      message:
        'content_type must be one of image/jpeg, image/png, image/webp, or image/avif.',
    })
    .describe('MIME type of the image to upload'),
  file_size_bytes: z
    .number()
    .int('file_size_bytes must be an integer.')
    .positive('file_size_bytes must be greater than 0.')
    .describe('Image file size in bytes'),
});

export class CreatePhotoUploadUrlDto extends createZodDto(
  CreatePhotoUploadUrlSchema,
) {}

export const PhotoUploadUrlResponseSchema = z.object({
  upload_url: z.string().url().describe('Presigned upload target URL'),
  photo_url: z
    .string()
    .describe('Object-storage key or URL to pass to POST /photos'),
  expires_at: z
    .string()
    .datetime()
    .describe('UTC expiration timestamp for the upload URL'),
});

export class PhotoUploadUrlResponseDto extends createZodDto(
  PhotoUploadUrlResponseSchema,
) {}

export const CreateApartmentPhotoSchema = z.object({
  photo_url: z
    .string()
    .trim()
    .min(1, 'photo_url is required.')
    .max(2048, 'photo_url must be at most 2048 characters.')
    .describe('Stored object-storage key or HTTPS URL of the photo'),
  caption: z
    .string()
    .trim()
    .min(1, 'Caption cannot be empty.')
    .max(255, 'Caption must be at most 255 characters.')
    .optional()
    .describe('Optional photo caption'),
  display_order: z
    .number()
    .int('display_order must be an integer.')
    .min(0, 'display_order must be at least 0.')
    .default(0)
    .describe('Zero-based display sort order'),
});

export class CreateApartmentPhotoDto extends createZodDto(
  CreateApartmentPhotoSchema,
) {}

export const UpdateApartmentPhotoSchema = z
  .object({
    caption: z
      .string()
      .trim()
      .min(1, 'Caption cannot be empty.')
      .max(255, 'Caption must be at most 255 characters.')
      .nullable()
      .optional()
      .describe('Updated photo caption or null to clear'),
    display_order: z
      .number()
      .int('display_order must be an integer.')
      .min(0, 'display_order must be at least 0.')
      .optional()
      .describe('Updated zero-based display sort order'),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update.',
  });

export class UpdateApartmentPhotoDto extends createZodDto(
  UpdateApartmentPhotoSchema,
) {}

export const ReorderApartmentPhotoItemSchema = z.object({
  photo_id: BigIntIdStringSchema.describe('Target apartment photo ID'),
  display_order: z
    .number()
    .int('display_order must be an integer.')
    .min(0, 'display_order must be at least 0.')
    .describe('New zero-based display sort order'),
});

export const ReorderApartmentPhotosSchema = z
  .object({
    items: z
      .array(ReorderApartmentPhotoItemSchema)
      .min(1, 'At least one photo reorder item is required.')
      .max(100, 'Cannot reorder more than 100 photos in one request.')
      .describe('Ordered photo display assignments'),
  })
  .refine(
    (data) =>
      new Set(data.items.map((item) => item.photo_id)).size ===
      data.items.length,
    {
      message: 'Duplicate photo_id entries are not allowed.',
      path: ['items'],
    },
  );

export class ReorderApartmentPhotosDto extends createZodDto(
  ReorderApartmentPhotosSchema,
) {}

export const ApartmentPhotoSummarySchema = z.object({
  photo_id: z.string().describe('Apartment photo ID'),
  apartment_id: z.string().describe('Owning apartment ID'),
  photo_url: z.string().describe('Stored object-storage key or URL'),
  caption: z.string().nullable().describe('Optional photo caption'),
  display_order: z.number().int().nonnegative().describe('Display sort order'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last update timestamp'),
});

export class ApartmentPhotoResponseDto extends createZodDto(
  ApartmentPhotoSummarySchema,
) {}

export const ListApartmentPhotosResponseSchema = z.object({
  items: z
    .array(ApartmentPhotoSummarySchema)
    .describe('Apartment photos ordered by display_order ASC, id ASC'),
});

export class ListApartmentPhotosResponseDto extends createZodDto(
  ListApartmentPhotosResponseSchema,
) {}

// =========================================================
// Private Rooms DTOs
// =========================================================

const RoomOptionalFields = {
  area_m2: z
    .number()
    .positive('area_m2 must be greater than 0.')
    .max(999999.99, 'area_m2 must be at most 999999.99.')
    .describe('Private room area in square meters'),
  has_private_bathroom: z
    .boolean()
    .describe('Whether the private room has an attached bathroom'),
  furnished: z.boolean().describe('Whether the private room is furnished'),
  description: z
    .string()
    .trim()
    .min(1, 'Description cannot be empty.')
    .max(2000, 'Description must be at most 2000 characters.')
    .describe('Optional private room description'),
};

export const CreateRoomSchema = z.object({
  room_number: z
    .number()
    .int('room_number must be an integer.')
    .positive('room_number must be a positive integer.')
    .describe('Positive room number unique within the apartment'),
  area_m2: RoomOptionalFields.area_m2.optional(),
  has_private_bathroom: RoomOptionalFields.has_private_bathroom.default(false),
  furnished: RoomOptionalFields.furnished.default(true),
  description: RoomOptionalFields.description.optional(),
});

export class CreateRoomDto extends createZodDto(CreateRoomSchema) {}

export const UpdateRoomSchema = z
  .object({
    area_m2: RoomOptionalFields.area_m2.nullable().optional(),
    has_private_bathroom: RoomOptionalFields.has_private_bathroom.optional(),
    furnished: RoomOptionalFields.furnished.optional(),
    description: RoomOptionalFields.description.nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update.',
  });

export class UpdateRoomDto extends createZodDto(UpdateRoomSchema) {}

export const RoomSummarySchema = z.object({
  apartment_id: z.string().describe('Parent apartment ID'),
  room_number: z.number().int().positive().describe('Room number'),
  capacity: z
    .number()
    .int()
    .describe('Room occupancy capacity (fixed at 1 for private bedrooms)'),
  area_m2: z
    .number()
    .nullable()
    .describe('Room area in square meters, or null if unspecified'),
  has_private_bathroom: z
    .boolean()
    .describe('Whether the room has an attached private bathroom'),
  furnished: z.boolean().describe('Whether the room is furnished'),
  description: z.string().nullable().describe('Optional room description'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last update timestamp'),
});

export class RoomResponseDto extends createZodDto(RoomSummarySchema) {}

export const ListRoomsResponseSchema = z.object({
  items: z
    .array(RoomSummarySchema)
    .describe('Private rooms ordered by room_number ASC'),
});

export class ListRoomsResponseDto extends createZodDto(
  ListRoomsResponseSchema,
) {}

// =========================================================
// Apartment Amenities DTOs
// =========================================================

export const ApartmentAmenityInputItemSchema = z.object({
  amenity_id: BigIntIdStringSchema.describe('Catalog amenity ID'),
  quantity: z
    .number()
    .int('quantity must be an integer.')
    .min(1, 'quantity must be at least 1.')
    .default(1)
    .describe('Quantity of this amenity in the apartment (>= 1)'),
});

export const ReplaceApartmentAmenitiesSchema = z
  .object({
    items: z
      .array(ApartmentAmenityInputItemSchema)
      .max(100, 'Cannot attach more than 100 amenities in one request.')
      .describe('Full replacement set of amenities for the apartment'),
  })
  .refine(
    (data) =>
      new Set(data.items.map((item) => item.amenity_id)).size ===
      data.items.length,
    {
      message: 'Duplicate amenity_id entries are not allowed.',
      path: ['items'],
    },
  );

export class ReplaceApartmentAmenitiesDto extends createZodDto(
  ReplaceApartmentAmenitiesSchema,
) {}

const ApartmentAmenityQuantitySchema = z.object({
  quantity: z
    .number()
    .int('quantity must be an integer.')
    .min(1, 'quantity must be at least 1.')
    .describe('Quantity of this amenity in the apartment (>= 1)'),
});

export const UpsertApartmentAmenitySchema = ApartmentAmenityQuantitySchema;

export class UpsertApartmentAmenityDto extends createZodDto(
  UpsertApartmentAmenitySchema,
) {}

export const UpdateApartmentAmenitySchema = ApartmentAmenityQuantitySchema;

export class UpdateApartmentAmenityDto extends createZodDto(
  UpdateApartmentAmenitySchema,
) {}

export const ApartmentAmenityItemSchema = z.object({
  amenity_id: z.string().describe('Catalog amenity ID'),
  name: z.string().describe('Amenity name'),
  category: z.string().nullable().describe('Amenity category'),
  quantity: z.number().int().min(1).describe('Amenity quantity (>= 1)'),
});

export const ApartmentAmenityResponseSchema = ApartmentAmenityItemSchema.extend(
  {
    apartment_id: z.string().describe('Apartment ID'),
  },
);

export class ApartmentAmenityResponseDto extends createZodDto(
  ApartmentAmenityResponseSchema,
) {}

export const ListApartmentAmenitiesResponseSchema = z.object({
  items: z
    .array(ApartmentAmenityItemSchema)
    .describe('Amenities linked to the apartment'),
});

export class ListApartmentAmenitiesResponseDto extends createZodDto(
  ListApartmentAmenitiesResponseSchema,
) {}

// =========================================================
// Apartments DTOs
// =========================================================

const ApartmentMutableFields = {
  neighborhood: z
    .string()
    .trim()
    .min(1, 'Neighborhood is required.')
    .max(100, 'Neighborhood must be at most 100 characters.')
    .describe('Neighborhood name'),
  city: z
    .string()
    .trim()
    .min(1, 'City is required.')
    .max(100, 'City must be at most 100 characters.')
    .describe('City name'),
  street_address: z
    .string()
    .trim()
    .min(1, 'Street address is required.')
    .max(255, 'Street address must be at most 255 characters.')
    .describe('Street address'),
  latitude: z
    .number()
    .min(-90, 'Latitude must be between -90 and 90.')
    .max(90, 'Latitude must be between -90 and 90.')
    .describe('Geographic latitude in decimal degrees [-90, 90]'),
  longitude: z
    .number()
    .min(-180, 'Longitude must be between -180 and 180.')
    .max(180, 'Longitude must be between -180 and 180.')
    .describe('Geographic longitude in decimal degrees [-180, 180]'),
  floor_number: z
    .number()
    .int('Floor number must be an integer.')
    .describe('Floor number'),
  total_area_m2: z
    .number()
    .positive('Total area must be greater than 0.')
    .max(999999.99, 'Total area must be at most 999999.99.')
    .describe('Total apartment area in square meters'),
  bedroom_count: z
    .number()
    .int('Bedroom count must be an integer.')
    .min(0, 'Bedroom count cannot be negative.')
    .describe('Number of bedrooms (>= 0)'),
  bathroom_count: z
    .number()
    .int('Bathroom count must be an integer.')
    .min(0, 'Bathroom count cannot be negative.')
    .describe('Number of bathrooms (>= 0)'),
  furnished: z.boolean().describe('Whether the apartment is furnished'),
};

export const CreateApartmentSchema = z.object({
  ...ApartmentMutableFields,
  bedroom_count: ApartmentMutableFields.bedroom_count.default(0),
  bathroom_count: ApartmentMutableFields.bathroom_count.default(1),
  furnished: ApartmentMutableFields.furnished.default(true),
});

export class CreateApartmentDto extends createZodDto(CreateApartmentSchema) {}

export const UpdateApartmentSchema = z
  .object(ApartmentMutableFields)
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update.',
  });

export class UpdateApartmentDto extends createZodDto(UpdateApartmentSchema) {}

const ApartmentFilterFields = {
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
  furnished: QueryBooleanSchema.optional().describe(
    'Optional furnished filter (true or false)',
  ),
};

export const ListMyApartmentsQuerySchema = z
  .object({
    ...ApartmentFilterFields,
    ...KeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListMyApartmentsQueryDto extends createZodDto(
  ListMyApartmentsQuerySchema,
) {}

export const ListApartmentsQuerySchema = z
  .object({
    landlord_id: BigIntIdStringSchema.optional().describe(
      'Optional owning landlord ID filter',
    ),
    ...ApartmentFilterFields,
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

export class ListApartmentsQueryDto extends createZodDto(
  ListApartmentsQuerySchema,
) {}

export const ApartmentSummarySchema = z.object({
  apartment_id: z.string().describe('Apartment ID'),
  landlord_id: z.string().describe('Owning landlord user ID'),
  neighborhood: z.string().describe('Neighborhood'),
  city: z.string().describe('City'),
  street_address: z.string().describe('Street address'),
  latitude: z.number().describe('Geographic latitude'),
  longitude: z.number().describe('Geographic longitude'),
  floor_number: z.number().int().describe('Floor number'),
  total_area_m2: z.number().describe('Total area in square meters'),
  bedroom_count: z.number().int().nonnegative().describe('Bedroom count'),
  bathroom_count: z.number().int().nonnegative().describe('Bathroom count'),
  furnished: z.boolean().describe('Furnished flag'),
  rating: z
    .number()
    .nullable()
    .describe('Cached aggregate rating (0.00-5.00 or null)'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last update timestamp'),
});

export class ApartmentResponseDto extends createZodDto(
  ApartmentSummarySchema,
) {}

export const ApartmentDetailResponseSchema = ApartmentSummarySchema.extend({
  photos: z
    .array(ApartmentPhotoSummarySchema)
    .describe('Ordered apartment photos'),
  rooms: z
    .array(RoomSummarySchema)
    .describe('Private rooms ordered by room_number ASC'),
  amenities: z
    .array(ApartmentAmenityItemSchema)
    .describe('Linked amenities with quantities'),
});

export class ApartmentDetailResponseDto extends createZodDto(
  ApartmentDetailResponseSchema,
) {}

export const ListApartmentsResponseSchema = z.object({
  items: z.array(ApartmentSummarySchema).describe('Apartments page'),
  next_cursor: KeysetCursorSchema.nullable().describe(
    'Cursor for the next page, or null when no more items exist',
  ),
});

export class ListApartmentsResponseDto extends createZodDto(
  ListApartmentsResponseSchema,
) {}
