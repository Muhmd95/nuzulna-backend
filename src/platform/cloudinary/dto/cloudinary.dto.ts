import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';

/**
 * Reusable Zod schema for validating stored Cloudinary `public_id` references.
 */
export const CloudinaryPublicIdSchema = z
  .string()
  .trim()
  .min(1, 'public_id is required.')
  .max(300, 'public_id must be at most 300 characters.')
  .refine(
    (value) => !value.includes('..') && !value.startsWith('/'),
    'public_id must not contain path traversal segments or a leading slash.',
  )
  .describe('Cloudinary asset public_id (e.g., nuzulna/apartments/42/apt_abc)');

/**
 * Reusable Zod schema for validating relative Cloudinary folder paths.
 */
export const CloudinaryFolderSchema = z
  .string()
  .trim()
  .min(1, 'folder is required.')
  .max(150, 'folder must be at most 150 characters.')
  .regex(
    /^[a-zA-Z0-9/_-]+$/,
    'folder may only contain letters, numbers, slashes, underscores, and hyphens.',
  )
  .refine(
    (value) =>
      !value.includes('..') && !value.startsWith('/') && !value.endsWith('/'),
    'folder must be a relative path without leading/trailing slashes or "..".',
  )
  .describe('Relative Cloudinary folder path');

/**
 * Reusable response schema/DTO returned when an image is uploaded to Cloudinary.
 */
export const UploadedImageSchema = z.object({
  public_id: z
    .string()
    .describe('Cloudinary asset public_id used for future deletion'),
  url: z
    .string()
    .url()
    .describe('Cloudinary HTTPS secure_url for image delivery'),
  width: z.number().int().nonnegative().describe('Image width in pixels'),
  height: z.number().int().nonnegative().describe('Image height in pixels'),
  format: z.string().describe('Stored image format in Cloudinary (e.g., webp)'),
  bytes: z.number().int().nonnegative().describe('Stored file size in bytes'),
});

export class UploadedImageDto extends createZodDto(UploadedImageSchema) {}

/**
 * Reusable schema/DTO representing a Cloudinary asset deletion result.
 */
export const DeletedImageResultSchema = z.object({
  public_id: z.string().describe('Cloudinary public_id targeted for deletion'),
  deleted: z
    .boolean()
    .describe('true when Cloudinary deleted the asset; false if not found'),
  result: z
    .string()
    .describe('Raw status returned by Cloudinary (e.g., ok, not found)'),
});

export class DeletedImageResultDto extends createZodDto(
  DeletedImageResultSchema,
) {}
