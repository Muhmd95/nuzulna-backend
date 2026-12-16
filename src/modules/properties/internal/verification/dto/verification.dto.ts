import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import {
  assignment_priority,
  verification_request_status,
  verification_result,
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

function hasValidScheduleWindow(data: {
  readonly scheduled_start?: string | undefined;
  readonly scheduled_end?: string | undefined;
}): boolean {
  if (!data.scheduled_start || !data.scheduled_end) {
    return true;
  }
  return (
    new Date(data.scheduled_end).getTime() >
    new Date(data.scheduled_start).getTime()
  );
}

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

export const RequestIdParamSchema = z.object({
  requestId: BigIntIdStringSchema.describe('Verification request ID'),
});

export class RequestIdParamDto extends createZodDto(RequestIdParamSchema) {}

// =========================================================
// Verification Request & Decision Body Schemas / DTOs
// =========================================================

export const CreateVerificationRequestSchema = z.object({
  requested_date: IsoDateTimeSchema.optional().describe(
    'Preferred physical inspection date/time (ISO-8601 UTC)',
  ),
  notes: z
    .string()
    .trim()
    .min(1, 'Notes cannot be empty.')
    .max(2000, 'Notes must be at most 2000 characters.')
    .optional()
    .describe('Optional access instructions or inspection notes'),
});

export class CreateVerificationRequestDto extends createZodDto(
  CreateVerificationRequestSchema,
) {}

export const CancelVerificationRequestSchema = z.object({
  cancel_reason: z
    .string()
    .trim()
    .min(1, 'Cancel reason cannot be empty.')
    .max(2000, 'Cancel reason must be at most 2000 characters.')
    .optional()
    .describe('Optional reason for withdrawing or cancelling the request'),
});

export class CancelVerificationRequestDto extends createZodDto(
  CancelVerificationRequestSchema,
) {}

export const AssignVerificationSchema = z
  .object({
    staff_id: BigIntIdStringSchema.describe('Target field staff user ID'),
    priority: z
      .enum(assignment_priority)
      .default(assignment_priority.normal)
      .describe('Assignment priority'),
    scheduled_start: IsoDateTimeSchema.optional().describe(
      'Optional scheduled inspection start (ISO-8601 UTC)',
    ),
    scheduled_end: IsoDateTimeSchema.optional().describe(
      'Optional scheduled inspection end (ISO-8601 UTC)',
    ),
    due_at: IsoDateTimeSchema.optional().describe(
      'Optional inspection due deadline (ISO-8601 UTC)',
    ),
    notes: z
      .string()
      .trim()
      .min(1, 'Notes cannot be empty.')
      .max(2000, 'Notes must be at most 2000 characters.')
      .optional()
      .describe('Optional dispatch instructions for the field staff'),
  })
  .refine(hasValidScheduleWindow, {
    message: 'scheduled_end must be after scheduled_start.',
    path: ['scheduled_end'],
  });

export class AssignVerificationDto extends createZodDto(
  AssignVerificationSchema,
) {}

export const VerifyApartmentSchema = z.object({
  findings: z
    .string()
    .trim()
    .min(1, 'Findings cannot be empty.')
    .max(4000, 'Findings must be at most 4000 characters.')
    .optional()
    .describe('Optional inspection observations and notes'),
  verification_date: IsoDateTimeSchema.optional().describe(
    'Optional inspection completion timestamp (ISO-8601 UTC); defaults to now',
  ),
});

export class VerifyApartmentDto extends createZodDto(VerifyApartmentSchema) {}

export const RejectVerificationRequestSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, 'Rejection reason is required.')
    .max(2000, 'Rejection reason must be at most 2000 characters.')
    .describe('Reason for rejecting the verification request'),
});

export class RejectVerificationRequestDto extends createZodDto(
  RejectVerificationRequestSchema,
) {}

// =========================================================
// Query Schemas / DTOs
// =========================================================

export const ListApartmentVerificationRequestsQuerySchema = z
  .object({
    ...KeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListApartmentVerificationRequestsQueryDto extends createZodDto(
  ListApartmentVerificationRequestsQuerySchema,
) {}

export const ListModerationVerificationRequestsQuerySchema = z
  .object({
    status: z
      .enum(verification_request_status)
      .optional()
      .describe('Optional filter by verification request status'),
    apartment_id: BigIntIdStringSchema.optional().describe(
      'Optional filter by apartment ID',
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

export class ListModerationVerificationRequestsQueryDto extends createZodDto(
  ListModerationVerificationRequestsQuerySchema,
) {}

export const ListStaffVerificationRequestsQuerySchema = z
  .object({
    status: z
      .enum(verification_request_status)
      .optional()
      .describe('Optional filter by verification request status'),
    ...KeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListStaffVerificationRequestsQueryDto extends createZodDto(
  ListStaffVerificationRequestsQuerySchema,
) {}

// =========================================================
// Response Schemas / DTOs
// =========================================================

export const ApartmentVerificationSchema = z.object({
  request_id: z.string().describe('Owning verification request ID'),
  verification_date: z
    .string()
    .datetime()
    .describe('UTC timestamp when inspection passed'),
  result: z
    .enum(verification_result)
    .describe('Verification result (passed for recorded inspections)'),
  findings: z.string().nullable().describe('Inspector findings or null'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last update timestamp'),
});

export class ApartmentVerificationResponseDto extends createZodDto(
  ApartmentVerificationSchema,
) {}

export const VerificationRequestSchema = z.object({
  request_id: z.string().describe('Verification request ID'),
  apartment_id: z.string().describe('Target apartment ID'),
  assignment_id: z
    .string()
    .nullable()
    .describe('Linked staff assignment ID or null'),
  status: z
    .enum(verification_request_status)
    .describe('Verification request lifecycle status'),
  requested_date: z
    .string()
    .datetime()
    .nullable()
    .describe('Preferred inspection timestamp or null'),
  notes: z
    .string()
    .nullable()
    .describe('Landlord access instructions or notes'),
  cancelled_at: z
    .string()
    .datetime()
    .nullable()
    .describe('UTC cancellation/rejection timestamp or null'),
  cancel_reason: z
    .string()
    .nullable()
    .describe('Cancellation or rejection reason or null'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last update timestamp'),
  verification: ApartmentVerificationSchema.nullable().describe(
    'Attached passed inspection record when completed, otherwise null',
  ),
});

export class VerificationRequestResponseDto extends createZodDto(
  VerificationRequestSchema,
) {}

export const ListVerificationRequestsResponseSchema = z.object({
  items: z
    .array(VerificationRequestSchema)
    .describe('Verification requests page'),
  next_cursor: KeysetCursorSchema.nullable().describe(
    'Cursor for the next page, or null when no more items exist',
  ),
  has_more: z.boolean().describe('Whether another page is available'),
});

export class ListVerificationRequestsResponseDto extends createZodDto(
  ListVerificationRequestsResponseSchema,
) {}

export const ListApartmentVerificationsResponseSchema = z.object({
  items: z
    .array(ApartmentVerificationSchema)
    .describe('Passed apartment verification records newest first'),
});

export class ListApartmentVerificationsResponseDto extends createZodDto(
  ListApartmentVerificationsResponseSchema,
) {}
