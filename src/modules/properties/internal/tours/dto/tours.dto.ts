import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { tour_status } from '../../../../../generated/prisma/enums.js';
import { PositiveNumericIdSchema } from '../../../../../shared/schemas/common.schemas.js';

export const NodeIdSchema = z
  .string()
  .trim()
  .regex(
    /^[a-zA-Z0-9_-]{1,100}$/,
    'node_id must be 1 to 100 characters of letters, numbers, underscores, or hyphens.',
  );

export const TourApartmentIdParamSchema = z.object({
  apartmentId: PositiveNumericIdSchema.describe('Apartment ID'),
});

export class TourApartmentIdParamDto extends createZodDto(
  TourApartmentIdParamSchema,
) {}

export const TourNodeParamsSchema = TourApartmentIdParamSchema.extend({
  nodeId: NodeIdSchema.describe('Virtual tour room node ID'),
});

export class TourNodeParamsDto extends createZodDto(TourNodeParamsSchema) {}

export const TourInitialViewSchema = z.object({
  yaw: z.number().min(0).max(360).describe('Initial horizontal angle (deg)'),
  pitch: z.number().min(-90).max(90).describe('Initial vertical angle (deg)'),
});

export const TourLinkSchema = z.object({
  node_id: NodeIdSchema.describe('Target room node ID'),
  yaw: z.number().min(0).max(360).describe('Horizontal link angle (deg)'),
  pitch: z.number().min(-90).max(90).describe('Vertical link angle (deg)'),
});

export const TourNodeSchema = z.object({
  id: NodeIdSchema.describe('Unique room node ID'),
  name: z
    .string()
    .trim()
    .min(2, 'Room name must be at least 2 characters.')
    .max(40, 'Room name must be at most 40 characters.')
    .describe('Display name of the room'),
  panorama: z.string().url().describe('Full 360 panorama image URL'),
  thumbnail: z.string().url().describe('Room thumbnail image URL'),
  width: z.number().int().positive().describe('Panorama width in pixels'),
  height: z.number().int().positive().describe('Panorama height in pixels'),
  initial_view: TourInitialViewSchema.default({ yaw: 0, pitch: 0 }).describe(
    'Default camera view when entering this room',
  ),
  links: z
    .array(TourLinkSchema)
    .max(50)
    .default([])
    .describe('Directional links to connected rooms'),
});

export type TourNodeDto = z.infer<typeof TourNodeSchema>;

export const SaveTourSchema = z.object({
  status: z
    .enum(tour_status)
    .describe('Tour publication status (draft or published)'),
  start_node: NodeIdSchema.nullable()
    .optional()
    .describe('Starting room node ID'),
  nodes: z.array(TourNodeSchema).max(50).describe('Ordered list of tour rooms'),
});

export class SaveTourDto extends createZodDto(SaveTourSchema) {}

export const UploadPanoramaBodySchema = z.object({
  node_id: NodeIdSchema.optional().describe(
    'Optional node ID to replace an existing room panorama',
  ),
});

export class UploadPanoramaBodyDto extends createZodDto(
  UploadPanoramaBodySchema,
) {}

export const TourResponseSchema = z.object({
  apartment_id: PositiveNumericIdSchema.describe('Apartment ID'),
  status: z.enum(tour_status).describe('Tour publication status'),
  start_node: z.string().nullable().describe('Starting room node ID'),
  updated_at: z.string().describe('ISO-8601 timestamp of last update'),
  nodes: z.array(TourNodeSchema).describe('Tour rooms and links'),
});

export class TourResponseDto extends createZodDto(TourResponseSchema) {}

export const UploadPanoramaResponseSchema = z.object({
  node_id: z.string().describe('Assigned room node ID'),
  url: z.string().url().describe('Uploaded 360 panorama URL'),
  thumbnail_url: z.string().url().describe('Thumbnail URL'),
  width: z.number().int().positive().describe('Panorama width in pixels'),
  height: z.number().int().positive().describe('Panorama height in pixels'),
});

export class UploadPanoramaResponseDto extends createZodDto(
  UploadPanoramaResponseSchema,
) {}
