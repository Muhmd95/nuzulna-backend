import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  contract_event_type,
  contract_status,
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

const IsoDateTimeSchema = z
  .string()
  .trim()
  .datetime('Must be a valid ISO-8601 UTC timestamp.');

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

function hasCompleteEventCursor(query: {
  readonly after_event_time?: string | undefined;
  readonly after_event_id?: string | undefined;
}): boolean {
  return (
    (query.after_event_time === undefined) ===
    (query.after_event_id === undefined)
  );
}

const EVENT_CURSOR_PAIR_ERROR = {
  message: 'after_event_time and after_event_id must be provided together.',
  path: ['after_event_id'],
};

export const KeysetCursorSchema = z.object({
  after_created_at: z
    .string()
    .datetime()
    .describe('Cursor timestamp for fetching the next page'),
  after_id: z.string().describe('Cursor ID tie-breaker for the next page'),
});

export const EventKeysetCursorSchema = z.object({
  after_event_time: z
    .string()
    .datetime()
    .describe('Cursor event_time for fetching the next page'),
  after_event_id: z
    .string()
    .describe('Cursor event_id tie-breaker for the next page'),
});

export const ListingIdParamSchema = z.object({
  listingId: BigIntIdStringSchema.describe('Listing ID'),
});

export class ListingIdParamDto extends createZodDto(ListingIdParamSchema) {}

export const ContractIdParamSchema = z.object({
  contractId: BigIntIdStringSchema.describe('Contract ID'),
});

export class ContractIdParamDto extends createZodDto(ContractIdParamSchema) {}

// =========================================================
// Query Schemas & DTOs
// =========================================================

export const CheckAvailabilityQuerySchema = z
  .object({
    start: IsoDateTimeSchema.describe(
      'Requested lease start timestamp (ISO-8601 UTC)',
    ),
    end: IsoDateTimeSchema.describe(
      'Requested lease end timestamp (ISO-8601 UTC)',
    ),
  })
  .refine(
    (query) => new Date(query.end).getTime() > new Date(query.start).getTime(),
    {
      message: 'end must be after start.',
      path: ['end'],
    },
  );

export class CheckAvailabilityQueryDto extends createZodDto(
  CheckAvailabilityQuerySchema,
) {}

export const ListMyContractsQuerySchema = z
  .object({
    status: z
      .enum([
        contract_status.active,
        contract_status.completed,
        contract_status.cancelled,
      ])
      .optional()
      .describe('Optional filter by contract status (excludes deleted)'),
    ...KeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListMyContractsQueryDto extends createZodDto(
  ListMyContractsQuerySchema,
) {}

export const ListContractsQuerySchema = z
  .object({
    status: z
      .enum(contract_status)
      .optional()
      .describe('Optional filter by contract status'),
    apartment_id: BigIntIdStringSchema.optional().describe(
      'Optional filter by apartment ID',
    ),
    listing_id: BigIntIdStringSchema.optional().describe(
      'Optional filter by listing ID',
    ),
    tenant_user_id: BigIntIdStringSchema.optional().describe(
      'Optional filter by tenant user ID',
    ),
    ...KeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListContractsQueryDto extends createZodDto(
  ListContractsQuerySchema,
) {}

export const ListContractEventsQuerySchema = z
  .object({
    after_event_time: IsoDateTimeSchema.optional().describe(
      'Cursor event_time from the previous page last item',
    ),
    after_event_id: BigIntIdStringSchema.optional().describe(
      'Cursor event_id tie-breaker from the previous page last item',
    ),
    limit: LimitField,
  })
  .refine(hasCompleteEventCursor, EVENT_CURSOR_PAIR_ERROR);

export class ListContractEventsQueryDto extends createZodDto(
  ListContractEventsQuerySchema,
) {}

// =========================================================
// Body Schemas & DTOs
// =========================================================

export const CompleteContractSchema = z.object({
  note: z
    .string()
    .trim()
    .min(1, 'Note cannot be empty.')
    .max(2000, 'Note must be at most 2000 characters.')
    .optional()
    .describe('Optional completion note'),
});

export class CompleteContractDto extends createZodDto(CompleteContractSchema) {}

export const CancelContractSchema = z.object({
  note: z
    .string()
    .trim()
    .min(1, 'Cancellation note is required.')
    .max(2000, 'Cancellation note must be at most 2000 characters.')
    .describe('Required reason for cancelling the active contract'),
});

export class CancelContractDto extends createZodDto(CancelContractSchema) {}

// =========================================================
// Response Schemas & DTOs
// =========================================================

export const ListingAvailabilityResponseSchema = z.object({
  listing_id: z.string().describe('Target listing ID'),
  is_available: z
    .boolean()
    .describe('Whether the listing is available for the requested interval'),
});

export class ListingAvailabilityResponseDto extends createZodDto(
  ListingAvailabilityResponseSchema,
) {}

export const ContractTenantSummarySchema = z.object({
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

export const ContractListingSummarySchema = z.object({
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
  payment_frequency: z
    .enum(payment_frequency)
    .describe('Advertised rent payment frequency'),
  city: z.string().describe('Apartment city'),
  neighborhood: z.string().describe('Apartment neighborhood'),
});

export const ContractItemSchema = z.object({
  contract_id: z.string().describe('Contract ID'),
  status: z.enum(contract_status).describe('Contract lifecycle status'),
  rental_application_id: z.string().describe('Originating application ID'),
  planned_start: z.string().datetime().describe('Lease planned start (UTC)'),
  planned_end: z.string().datetime().describe('Lease planned end (UTC)'),
  deposit_amount: z.number().describe('Agreed security deposit amount'),
  agreed_rent: z.number().describe('Agreed periodic rent amount'),
  confirmed_at: z
    .string()
    .datetime()
    .describe('Contract confirmation timestamp'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last update timestamp'),
  tenant: ContractTenantSummarySchema.nullable().describe(
    'Privacy-safe tenant summary',
  ),
  listing: ContractListingSummarySchema.describe('Contracted listing summary'),
});

export class ContractItemResponseDto extends createZodDto(ContractItemSchema) {}

export const ContractDetailSchema = ContractItemSchema.extend({
  contract_terms: z.string().describe('Agreed plain-text contract terms'),
});

export class ContractDetailResponseDto extends createZodDto(
  ContractDetailSchema,
) {}

export const ListContractsResponseSchema = z.object({
  items: z.array(ContractItemSchema).describe('Paginated contract items'),
  next_cursor: KeysetCursorSchema.nullable().describe(
    'Cursor for fetching the next page, or null when no more items exist',
  ),
  has_more: z.boolean().describe('Whether another page is available'),
});

export class ListContractsResponseDto extends createZodDto(
  ListContractsResponseSchema,
) {}

export const ContractEventSchema = z.object({
  event_id: z.string().describe('Contract event ID'),
  contract_id: z.string().describe('Owning contract ID'),
  event_type: z.enum(contract_event_type).describe('Lifecycle event type'),
  event_time: z
    .string()
    .datetime()
    .describe('UTC timestamp when event occurred'),
  note: z.string().nullable().describe('Optional event note or null'),
  actor_user_id: z
    .string()
    .nullable()
    .describe('Acting user ID or null for system events'),
});

export class ContractEventResponseDto extends createZodDto(
  ContractEventSchema,
) {}

export const ListContractEventsResponseSchema = z.object({
  items: z
    .array(ContractEventSchema)
    .describe('Paginated contract audit events newest first'),
  next_cursor: EventKeysetCursorSchema.nullable().describe(
    'Cursor for fetching the next page, or null when no more events exist',
  ),
  has_more: z.boolean().describe('Whether another page is available'),
});

export class ListContractEventsResponseDto extends createZodDto(
  ListContractEventsResponseSchema,
) {}
