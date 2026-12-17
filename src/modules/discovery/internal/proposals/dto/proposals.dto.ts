import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import {
  listing_status,
  payment_frequency,
  proposal_status,
  rental_mode,
} from '../../../../../generated/prisma/enums.js';
import {
  KEYSET_CURSOR_PAIR_ERROR as SHARED_KEYSET_CURSOR_PAIR_ERROR,
  KeysetCursorSchema,
  KeysetPaginationFields,
  PositiveNumericIdSchema,
  hasCompleteKeysetCursor as sharedHasCompleteKeysetCursor,
} from '../../../../../shared/schemas/common.schemas.js';

const ProposalKeysetPaginationFields = KeysetPaginationFields;

const hasCompleteKeysetCursor = sharedHasCompleteKeysetCursor;

const KEYSET_CURSOR_PAIR_ERROR = SHARED_KEYSET_CURSOR_PAIR_ERROR;

export const ProposalIdParamSchema = z.object({
  proposalId: PositiveNumericIdSchema.describe('Accommodation proposal ID'),
});

export class ProposalIdParamDto extends createZodDto(ProposalIdParamSchema) {}

export const ProposalPostIdParamSchema = z.object({
  postId: PositiveNumericIdSchema.describe('Target housing-wanted post ID'),
});

export class ProposalPostIdParamDto extends createZodDto(
  ProposalPostIdParamSchema,
) {}

// =========================================================
// Proposal Mutation Schemas & DTOs
// =========================================================

export const CreateProposalSchema = z.object({
  post_id: PositiveNumericIdSchema.describe('Target housing-wanted post ID'),
  listing_id: PositiveNumericIdSchema.describe(
    'Published listing ID owned by the proposing landlord',
  ),
  message: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty.')
    .max(3000, 'Message must be at most 3000 characters.')
    .optional()
    .describe('Optional landlord note introducing the offered listing'),
});

export class CreateProposalDto extends createZodDto(CreateProposalSchema) {}

// =========================================================
// Proposal Query Schemas & DTOs
// =========================================================

export const ListPublicPostProposalsQuerySchema = z
  .object({
    ...ProposalKeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListPublicPostProposalsQueryDto extends createZodDto(
  ListPublicPostProposalsQuerySchema,
) {}

export const ListPostProposalsQuerySchema = z
  .object({
    status: z
      .enum(proposal_status)
      .optional()
      .describe('Optional filter by proposal status (submitted or withdrawn)'),
    ...ProposalKeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListPostProposalsQueryDto extends createZodDto(
  ListPostProposalsQuerySchema,
) {}

export const ListMyProposalsQuerySchema = z
  .object({
    status: z
      .enum(proposal_status)
      .optional()
      .describe('Optional filter by proposal status (submitted or withdrawn)'),
    post_id: PositiveNumericIdSchema.optional().describe(
      'Optional filter by target housing-wanted post ID',
    ),
    ...ProposalKeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListMyProposalsQueryDto extends createZodDto(
  ListMyProposalsQuerySchema,
) {}

// =========================================================
// Proposal Response Schemas & DTOs
// =========================================================

export const ProposalKeysetCursorSchema = KeysetCursorSchema;

export const ProposalListingSummarySchema = z.object({
  listing_id: z.string().describe('Proposed listing ID'),
  apartment_id: z.string().describe('Parent apartment ID'),
  room_number: z
    .number()
    .int()
    .positive()
    .nullable()
    .describe('Private room number, or null for whole apartment listings'),
  title: z.string().describe('Listing title'),
  rental_mode: z.enum(rental_mode).describe('Rental format (whole or rooms)'),
  rent: z.number().nonnegative().describe('Advertised listing rent'),
  deposit: z.number().nonnegative().describe('Advertised security deposit'),
  payment_frequency: z
    .enum(payment_frequency)
    .describe('Rent payment frequency'),
  listing_status: z.enum(listing_status).describe('Listing publication status'),
  city: z.string().describe('Apartment city'),
  neighborhood: z.string().describe('Apartment neighborhood'),
});

export const ProposalResponseSchema = z.object({
  proposal_id: z.string().describe('Accommodation proposal ID'),
  post_id: z.string().describe('Target housing-wanted post ID'),
  landlord_id: z.string().describe('Proposing landlord user ID'),
  listing_id: z.string().describe('Offered listing ID'),
  proposed_rent: z
    .number()
    .nonnegative()
    .nullable()
    .describe(
      'Live rent amount from the linked listing, or null if unavailable',
    ),
  message: z.string().nullable().describe('Optional landlord message, or null'),
  status: z
    .enum(proposal_status)
    .describe('Proposal status (submitted or withdrawn)'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last update timestamp'),
  listing: ProposalListingSummarySchema.nullable().describe(
    'Linked listing summary (excludes private landlord contact details)',
  ),
});

export class ProposalResponseDto extends createZodDto(ProposalResponseSchema) {}

export const ListProposalsResponseSchema = z.object({
  items: z
    .array(ProposalResponseSchema)
    .describe('Accommodation proposals page'),
  next_cursor: ProposalKeysetCursorSchema.nullable().describe(
    'Cursor for the next page, or null when no more items exist',
  ),
  has_more: z.boolean().describe('Whether another page is available'),
});

export class ListProposalsResponseDto extends createZodDto(
  ListProposalsResponseSchema,
) {}
