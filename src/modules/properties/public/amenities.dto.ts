import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const AmenityIdParamSchema = z.object({
  amenityId: z
    .string()
    .trim()
    .regex(/^[1-9]\d*$/, 'Must be a positive integer ID.')
    .describe('Catalog amenity ID'),
});

export class AmenityIdParamDto extends createZodDto(AmenityIdParamSchema) {}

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
