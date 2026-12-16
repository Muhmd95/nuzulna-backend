import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  appointment_outcome,
  assignment_priority,
  listing_status,
  rental_mode,
  viewing_request_status,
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

export const RequestIdParamSchema = z.object({
  requestId: BigIntIdStringSchema.describe('Viewing request ID'),
});

export class RequestIdParamDto extends createZodDto(RequestIdParamSchema) {}

// =========================================================
// Body Schemas & DTOs
// =========================================================

export const CreateViewingRequestSchema = z.object({
  requested_time: IsoDateTimeSchema.describe(
    'Preferred viewing timestamp (ISO-8601 UTC)',
  ),
  note: OptionalNoteSchema.describe(
    'Optional applicant viewing preferences or access notes',
  ),
});

export class CreateViewingRequestDto extends createZodDto(
  CreateViewingRequestSchema,
) {}

export const ViewingDecisionNoteSchema = z.object({
  note: OptionalNoteSchema.describe(
    'Optional note explaining the cancellation, approval, or refusal decision',
  ),
});

export class ViewingDecisionNoteDto extends createZodDto(
  ViewingDecisionNoteSchema,
) {}

export const AssignViewingSchema = z.object({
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

export class AssignViewingDto extends createZodDto(AssignViewingSchema) {}

export const ScheduleViewingSchema = z
  .object({
    scheduled_start: IsoDateTimeSchema.describe(
      'Confirmed viewing appointment start timestamp (ISO-8601 UTC)',
    ),
    scheduled_end: IsoDateTimeSchema.describe(
      'Confirmed viewing appointment end timestamp (ISO-8601 UTC)',
    ),
    note: OptionalNoteSchema.describe(
      'Optional appointment note recorded for tenant and landlord',
    ),
  })
  .refine(
    (data) =>
      new Date(data.scheduled_end).getTime() >
      new Date(data.scheduled_start).getTime(),
    {
      message: 'scheduled_end must be after scheduled_start.',
      path: ['scheduled_end'],
    },
  );

export class ScheduleViewingDto extends createZodDto(ScheduleViewingSchema) {}

export const RecordViewingOutcomeSchema = z.object({
  outcome: z
    .enum(appointment_outcome)
    .describe(
      'Recorded viewing appointment outcome (completed, no_show, cancelled)',
    ),
  note: OptionalNoteSchema.describe(
    'Optional staff summary note for the viewing outcome',
  ),
});

export class RecordViewingOutcomeDto extends createZodDto(
  RecordViewingOutcomeSchema,
) {}

// =========================================================
// Query Schemas & DTOs
// =========================================================

export const ListMyViewingsQuerySchema = z
  .object({
    status: z
      .enum(viewing_request_status)
      .optional()
      .describe('Optional filter by viewing request status'),
    ...KeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListMyViewingsQueryDto extends createZodDto(
  ListMyViewingsQuerySchema,
) {}

export const ListLandlordViewingsQuerySchema = z
  .object({
    status: z
      .enum(viewing_request_status)
      .optional()
      .describe('Optional filter by viewing request status'),
    apartment_id: BigIntIdStringSchema.optional().describe(
      'Optional filter by owned apartment ID',
    ),
    listing_id: BigIntIdStringSchema.optional().describe(
      'Optional filter by owned listing ID',
    ),
    ...KeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListLandlordViewingsQueryDto extends createZodDto(
  ListLandlordViewingsQuerySchema,
) {}

export const ListModerationViewingsQuerySchema = z
  .object({
    status: z
      .enum([viewing_request_status.landlord_approved])
      .optional()
      .describe(
        'Optional status filter (moderation queue only exposes landlord_approved)',
      ),
    unassigned: QueryBooleanSchema.optional().describe(
      'Filter viewing requests by whether assignment_id is null (true/false)',
    ),
    listing_id: BigIntIdStringSchema.optional().describe(
      'Optional filter by listing ID',
    ),
    ...KeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListModerationViewingsQueryDto extends createZodDto(
  ListModerationViewingsQuerySchema,
) {}

export const ListStaffViewingsQuerySchema = z
  .object({
    status: z
      .enum(viewing_request_status)
      .optional()
      .describe('Optional filter by viewing request status'),
    ...KeysetPaginationFields,
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListStaffViewingsQueryDto extends createZodDto(
  ListStaffViewingsQuerySchema,
) {}

// =========================================================
// Response Schemas & DTOs
// =========================================================

export const ViewingApplicantSummarySchema = z.object({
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

export const ViewingListingSummarySchema = z.object({
  listing_id: z.string().describe('Listing ID'),
  apartment_id: z.string().describe('Apartment ID'),
  landlord_id: z.string().describe('Property landlord user ID'),
  room_number: z
    .number()
    .int()
    .nullable()
    .describe('Room number for room listings, or null for whole apartment'),
  rental_mode: z.enum(rental_mode).describe('Rental mode (whole or rooms)'),
  listing_status: z.enum(listing_status).describe('Current listing status'),
  city: z.string().describe('Apartment city'),
  neighborhood: z.string().describe('Apartment neighborhood'),
  street_address: z.string().describe('Apartment street address'),
  floor_number: z.number().int().describe('Apartment floor number'),
});

export const ViewingAppointmentResponseSchema = z.object({
  request_id: z.string().describe('Viewing request ID'),
  scheduled_start: z
    .string()
    .datetime()
    .describe('Scheduled appointment start timestamp (UTC)'),
  scheduled_end: z
    .string()
    .datetime()
    .describe('Scheduled appointment end timestamp (UTC)'),
  outcome: z
    .enum(appointment_outcome)
    .nullable()
    .describe('Recorded appointment outcome or null'),
  note: z.string().nullable().describe('Appointment note or null'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last update timestamp'),
});

export class ViewingAppointmentResponseDto extends createZodDto(
  ViewingAppointmentResponseSchema,
) {}

export const ViewingRequestResponseSchema = z.object({
  request_id: z.string().describe('Viewing request ID'),
  rental_application_id: z.string().describe('Parent rental application ID'),
  applicant_user_id: z.string().describe('Applicant user ID'),
  listing_id: z.string().describe('Target listing ID'),
  assignment_id: z
    .string()
    .nullable()
    .describe('Linked staff assignment ID or null'),
  status: z
    .enum(viewing_request_status)
    .describe('Viewing request workflow status'),
  requested_time: z
    .string()
    .datetime()
    .describe('Applicant requested viewing timestamp (UTC)'),
  note: z.string().nullable().describe('Applicant or decision note or null'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
  updated_at: z.string().datetime().describe('UTC last update timestamp'),
  applicant: ViewingApplicantSummarySchema.nullable().describe(
    'Privacy-safe applicant summary',
  ),
  listing: ViewingListingSummarySchema.nullable().describe(
    'Listing and address viewing details',
  ),
  appointment: ViewingAppointmentResponseSchema.nullable().describe(
    'Scheduled viewing appointment when approved, otherwise null',
  ),
});

export class ViewingRequestResponseDto extends createZodDto(
  ViewingRequestResponseSchema,
) {}

export const ListViewingsResponseSchema = z.object({
  items: z
    .array(ViewingRequestResponseSchema)
    .describe('Paginated viewing requests'),
  next_cursor: KeysetCursorSchema.nullable().describe(
    'Cursor for fetching the next page, or null when no more items exist',
  ),
  has_more: z.boolean().describe('Whether another page is available'),
});

export class ListViewingsResponseDto extends createZodDto(
  ListViewingsResponseSchema,
) {}
