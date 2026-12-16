import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  assignment_priority,
  contract_status,
  extension_request_status,
  rental_mode,
} from '../../../../../generated/prisma/enums.js';

// =========================================================
// Shared Param, Filter & Keyset Pagination Schemas
// =========================================================

export const BigIntIdStringSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d*$/, 'ID must be a positive integer string.');

const IsoDateTimeSchema = z
  .string()
  .trim()
  .datetime('Must be a valid ISO-8601 UTC timestamp.');

const OptionalNoteSchema = z
  .string()
  .trim()
  .min(1, 'Note cannot be empty.')
  .max(2000, 'Note must be at most 2000 characters.')
  .optional();

const QueryBooleanSchema = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');

const LimitField = z.coerce
  .number()
  .int('Limit must be an integer.')
  .min(1, 'Limit must be at least 1.')
  .max(100, 'Limit must be at most 100.')
  .default(20)
  .describe('Maximum number of items to return (1-100)');

const KeysetPaginationFields = {
  after_created_at: IsoDateTimeSchema.optional().describe(
    'Cursor timestamp from the previous page last item',
  ),
  after_id: BigIntIdStringSchema.optional().describe(
    'Cursor request_id tie-breaker from the previous page last item',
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

export const KeysetCursorSchema = z.object({
  after_created_at: z
    .string()
    .datetime()
    .describe('Cursor timestamp for fetching the next page'),
  after_id: z.string().describe('Cursor ID tie-breaker for the next page'),
});

export const ContractIdParamSchema = z.object({
  contractId: BigIntIdStringSchema.describe('Contract ID'),
});

export class ContractIdParamDto extends createZodDto(ContractIdParamSchema) {}

export const RequestIdParamSchema = z.object({
  requestId: BigIntIdStringSchema.describe('Extension request ID'),
});

export class RequestIdParamDto extends createZodDto(RequestIdParamSchema) {}

// =========================================================
// Body Schemas & DTOs
// =========================================================

export const CreateExtensionSchema = z.object({
  requested_end: IsoDateTimeSchema.describe(
    'Requested extended lease end timestamp (ISO-8601 UTC; must be after planned_end)',
  ),
  note: OptionalNoteSchema.describe('Optional reason or tenant message'),
});

export class CreateExtensionDto extends createZodDto(CreateExtensionSchema) {}

export const ExtensionDecisionNoteSchema = z.object({
  note: OptionalNoteSchema.describe(
    'Optional note explaining the withdrawal, approval, or refusal decision',
  ),
});

export class ExtensionDecisionNoteDto extends createZodDto(
  ExtensionDecisionNoteSchema,
) {}

export const AssignExtensionSchema = z.object({
  staff_id: BigIntIdStringSchema.describe('Target office staff user ID'),
  priority: z
    .enum(assignment_priority)
    .default(assignment_priority.normal)
    .describe('Assignment priority'),
  due_at: IsoDateTimeSchema.optional().describe(
    'Optional assignment due deadline (ISO-8601 UTC)',
  ),
  notes: OptionalNoteSchema.describe(
    'Optional dispatch instructions for the assigned office staff',
  ),
});

export class AssignExtensionDto extends createZodDto(AssignExtensionSchema) {}

// =========================================================
// Query Schemas & DTOs
// =========================================================

export const ListMyExtensionsQuerySchema = z
  .object({
    status: z
      .enum(extension_request_status)
      .optional()
      .describe('Optional filter by extension request status'),
    ...KeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListMyExtensionsQueryDto extends createZodDto(
  ListMyExtensionsQuerySchema,
) {}

export const ListLandlordExtensionsQuerySchema = z
  .object({
    status: z
      .enum(extension_request_status)
      .optional()
      .describe('Optional filter by extension request status'),
    contract_id: BigIntIdStringSchema.optional().describe(
      'Optional filter by contract ID',
    ),
    ...KeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListLandlordExtensionsQueryDto extends createZodDto(
  ListLandlordExtensionsQuerySchema,
) {}

export const ListModerationExtensionsQuerySchema = z
  .object({
    status: z
      .enum(extension_request_status)
      .optional()
      .describe('Optional filter by extension request status'),
    unassigned: QueryBooleanSchema.optional().describe(
      'Filter extension requests by whether assignment_id is null (true/false)',
    ),
    contract_id: BigIntIdStringSchema.optional().describe(
      'Optional filter by contract ID',
    ),
    ...KeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListModerationExtensionsQueryDto extends createZodDto(
  ListModerationExtensionsQuerySchema,
) {}

export const ListStaffExtensionsQuerySchema = z
  .object({
    status: z
      .enum(extension_request_status)
      .optional()
      .describe('Optional filter by extension request status'),
    ...KeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListStaffExtensionsQueryDto extends createZodDto(
  ListStaffExtensionsQuerySchema,
) {}

// =========================================================
// Response Schemas & DTOs
// =========================================================

export const ExtensionTenantSummarySchema = z.object({
  user_id: z.string().describe('Tenant user ID'),
  display_name: z.string().describe('Tenant public display name'),
  profile_picture_url: z
    .string()
    .nullable()
    .describe('Tenant profile picture URL or null'),
  rating_value: z
    .number()
    .nullable()
    .describe('Tenant public average rating or null'),
});

export const ExtensionContractSummarySchema = z.object({
  contract_id: z.string().describe('Owning contract ID'),
  status: z.enum(contract_status).describe('Current contract status'),
  planned_start: z.string().datetime().describe('Current planned_start (UTC)'),
  planned_end: z.string().datetime().describe('Current planned_end (UTC)'),
  listing_id: z.string().describe('Listing ID'),
  apartment_id: z.string().describe('Apartment ID'),
  landlord_id: z.string().describe('Property landlord user ID'),
  room_number: z
    .number()
    .int()
    .nullable()
    .describe('Room number for room listings, or null for whole apartment'),
  title: z.string().describe('Listing headline'),
  rental_mode: z.enum(rental_mode).describe('Rental mode (whole or rooms)'),
  city: z.string().describe('Apartment city'),
  neighborhood: z.string().describe('Apartment neighborhood'),
});

export const ExtensionRequestResponseSchema = z.object({
  request_id: z.string().describe('Extension request ID'),
  contract_id: z.string().describe('Target contract ID'),
  assignment_id: z
    .string()
    .nullable()
    .describe('Linked staff assignment ID or null'),
  status: z
    .enum(extension_request_status)
    .describe('Extension request workflow status'),
  requested_end: z
    .string()
    .datetime()
    .describe('Requested new lease end timestamp (UTC)'),
  note: z.string().nullable().describe('Tenant or decision note or null'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last update timestamp'),
  tenant: ExtensionTenantSummarySchema.nullable().describe(
    'Privacy-safe tenant summary',
  ),
  contract: ExtensionContractSummarySchema.describe('Owning contract summary'),
});

export class ExtensionRequestResponseDto extends createZodDto(
  ExtensionRequestResponseSchema,
) {}

export const ListExtensionsResponseSchema = z.object({
  items: z
    .array(ExtensionRequestResponseSchema)
    .describe('Paginated extension requests'),
  next_cursor: KeysetCursorSchema.nullable().describe(
    'Cursor for fetching the next page, or null when no more items exist',
  ),
  has_more: z.boolean().describe('Whether another page is available'),
});

export class ListExtensionsResponseDto extends createZodDto(
  ListExtensionsResponseSchema,
) {}
