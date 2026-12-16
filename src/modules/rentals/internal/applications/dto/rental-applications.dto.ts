import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  assignment_priority,
  contract_status,
  listing_status,
  payment_frequency,
  rental_application_status,
  rental_mode,
} from '../../../../../generated/prisma/enums.js';
import { ContractDetailSchema } from '../../contracts/dto/contracts.dto.js';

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

export const KeysetCursorSchema = z.object({
  after_created_at: z
    .string()
    .datetime()
    .describe('Cursor timestamp for fetching the next page'),
  after_id: z.string().describe('Cursor ID tie-breaker for the next page'),
});

export const ApplicationIdParamSchema = z.object({
  applicationId: BigIntIdStringSchema.describe('Rental application ID'),
});

export class ApplicationIdParamDto extends createZodDto(
  ApplicationIdParamSchema,
) {}

// =========================================================
// Body Schemas & DTOs
// =========================================================

export const CreateApplicationSchema = z
  .object({
    listing_id: BigIntIdStringSchema.describe('Target published listing ID'),
    requested_start: IsoDateTimeSchema.describe(
      'Requested lease start timestamp (ISO-8601 UTC)',
    ),
    requested_end: IsoDateTimeSchema.describe(
      'Requested lease end timestamp (ISO-8601 UTC)',
    ),
    note: OptionalNoteSchema.describe(
      'Optional applicant message or preferences note',
    ),
  })
  .refine(
    (data) =>
      new Date(data.requested_end).getTime() >
      new Date(data.requested_start).getTime(),
    {
      message: 'requested_end must be after requested_start.',
      path: ['requested_end'],
    },
  );

export class CreateApplicationDto extends createZodDto(
  CreateApplicationSchema,
) {}

export const ApplicationDecisionNoteSchema = z.object({
  note: OptionalNoteSchema.describe(
    'Optional note explaining the withdrawal, approval, or refusal decision',
  ),
});

export class ApplicationDecisionNoteDto extends createZodDto(
  ApplicationDecisionNoteSchema,
) {}

export const AssignApplicationSchema = z.object({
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

export class AssignApplicationDto extends createZodDto(
  AssignApplicationSchema,
) {}

export const StaffApproveApplicationSchema = z
  .object({
    agreed_rent: z
      .number()
      .min(0, 'Agreed rent cannot be negative.')
      .max(99999999.99, 'Agreed rent must be at most 99999999.99.')
      .optional()
      .describe('Confirmed periodic rent amount (defaults to listing rent)'),
    deposit_amount: z
      .number()
      .min(0, 'Deposit amount cannot be negative.')
      .max(99999999.99, 'Deposit amount must be at most 99999999.99.')
      .optional()
      .describe(
        'Confirmed security deposit amount (defaults to listing deposit)',
      ),
    planned_start: IsoDateTimeSchema.optional().describe(
      'Confirmed lease start (ISO-8601 UTC; defaults to requested_start)',
    ),
    planned_end: IsoDateTimeSchema.optional().describe(
      'Confirmed lease end (ISO-8601 UTC; defaults to requested_end)',
    ),
    contract_terms: z
      .string()
      .trim()
      .min(1, 'Contract terms cannot be empty.')
      .max(20000, 'Contract terms must be at most 20000 characters.')
      .optional()
      .describe(
        'Plain-text contract terms (defaults to listing rules or standard lease terms)',
      ),
    note: OptionalNoteSchema.describe(
      'Optional staff approval note recorded on application and contract event',
    ),
  })
  .refine(
    (data) =>
      !data.planned_start ||
      !data.planned_end ||
      new Date(data.planned_end).getTime() >
        new Date(data.planned_start).getTime(),
    {
      message: 'planned_end must be after planned_start.',
      path: ['planned_end'],
    },
  );

export class StaffApproveApplicationDto extends createZodDto(
  StaffApproveApplicationSchema,
) {}

// =========================================================
// Query Schemas & DTOs
// =========================================================

export const ListMyApplicationsQuerySchema = z
  .object({
    status: z
      .enum(rental_application_status)
      .optional()
      .describe('Optional filter by application status'),
    ...KeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListMyApplicationsQueryDto extends createZodDto(
  ListMyApplicationsQuerySchema,
) {}

export const ListLandlordApplicationsQuerySchema = z
  .object({
    status: z
      .enum(rental_application_status)
      .optional()
      .describe('Optional filter by application status'),
    apartment_id: BigIntIdStringSchema.optional().describe(
      'Optional filter by owned apartment ID',
    ),
    listing_id: BigIntIdStringSchema.optional().describe(
      'Optional filter by owned listing ID',
    ),
    ...KeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListLandlordApplicationsQueryDto extends createZodDto(
  ListLandlordApplicationsQuerySchema,
) {}

export const ListModerationApplicationsQuerySchema = z
  .object({
    status: z
      .enum([rental_application_status.landlord_approved])
      .optional()
      .describe(
        'Optional status filter (moderation queue only exposes landlord_approved)',
      ),
    unassigned: QueryBooleanSchema.optional().describe(
      'Filter applications by whether assignment_id is null (true/false)',
    ),
    listing_id: BigIntIdStringSchema.optional().describe(
      'Optional filter by listing ID',
    ),
    created_from: IsoDateTimeSchema.optional().describe(
      'Optional lower bound (inclusive) on created_at',
    ),
    created_to: IsoDateTimeSchema.optional().describe(
      'Optional upper bound (inclusive) on created_at',
    ),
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

export class ListModerationApplicationsQueryDto extends createZodDto(
  ListModerationApplicationsQuerySchema,
) {}

export const ListStaffApplicationsQuerySchema = z
  .object({
    status: z
      .enum(rental_application_status)
      .optional()
      .describe('Optional filter by application status'),
    ...KeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListStaffApplicationsQueryDto extends createZodDto(
  ListStaffApplicationsQuerySchema,
) {}

// =========================================================
// Response Schemas & DTOs
// =========================================================

export const ApplicationApplicantSummarySchema = z.object({
  user_id: z.string().describe('Applicant user ID'),
  display_name: z.string().describe('Applicant public display name'),
  profile_picture_url: z
    .string()
    .nullable()
    .describe('Applicant profile picture URL or null'),
  rating_value: z
    .number()
    .nullable()
    .describe('Applicant public average rating or null'),
});

export const ApplicationListingSummarySchema = z.object({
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
  rent: z.number().describe('Advertised rent amount'),
  deposit: z.number().describe('Advertised security deposit amount'),
  payment_frequency: z
    .enum(payment_frequency)
    .describe('Advertised rent payment frequency'),
  listing_status: z.enum(listing_status).describe('Current listing status'),
  city: z.string().describe('Apartment city'),
  neighborhood: z.string().describe('Apartment neighborhood'),
});

export const ApplicationContractSummarySchema = z.object({
  contract_id: z.string().describe('Generated contract ID'),
  status: z.enum(contract_status).describe('Generated contract status'),
});

export const ApplicationResponseSchema = z.object({
  application_id: z.string().describe('Rental application ID'),
  user_id: z.string().describe('Applicant user ID'),
  listing_id: z.string().describe('Target listing ID'),
  assignment_id: z
    .string()
    .nullable()
    .describe('Linked staff assignment ID or null'),
  status: z
    .enum(rental_application_status)
    .describe('Rental application workflow status'),
  requested_start: z
    .string()
    .datetime()
    .describe('Requested lease start timestamp (UTC)'),
  requested_end: z
    .string()
    .datetime()
    .describe('Requested lease end timestamp (UTC)'),
  note: z.string().nullable().describe('Applicant or decision note or null'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last update timestamp'),
  applicant: ApplicationApplicantSummarySchema.nullable().describe(
    'Privacy-safe applicant summary',
  ),
  listing: ApplicationListingSummarySchema.describe('Target listing summary'),
  contract: ApplicationContractSummarySchema.nullable().describe(
    'Created contract summary when approved, otherwise null',
  ),
});

export class ApplicationResponseDto extends createZodDto(
  ApplicationResponseSchema,
) {}

export const ListApplicationsResponseSchema = z.object({
  items: z
    .array(ApplicationResponseSchema)
    .describe('Paginated rental applications'),
  next_cursor: KeysetCursorSchema.nullable().describe(
    'Cursor for fetching the next page, or null when no more items exist',
  ),
  has_more: z.boolean().describe('Whether another page is available'),
});

export class ListApplicationsResponseDto extends createZodDto(
  ListApplicationsResponseSchema,
) {}

export const StaffApproveApplicationResponseSchema = z.object({
  application: ApplicationResponseSchema.describe(
    'Updated rental application in approved status',
  ),
  contract: ContractDetailSchema.describe(
    'Atomically created active rental contract',
  ),
});

export class StaffApproveApplicationResponseDto extends createZodDto(
  StaffApproveApplicationResponseSchema,
) {}
