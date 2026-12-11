import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  assignment_event_type,
  assignment_priority,
  assignment_work_status,
  concern_type,
  staff_status,
  staff_type,
} from '../../../../../generated/prisma/enums.js';

const PositiveIdSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d*$/, 'ID must be a positive integer string.');

const QueryBooleanSchema = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');

const WorkStatusListSchema = z
  .string()
  .trim()
  .min(1)
  .transform((value) =>
    value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  )
  .refine(
    (items) =>
      items.length > 0 &&
      items.every((item) =>
        Object.values(assignment_work_status).includes(
          item as assignment_work_status,
        ),
      ),
    { message: 'work_status contains an invalid assignment work status.' },
  );

const IsoDateTimeSchema = z
  .string()
  .datetime({ message: 'Must be a valid ISO 8601 datetime.' });

function hasValidScheduleWindow(data: {
  readonly scheduled_start?: string | null | undefined;
  readonly scheduled_end?: string | null | undefined;
}): boolean {
  if (!data.scheduled_start || !data.scheduled_end) {
    return true;
  }
  return (
    new Date(data.scheduled_end).getTime() >
    new Date(data.scheduled_start).getTime()
  );
}

const AssignmentKeysetFields = {
  after_created_at: IsoDateTimeSchema.optional().describe(
    'Keyset cursor: created_at of last item',
  ),
  after_assignment_id: PositiveIdSchema.optional().describe(
    'Keyset cursor: assignment_id of last item',
  ),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(100)
    .default(20)
    .describe('Maximum items per page (1-100)'),
};

export const AssignmentIdParamSchema = z.object({
  assignmentId: PositiveIdSchema.describe('Target assignment ID'),
});

export class AssignmentIdParamDto extends createZodDto(
  AssignmentIdParamSchema,
) {}

// =========================================================
// Dashboard (/operations/dashboard)
// =========================================================

export const DashboardActiveTaskPreviewSchema = z.object({
  assignment_id: z.string(),
  concern_code: z.enum(concern_type),
  work_status: z.enum([
    assignment_work_status.assigned,
    assignment_work_status.accepted,
    assignment_work_status.in_progress,
  ]),
  priority: z.enum(assignment_priority),
  staff_id: z.string(),
  staff_name: z.string(),
  staff_type: z.enum(staff_type),
  scheduled_start: z.string().datetime().nullable(),
  due_at: z.string().datetime().nullable(),
  created_at: z.string().datetime(),
});

export const DashboardActiveStaffPreviewSchema = z.object({
  staff_id: z.string(),
  user_name: z.string(),
  display_name: z.string().nullable(),
  job_title: z.string(),
  staff_type: z.enum(staff_type),
  working_hours: z.number().int(),
  active_assignments_count: z.number().int(),
  in_progress_count: z.number().int(),
});

export class ModeratorDashboardResponseDto extends createZodDto(
  z.object({
    active_tasks_count: z.number().int(),
    active_tasks_preview: z.array(DashboardActiveTaskPreviewSchema),
    active_staff_counts: z.object({
      total: z.number().int(),
      field: z.number().int(),
      office: z.number().int(),
    }),
    active_staff_preview: z.array(DashboardActiveStaffPreviewSchema),
  }),
) {}

// =========================================================
// Moderator Assignment Operations
// =========================================================

export const CreateAssignmentSchema = z
  .object({
    staff_id: PositiveIdSchema.describe('Assigned staff user ID'),
    concern_code: z.enum(concern_type).describe('Operational concern category'),
    priority: z
      .enum(assignment_priority)
      .default(assignment_priority.normal)
      .describe('Assignment priority'),
    scheduled_start: IsoDateTimeSchema.optional(),
    scheduled_end: IsoDateTimeSchema.optional(),
    due_at: IsoDateTimeSchema.optional(),
    notes: z
      .string()
      .trim()
      .min(1, 'Notes cannot be empty.')
      .max(2000, 'Notes must be at most 2000 characters.')
      .optional(),
  })
  .refine(hasValidScheduleWindow, {
    message: 'scheduled_end must be after scheduled_start.',
    path: ['scheduled_end'],
  });

export class CreateAssignmentDto extends createZodDto(CreateAssignmentSchema) {}

export const ListAssignmentsQuerySchema = z
  .object({
    concern_code: z.enum(concern_type).optional(),
    work_status: WorkStatusListSchema.optional().describe(
      'Single status or comma-separated list (e.g. declined,no_show)',
    ),
    priority: z.enum(assignment_priority).optional(),
    staff_id: PositiveIdSchema.optional(),
    mine: QueryBooleanSchema.optional().describe(
      'Filter assignments created by the current moderator',
    ),
    active: QueryBooleanSchema.optional().describe(
      'Filter open assignments (assigned, accepted, in_progress)',
    ),
    needs_reassign: QueryBooleanSchema.optional().describe(
      'Filter assignments needing reassignment (declined, no_show)',
    ),
    scheduled_from: IsoDateTimeSchema.optional(),
    scheduled_to: IsoDateTimeSchema.optional(),
    ...AssignmentKeysetFields,
  })
  .refine(
    (data) =>
      (data.after_created_at === undefined) ===
      (data.after_assignment_id === undefined),
    {
      message:
        'after_created_at and after_assignment_id must be provided together.',
      path: ['after_created_at'],
    },
  )
  .refine(
    (data) =>
      data.scheduled_from === undefined ||
      data.scheduled_to === undefined ||
      new Date(data.scheduled_to).getTime() >=
        new Date(data.scheduled_from).getTime(),
    {
      message: 'scheduled_to must be on or after scheduled_from.',
      path: ['scheduled_to'],
    },
  );

export class ListAssignmentsQueryDto extends createZodDto(
  ListAssignmentsQuerySchema,
) {}

export const ListMyAssignmentsQuerySchema = z
  .object({
    work_status: WorkStatusListSchema.optional().describe(
      'Single status or comma-separated list',
    ),
    priority: z.enum(assignment_priority).optional(),
    concern_code: z.enum(concern_type).optional(),
    active: QueryBooleanSchema.optional().describe(
      'Filter open assignments (assigned, accepted, in_progress)',
    ),
    scheduled_from: IsoDateTimeSchema.optional(),
    scheduled_to: IsoDateTimeSchema.optional(),
    ...AssignmentKeysetFields,
  })
  .refine(
    (data) =>
      data.scheduled_from === undefined ||
      data.scheduled_to === undefined ||
      new Date(data.scheduled_to).getTime() >=
        new Date(data.scheduled_from).getTime(),
    {
      message: 'scheduled_to must be on or after scheduled_from.',
      path: ['scheduled_to'],
    },
  )
  .refine(
    (data) =>
      (data.after_created_at === undefined) ===
      (data.after_assignment_id === undefined),
    {
      message:
        'after_created_at and after_assignment_id must be provided together.',
      path: ['after_created_at'],
    },
  );

export class ListMyAssignmentsQueryDto extends createZodDto(
  ListMyAssignmentsQuerySchema,
) {}

export const UpdateAssignmentSchema = z
  .object({
    row_version: z.number().int().min(1).describe('Optimistic lock version'),
    priority: z.enum(assignment_priority).optional(),
    scheduled_start: IsoDateTimeSchema.nullable().optional(),
    scheduled_end: IsoDateTimeSchema.nullable().optional(),
    due_at: IsoDateTimeSchema.nullable().optional(),
    notes: z
      .string()
      .trim()
      .min(1, 'Notes cannot be empty.')
      .max(2000, 'Notes must be at most 2000 characters.')
      .nullable()
      .optional(),
  })
  .refine(
    (data) =>
      data.priority !== undefined ||
      data.scheduled_start !== undefined ||
      data.scheduled_end !== undefined ||
      data.due_at !== undefined ||
      data.notes !== undefined,
    { message: 'At least one mutable field must be provided.' },
  )
  .refine(hasValidScheduleWindow, {
    message: 'scheduled_end must be after scheduled_start.',
    path: ['scheduled_end'],
  });

export class UpdateAssignmentDto extends createZodDto(UpdateAssignmentSchema) {}

export const ReassignAssignmentSchema = z
  .object({
    to_staff_id: PositiveIdSchema.describe('New target staff user ID'),
    reason: z
      .string()
      .trim()
      .min(2, 'Reassignment reason must be at least 2 characters.')
      .max(1000, 'Reassignment reason must be at most 1000 characters.'),
    row_version: z.number().int().min(1).describe('Optimistic lock version'),
    scheduled_start: IsoDateTimeSchema.nullable().optional(),
    scheduled_end: IsoDateTimeSchema.nullable().optional(),
    due_at: IsoDateTimeSchema.nullable().optional(),
  })
  .refine(hasValidScheduleWindow, {
    message: 'scheduled_end must be after scheduled_start.',
    path: ['scheduled_end'],
  });

export class ReassignAssignmentDto extends createZodDto(
  ReassignAssignmentSchema,
) {}

export const CancelAssignmentSchema = z.object({
  closure_reason: z
    .string()
    .trim()
    .min(2, 'Cancellation reason must be at least 2 characters.')
    .max(1000, 'Cancellation reason must be at most 1000 characters.'),
  row_version: z.number().int().min(1).describe('Optimistic lock version'),
});

export class CancelAssignmentDto extends createZodDto(CancelAssignmentSchema) {}

// =========================================================
// Staff Lifecycle Transitions
// =========================================================

export const StaffTransitionVersionSchema = z.object({
  row_version: z.number().int().min(1).describe('Optimistic lock version'),
});

export class StaffTransitionVersionDto extends createZodDto(
  StaffTransitionVersionSchema,
) {}

export const StaffTransitionReasonSchema = z.object({
  row_version: z.number().int().min(1).describe('Optimistic lock version'),
  closure_reason: z
    .string()
    .trim()
    .min(2, 'Reason must be at least 2 characters.')
    .max(1000, 'Reason must be at most 1000 characters.'),
});

export class StaffTransitionReasonDto extends createZodDto(
  StaffTransitionReasonSchema,
) {}

export const StaffCompleteAssignmentSchema = z.object({
  row_version: z.number().int().min(1).describe('Optimistic lock version'),
  outcome_summary: z
    .string()
    .trim()
    .min(2, 'Outcome summary must be at least 2 characters.')
    .max(2000, 'Outcome summary must be at most 2000 characters.'),
});

export class StaffCompleteAssignmentDto extends createZodDto(
  StaffCompleteAssignmentSchema,
) {}

export const StaffNoShowAssignmentSchema = z.object({
  row_version: z.number().int().min(1).describe('Optimistic lock version'),
  closure_reason: z
    .string()
    .trim()
    .min(2, 'Closure reason must be at least 2 characters.')
    .max(1000, 'Closure reason must be at most 1000 characters.'),
  outcome_summary: z
    .string()
    .trim()
    .min(2, 'Outcome summary must be at least 2 characters.')
    .max(2000, 'Outcome summary must be at most 2000 characters.')
    .optional(),
});

export class StaffNoShowAssignmentDto extends createZodDto(
  StaffNoShowAssignmentSchema,
) {}

// =========================================================
// Assignment Events Query
// =========================================================

export const ListAssignmentEventsQuerySchema = z
  .object({
    after_occurred_at: IsoDateTimeSchema.optional().describe(
      'Keyset cursor: occurred_at of last event',
    ),
    after_event_id: PositiveIdSchema.optional().describe(
      'Keyset cursor: event_id of last event',
    ),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(100)
      .default(20)
      .describe('Maximum items per page (1-100)'),
  })
  .refine(
    (data) =>
      (data.after_occurred_at === undefined) ===
      (data.after_event_id === undefined),
    {
      message:
        'after_occurred_at and after_event_id must be provided together.',
      path: ['after_occurred_at'],
    },
  );

export class ListAssignmentEventsQueryDto extends createZodDto(
  ListAssignmentEventsQuerySchema,
) {}

// =========================================================
// Response DTOs
// =========================================================

export const AssignmentItemSchema = z.object({
  assignment_id: z.string(),
  concern_code: z.enum(concern_type),
  work_status: z.enum(assignment_work_status),
  priority: z.enum(assignment_priority),
  staff_id: z.string(),
  staff_name: z.string(),
  staff_type: z.enum(staff_type),
  assigned_by_mod_id: z.string().nullable(),
  scheduled_start: z.string().datetime().nullable(),
  scheduled_end: z.string().datetime().nullable(),
  due_at: z.string().datetime().nullable(),
  assigned_at: z.string().datetime(),
  accepted_at: z.string().datetime().nullable(),
  started_at: z.string().datetime().nullable(),
  completed_at: z.string().datetime().nullable(),
  closed_at: z.string().datetime().nullable(),
  closure_reason: z.string().nullable(),
  notes: z.string().nullable(),
  outcome_summary: z.string().nullable(),
  row_version: z.number().int(),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime(),
});

export class AssignmentItemDto extends createZodDto(AssignmentItemSchema) {}

export const StaffDashboardStaffSchema = z.object({
  staff_id: z.string(),
  user_name: z.string(),
  display_name: z.string().nullable(),
  job_title: z.string(),
  staff_type: z.enum(staff_type),
  working_hours: z.number().int(),
  staff_status: z.enum(staff_status),
});

export class StaffDashboardResponseDto extends createZodDto(
  z.object({
    staff: StaffDashboardStaffSchema,
    counts: z.object({
      assigned: z.number().int().nonnegative(),
      accepted: z.number().int().nonnegative(),
      in_progress: z.number().int().nonnegative(),
      completed_today: z.number().int().nonnegative(),
    }),
    pending_acceptance_preview: z.array(AssignmentItemSchema),
    upcoming_schedule_preview: z.array(AssignmentItemSchema),
  }),
) {}

export const AssignmentEventItemSchema = z.object({
  event_id: z.string(),
  assignment_id: z.string(),
  event_type: z.enum(assignment_event_type),
  from_status: z.enum(assignment_work_status).nullable(),
  to_status: z.enum(assignment_work_status).nullable(),
  from_staff_id: z.string().nullable(),
  to_staff_id: z.string().nullable(),
  actor_user_id: z.string().nullable(),
  actor_name: z.string().nullable(),
  note: z.string().nullable(),
  occurred_at: z.string().datetime(),
});

export class AssignmentEventItemDto extends createZodDto(
  AssignmentEventItemSchema,
) {}

export class AssignmentDetailResponseDto extends createZodDto(
  AssignmentItemSchema.extend({
    latest_event: AssignmentEventItemSchema.nullable(),
  }),
) {}

export class ListAssignmentsResponseDto extends createZodDto(
  z.object({
    items: z.array(AssignmentItemSchema),
    next_cursor: z
      .object({
        after_created_at: z.string().datetime(),
        after_assignment_id: z.string(),
      })
      .nullable(),
    has_more: z.boolean(),
  }),
) {}

export class ListAssignmentEventsResponseDto extends createZodDto(
  z.object({
    items: z.array(AssignmentEventItemSchema),
    next_cursor: z
      .object({
        after_occurred_at: z.string().datetime(),
        after_event_id: z.string(),
      })
      .nullable(),
    has_more: z.boolean(),
  }),
) {}
