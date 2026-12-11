import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  account_status,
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

export const StaffIdParamSchema = z.object({
  staffId: PositiveIdSchema.describe('Target staff user ID'),
});

export class StaffIdParamDto extends createZodDto(StaffIdParamSchema) {}

export const ListOperationsStaffQuerySchema = z
  .object({
    status: z
      .enum(staff_status)
      .default(staff_status.active)
      .describe('Filter by operational staff status'),
    staff_type: z
      .enum(staff_type)
      .optional()
      .describe('Filter by staff specialization (field or office)'),
    concern_code: z
      .enum(concern_type)
      .optional()
      .describe('Auto-filter staff compatible with this concern type'),
    search: z
      .string()
      .trim()
      .min(1, 'Search query must not be empty.')
      .max(100, 'Search query must be at most 100 characters.')
      .optional()
      .describe('Search by username, display name, or job title'),
    available_start: z
      .string()
      .datetime({ message: 'available_start must be an ISO 8601 datetime.' })
      .optional()
      .describe('Window start to check scheduling availability'),
    available_end: z
      .string()
      .datetime({ message: 'available_end must be an ISO 8601 datetime.' })
      .optional()
      .describe('Window end to check scheduling availability'),
    after_created_at: z
      .string()
      .datetime({ message: 'after_created_at must be an ISO 8601 datetime.' })
      .optional()
      .describe('Keyset cursor: created_at of the last item on previous page'),
    after_staff_id: PositiveIdSchema.optional().describe(
      'Keyset cursor: last seen staff_id',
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
      (data.available_start === undefined) ===
      (data.available_end === undefined),
    {
      message: 'available_start and available_end must be provided together.',
      path: ['available_start'],
    },
  )
  .refine(
    (data) =>
      data.available_start === undefined ||
      data.available_end === undefined ||
      new Date(data.available_end).getTime() >
        new Date(data.available_start).getTime(),
    {
      message: 'available_end must be after available_start.',
      path: ['available_end'],
    },
  )
  .refine(
    (data) =>
      (data.after_created_at === undefined) ===
      (data.after_staff_id === undefined),
    {
      message: 'after_created_at and after_staff_id must be provided together.',
      path: ['after_created_at'],
    },
  );

export class ListOperationsStaffQueryDto extends createZodDto(
  ListOperationsStaffQuerySchema,
) {}

export const GetOperationsStaffByIdQuerySchema = z
  .object({
    available_start: z
      .string()
      .datetime({ message: 'available_start must be an ISO 8601 datetime.' })
      .optional()
      .describe('Window start to check scheduling availability'),
    available_end: z
      .string()
      .datetime({ message: 'available_end must be an ISO 8601 datetime.' })
      .optional()
      .describe('Window end to check scheduling availability'),
  })
  .refine(
    (data) =>
      (data.available_start === undefined) ===
      (data.available_end === undefined),
    {
      message: 'available_start and available_end must be provided together.',
      path: ['available_start'],
    },
  )
  .refine(
    (data) =>
      data.available_start === undefined ||
      data.available_end === undefined ||
      new Date(data.available_end).getTime() >
        new Date(data.available_start).getTime(),
    {
      message: 'available_end must be after available_start.',
      path: ['available_end'],
    },
  );

export class GetOperationsStaffByIdQueryDto extends createZodDto(
  GetOperationsStaffByIdQuerySchema,
) {}

export const StaffDirectoryItemSchema = z.object({
  staff_id: z.string(),
  user_name: z.string(),
  email: z.string().email(),
  phone_number: z.string().nullable(),
  display_name: z.string().nullable(),
  profile_picture_url: z.string().nullable(),
  job_title: z.string(),
  staff_type: z.enum(staff_type),
  working_hours: z.number().int(),
  staff_status: z.enum(staff_status),
  account_status: z.enum(account_status),
  active_assignments_count: z.number().int(),
  in_progress_count: z.number().int(),
  completed_today_count: z.number().int(),
  is_available_in_window: z.boolean().optional(),
  conflicting_slots_count: z.number().int().optional(),
});

export class StaffDirectoryItemDto extends createZodDto(
  StaffDirectoryItemSchema,
) {}

export const StaffKeysetCursorSchema = z.object({
  after_created_at: z.string().datetime(),
  after_staff_id: z.string(),
});

export class ListOperationsStaffResponseDto extends createZodDto(
  z.object({
    items: z.array(StaffDirectoryItemSchema),
    next_cursor: StaffKeysetCursorSchema.nullable(),
    has_more: z.boolean(),
  }),
) {}

export const GetStaffScheduleQuerySchema = z
  .object({
    from: z
      .string()
      .datetime({ message: 'from must be an ISO 8601 datetime.' })
      .describe('Schedule range start (ISO 8601 UTC)'),
    to: z
      .string()
      .datetime({ message: 'to must be an ISO 8601 datetime.' })
      .describe('Schedule range end (ISO 8601 UTC)'),
  })
  .refine(
    (data) => new Date(data.to).getTime() > new Date(data.from).getTime(),
    {
      message: 'to must be after from.',
      path: ['to'],
    },
  );

export class GetStaffScheduleQueryDto extends createZodDto(
  GetStaffScheduleQuerySchema,
) {}

export const StaffScheduleSlotSchema = z.object({
  assignment_id: z.string(),
  concern_code: z.enum(concern_type),
  work_status: z.enum(assignment_work_status),
  priority: z.enum(assignment_priority),
  scheduled_start: z.string().datetime(),
  scheduled_end: z.string().datetime(),
});

export class StaffScheduleResponseDto extends createZodDto(
  z.object({
    staff: z.object({
      staff_id: z.string(),
      display_name: z.string().nullable(),
      user_name: z.string(),
      staff_type: z.enum(staff_type),
      working_hours: z.number().int(),
      staff_status: z.enum(staff_status),
    }),
    from: z.string().datetime(),
    to: z.string().datetime(),
    slots: z.array(StaffScheduleSlotSchema),
  }),
) {}
