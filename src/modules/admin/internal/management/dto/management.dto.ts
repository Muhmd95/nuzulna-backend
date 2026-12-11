import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import {
  account_status,
  gender_type,
  staff_status,
  staff_type,
  user_role_type,
} from '../../../../../generated/prisma/enums.js';
import { parseEgyptianNationalId } from '../../../../identity/public/auth.crypto.js';

// =========================================================
// Shared Primitives & Pagination
// =========================================================

const PositiveIdSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d*$/, 'ID must be a positive integer string.');

const QueryBooleanSchema = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');

const UserNameSchema = z
  .string()
  .trim()
  .min(3, 'Username must be at least 3 characters.')
  .max(50, 'Username must be at most 50 characters.')
  .regex(/^\S+$/, 'Username cannot contain spaces.')
  .describe('Unique case-insensitive username');

const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Please enter a valid email address.')
  .max(255, 'Email must be at most 255 characters.')
  .describe('Unique email address');

const NationalIdSchema = z
  .string()
  .trim()
  .regex(/^[23]\d{13}$/, 'National ID must be 14 digits starting with 2 or 3.')
  .refine(
    (value) => parseEgyptianNationalId(value) !== null,
    'National ID contains an invalid or future birth date.',
  )
  .describe('14-digit Egyptian national ID');

const PasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters.')
  .max(128, 'Password must be at most 128 characters.')
  .describe('Account password');

const PhoneNumberSchema = z
  .string()
  .trim()
  .min(7, 'Phone number must be at least 7 characters.')
  .max(20, 'Phone number must be at most 20 characters.');

const IsoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format.')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return (
      !Number.isNaN(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value
    );
  }, 'Date must be a valid calendar date.');

const SearchSchema = z
  .string()
  .trim()
  .min(1, 'Search query must not be empty.')
  .max(100, 'Search query must be at most 100 characters.')
  .optional()
  .describe('Case-insensitive search query');

const KeysetFields = {
  after_created_at: z
    .string()
    .datetime()
    .optional()
    .describe('Keyset cursor: created_at of the last item on previous page'),
  after_user_id: PositiveIdSchema.optional().describe(
    'Keyset cursor: user_id of the last item on previous page',
  ),
  limit: z.coerce
    .number()
    .int()
    .min(1, 'Limit must be at least 1.')
    .max(50, 'Limit must be at most 50.')
    .default(20)
    .describe('Maximum items to return (1-50, default 20)'),
};

const CursorSchema = z.object({
  after_created_at: z.string().datetime(),
  after_user_id: z.string(),
});

function hasValidKeysetPair(data: {
  readonly after_created_at?: string | undefined;
  readonly after_user_id?: string | undefined;
}): boolean {
  return (
    (data.after_created_at === undefined) === (data.after_user_id === undefined)
  );
}

const KEYSET_PAIR_ERROR = {
  message:
    'after_created_at and after_user_id must be provided together for keyset pagination.',
  path: ['after_created_at'],
};

const BaseProvisionSchema = z.object({
  user_name: UserNameSchema,
  email: EmailSchema,
  password: PasswordSchema,
  national_id: NationalIdSchema,
  phone_number: PhoneNumberSchema.optional().describe('Optional phone number'),
});

// =========================================================
// Route Params
// =========================================================

export class AdminUserIdParamDto extends createZodDto(
  z.object({ userId: PositiveIdSchema.describe('Target user ID') }),
) {}

export class AdminStaffIdParamDto extends createZodDto(
  z.object({ staffId: PositiveIdSchema.describe('Target staff ID') }),
) {}

export class AdminModeratorIdParamDto extends createZodDto(
  z.object({ moderatorId: PositiveIdSchema.describe('Target moderator ID') }),
) {}

export class AdminIdParamDto extends createZodDto(
  z.object({ adminId: PositiveIdSchema.describe('Target admin ID') }),
) {}

// =========================================================
// Users (/admin/users)
// =========================================================

export const AdminListUsersQuerySchema = z
  .object({
    search: SearchSchema,
    role_type: z.enum(user_role_type).optional().describe('Filter by role'),
    account_status: z
      .enum(account_status)
      .optional()
      .describe('Filter by account status'),
    is_locked: QueryBooleanSchema.optional().describe(
      'Filter by current lockout state',
    ),
    ...KeysetFields,
  })
  .refine(hasValidKeysetPair, KEYSET_PAIR_ERROR);

export class AdminListUsersQueryDto extends createZodDto(
  AdminListUsersQuerySchema,
) {}

export const AdminUserResponseSchema = z.object({
  user_id: z.string(),
  user_name: z.string(),
  email: z.string().email(),
  email_verified_at: z.string().datetime().nullable(),
  phone_number: z.string().nullable(),
  national_id: z.string(),
  gender: z.enum(gender_type).nullable(),
  birth_date: z.string().nullable(),
  role_type: z.enum(user_role_type),
  account_status: z.enum(account_status),
  failed_attempts: z.number().int(),
  locked_until: z.string().datetime().nullable(),
  last_login_at: z.string().datetime().nullable(),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime(),
});

export class AdminUserResponseDto extends createZodDto(
  AdminUserResponseSchema,
) {}

export class AdminListUsersResponseDto extends createZodDto(
  z.object({
    items: z.array(AdminUserResponseSchema),
    next_cursor: CursorSchema.nullable(),
    has_more: z.boolean(),
  }),
) {}

export const AdminUpdateUserSchema = z
  .object({
    user_name: UserNameSchema.optional(),
    email: EmailSchema.optional(),
    phone_number: PhoneNumberSchema.nullable().optional(),
    national_id: NationalIdSchema.optional(),
  })
  .refine(
    (data) => Object.keys(data).length > 0,
    'At least one user field must be provided.',
  );

export class AdminUpdateUserDto extends createZodDto(AdminUpdateUserSchema) {}

export const AdminUpdateUserStatusSchema = z.object({
  account_status: z
    .enum(account_status)
    .describe('Target account status to apply'),
});

export class AdminUpdateUserStatusDto extends createZodDto(
  AdminUpdateUserStatusSchema,
) {}

// =========================================================
// Staff (/admin/staff)
// =========================================================

export const CreateStaffSchema = BaseProvisionSchema.extend({
  job_title: z
    .string()
    .trim()
    .min(2, 'Job title must be at least 2 characters.')
    .max(100, 'Job title must be at most 100 characters.')
    .describe('Staff job title'),
  salary: z
    .number()
    .int('Salary must be an integer.')
    .min(0, 'Salary cannot be negative.')
    .describe('Monthly salary (>= 0)'),
  hire_date: IsoDateSchema.describe('Hire date (YYYY-MM-DD)'),
  working_hours: z
    .number()
    .int('Working hours must be an integer.')
    .min(1, 'Working hours must be between 1 and 168.')
    .max(168, 'Working hours must be between 1 and 168.')
    .describe('Weekly working hours (1-168)'),
  status: z
    .enum(staff_status)
    .default(staff_status.active)
    .describe('Initial staff status'),
  staff_type: z
    .enum(staff_type)
    .default(staff_type.field)
    .describe('Operational specialization (field or office)'),
});

export class CreateStaffDto extends createZodDto(CreateStaffSchema) {}

export const AdminListStaffQuerySchema = z
  .object({
    status: z.enum(staff_status).optional().describe('Filter by staff status'),
    staff_type: z
      .enum(staff_type)
      .optional()
      .describe('Filter by staff specialization'),
    search: SearchSchema,
    ...KeysetFields,
    min_salary: z.coerce
      .number()
      .int()
      .min(0, 'Minimum salary cannot be negative.')
      .optional()
      .describe('Filter by minimum salary (>= 0)'),
    max_salary: z.coerce
      .number()
      .int()
      .min(0, 'Maximum salary cannot be negative.')
      .optional()
      .describe('Filter by maximum salary (>= 0)'),
  })
  .refine(hasValidKeysetPair, KEYSET_PAIR_ERROR)
  .refine(
    (data) =>
      data.min_salary === undefined ||
      data.max_salary === undefined ||
      data.min_salary <= data.max_salary,
    {
      message: 'min_salary cannot be greater than max_salary.',
      path: ['min_salary'],
    },
  );

export class AdminListStaffQueryDto extends createZodDto(
  AdminListStaffQuerySchema,
) {}

export const UpdateStaffSchema = z
  .object({
    job_title: CreateStaffSchema.shape.job_title.optional(),
    salary: CreateStaffSchema.shape.salary.optional(),
    working_hours: CreateStaffSchema.shape.working_hours.optional(),
    status: z.enum(staff_status).optional(),
    staff_type: z.enum(staff_type).optional(),
  })
  .refine(
    (data) => Object.keys(data).length > 0,
    'At least one staff field must be provided.',
  );

export class UpdateStaffDto extends createZodDto(UpdateStaffSchema) {}

export const StaffResponseSchema = z.object({
  staff_id: z.string(),
  user_name: z.string(),
  email: z.string().email(),
  phone_number: z.string().nullable(),
  account_status: z.enum(account_status),
  job_title: z.string(),
  salary: z.number().int(),
  hire_date: z.string(),
  working_hours: z.number().int(),
  status: z.enum(staff_status),
  staff_type: z.enum(staff_type),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime(),
});

export class StaffResponseDto extends createZodDto(StaffResponseSchema) {}

export const AdminStaffOverviewResponseSchema = StaffResponseSchema.extend({
  national_id: z.string(),
  display_name: z.string().nullable(),
  active_assignments_count: z.number().int(),
  total_completed_count: z.number().int(),
  total_declined_count: z.number().int(),
});

export class AdminStaffOverviewResponseDto extends createZodDto(
  AdminStaffOverviewResponseSchema,
) {}

export class AdminListStaffResponseDto extends createZodDto(
  z.object({
    items: z.array(AdminStaffOverviewResponseSchema),
    next_cursor: CursorSchema.nullable(),
    has_more: z.boolean(),
  }),
) {}

// =========================================================
// Moderators (/admin/moderators)
// =========================================================

export const CreateModeratorSchema = BaseProvisionSchema.extend({
  can_assign_staff: z.boolean().default(true),
  can_verify_students: z.boolean().default(true),
  can_verify_apartments: z.boolean().default(true),
  can_moderate_reviews: z.boolean().default(true),
  can_moderate_listings: z.boolean().default(true),
  can_manage_users: z.boolean().default(true),
});

export class CreateModeratorDto extends createZodDto(CreateModeratorSchema) {}

export const AdminListModeratorsQuerySchema = z
  .object({
    account_status: z
      .enum(account_status)
      .optional()
      .describe('Filter by account status'),
    search: SearchSchema,
    ...KeysetFields,
  })
  .refine(hasValidKeysetPair, KEYSET_PAIR_ERROR);

export class AdminListModeratorsQueryDto extends createZodDto(
  AdminListModeratorsQuerySchema,
) {}

export const UpdateModeratorSchema = z
  .object({
    can_assign_staff: z.boolean().optional(),
    can_verify_students: z.boolean().optional(),
    can_verify_apartments: z.boolean().optional(),
    can_moderate_reviews: z.boolean().optional(),
    can_moderate_listings: z.boolean().optional(),
    can_manage_users: z.boolean().optional(),
  })
  .refine(
    (data) => Object.keys(data).length > 0,
    'At least one moderator field must be provided.',
  );

export class UpdateModeratorDto extends createZodDto(UpdateModeratorSchema) {}

export const ModeratorResponseSchema = z.object({
  moderator_id: z.string(),
  user_name: z.string(),
  email: z.string().email(),
  phone_number: z.string().nullable(),
  account_status: z.enum(account_status),
  can_assign_staff: z.boolean(),
  can_verify_students: z.boolean(),
  can_verify_apartments: z.boolean(),
  can_moderate_reviews: z.boolean(),
  can_moderate_listings: z.boolean(),
  can_manage_users: z.boolean(),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime(),
});

export class ModeratorResponseDto extends createZodDto(
  ModeratorResponseSchema,
) {}

export class AdminListModeratorsResponseDto extends createZodDto(
  z.object({
    items: z.array(ModeratorResponseSchema),
    next_cursor: CursorSchema.nullable(),
    has_more: z.boolean(),
  }),
) {}

// =========================================================
// Admins (/admin/admins)
// =========================================================

export class CreateAdminDto extends createZodDto(BaseProvisionSchema) {}

export const AdminListAdminsQuerySchema = z
  .object({
    account_status: z
      .enum(account_status)
      .optional()
      .describe('Filter by account status'),
    search: SearchSchema,
    ...KeysetFields,
  })
  .refine(hasValidKeysetPair, KEYSET_PAIR_ERROR);

export class AdminListAdminsQueryDto extends createZodDto(
  AdminListAdminsQuerySchema,
) {}

export const AdminAccountResponseSchema = z.object({
  admin_id: z.string(),
  user_name: z.string(),
  email: z.string().email(),
  phone_number: z.string().nullable(),
  account_status: z.enum(account_status),
  created_at: z.string().datetime(),
  updated_at: z.string().datetime(),
});

export class AdminAccountResponseDto extends createZodDto(
  AdminAccountResponseSchema,
) {}

export class AdminListAdminsResponseDto extends createZodDto(
  z.object({
    items: z.array(AdminAccountResponseSchema),
    next_cursor: CursorSchema.nullable(),
    has_more: z.boolean(),
  }),
) {}
