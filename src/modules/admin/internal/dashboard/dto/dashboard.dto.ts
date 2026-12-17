import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  landlord_owner_type,
  staff_status,
  staff_type,
  user_role_type,
} from '../../../../../generated/prisma/enums.js';
import { KeysetLimitSchema } from '../../../../../shared/schemas/common.schemas.js';

// =========================================================
// Shared Primitives & Validation Helpers
// =========================================================

export const ReportSortDirectionSchema = z
  .enum(['asc', 'desc'])
  .default('desc')
  .describe('Sort direction (asc or desc)');

// =========================================================
// 1. Managerial Dashboard Stats Response
// =========================================================

const NumericRangeStatsSchema = z.object({
  min: z.number().nullable().describe('Minimum value, or null when empty'),
  max: z.number().nullable().describe('Maximum value, or null when empty'),
  avg: z.number().nullable().describe('Average value, or null when empty'),
});

const ReviewAggregateStatsSchema = z.object({
  total: z.number().int().nonnegative().describe('Total review count'),
  avg_rating: z
    .number()
    .nullable()
    .describe('Average review rating (1.00-5.00), or null when none'),
  min_rating: z
    .number()
    .nullable()
    .describe('Minimum review rating, or null when none'),
  max_rating: z
    .number()
    .nullable()
    .describe('Maximum review rating, or null when none'),
});

export const AdminDashboardStatsResponseSchema = z.object({
  generated_at: z
    .string()
    .datetime()
    .describe('UTC timestamp when the snapshot was computed'),
  timezone: z.string().describe('IANA time zone used for calendar buckets'),
  users: z.object({
    total: z.number().int().nonnegative(),
    by_role: z.object({
      standard: z.number().int().nonnegative(),
      landlord: z.number().int().nonnegative(),
      staff: z.number().int().nonnegative(),
      moderator: z.number().int().nonnegative(),
      admin: z.number().int().nonnegative(),
    }),
    new_last_7_days: z.number().int().nonnegative(),
    landlords_new_last_7_days: z.number().int().nonnegative(),
    locked: z.number().int().nonnegative(),
    signups_by_day: z.array(
      z.object({
        date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .describe('Local calendar day (YYYY-MM-DD)'),
        count: z.number().int().nonnegative(),
      }),
    ),
  }),
  verification_requests: z.object({
    total: z.number().int().nonnegative(),
    by_status: z.object({
      pending: z.number().int().nonnegative(),
      assigned: z.number().int().nonnegative(),
      completed: z.number().int().nonnegative(),
      cancelled: z.number().int().nonnegative(),
    }),
  }),
  listings: z.object({
    total: z.number().int().nonnegative(),
    by_status: z.object({
      published: z.number().int().nonnegative(),
      paused: z.number().int().nonnegative(),
      archived: z.number().int().nonnegative(),
    }),
    rent_stats: NumericRangeStatsSchema.describe(
      'Min, max, and average rent across published listings',
    ),
  }),
  apartments: z.object({
    total: z.number().int().nonnegative(),
    new_last_7_days: z.number().int().nonnegative(),
    rating_stats: z.object({
      rated_count: z.number().int().nonnegative(),
      avg: z.number().nullable(),
      min: z.number().nullable(),
      max: z.number().nullable(),
    }),
  }),
  rentals: z.object({
    active_contracts: z.number().int().nonnegative(),
    ending_this_month: z.number().int().nonnegative(),
    rent_due_this_month: z
      .number()
      .nonnegative()
      .describe(
        'Total agreed rent across active contracts overlapping the current month',
      ),
    contract_rent_stats: NumericRangeStatsSchema.describe(
      'Min, max, and average agreed rent across active contracts',
    ),
  }),
  reviews: z.object({
    property: ReviewAggregateStatsSchema,
    person: ReviewAggregateStatsSchema,
  }),
  assignments: z.object({
    total: z.number().int().nonnegative(),
    completed: z.number().int().nonnegative(),
    by_status: z.object({
      assigned: z.number().int().nonnegative(),
      accepted: z.number().int().nonnegative(),
      in_progress: z.number().int().nonnegative(),
      completed: z.number().int().nonnegative(),
      declined: z.number().int().nonnegative(),
      no_show: z.number().int().nonnegative(),
      cancelled: z.number().int().nonnegative(),
    }),
  }),
  top_rated: z.object({
    apartments: z.array(
      z.object({
        apartment_id: z.string(),
        neighborhood: z.string(),
        city: z.string(),
        rating: z.number(),
      }),
    ),
    tenants: z.array(
      z.object({
        user_id: z.string(),
        display_name: z.string(),
        location: z.string().nullable(),
        rating_value: z.number(),
      }),
    ),
  }),
  previews: z.object({
    newest_members: z.array(
      z.object({
        user_id: z.string(),
        user_name: z.string(),
        role_type: z.enum(user_role_type),
        created_at: z.string().datetime(),
      }),
    ),
    oldest_pending_verifications: z.array(
      z.object({
        request_id: z.string(),
        apartment_id: z.string(),
        created_at: z.string().datetime(),
      }),
    ),
    locked_users: z.array(
      z.object({
        user_id: z.string(),
        user_name: z.string(),
        role_type: z.enum(user_role_type),
        locked_until: z.string().datetime(),
      }),
    ),
  }),
});

export class AdminDashboardStatsResponseDto extends createZodDto(
  AdminDashboardStatsResponseSchema,
) {}

// =========================================================
// 2. Detailed Report #1: Properties & Rent by City / Neighborhood
// =========================================================

export const PROPERTIES_BY_CITY_SORT_FIELDS = [
  'apartments_count',
  'published_listings_count',
  'active_contracts_count',
  'min_rent',
  'avg_rent',
  'max_rent',
  'avg_rating',
  'city',
] as const;

export const PropertiesByCityReportQuerySchema = z.object({
  sort_by: z
    .enum(PROPERTIES_BY_CITY_SORT_FIELDS)
    .default('apartments_count')
    .describe('Metric column to sort by'),
  sort_dir: ReportSortDirectionSchema,
  limit: KeysetLimitSchema,
});

export class PropertiesByCityReportQueryDto extends createZodDto(
  PropertiesByCityReportQuerySchema,
) {}

export const PropertiesByCityRowSchema = z.object({
  city: z.string(),
  neighborhood: z.string(),
  apartments_count: z.number().int().nonnegative(),
  published_listings_count: z.number().int().nonnegative(),
  active_contracts_count: z.number().int().nonnegative(),
  min_rent: z.number().nullable(),
  avg_rent: z.number().nullable(),
  max_rent: z.number().nullable(),
  avg_rating: z.number().nullable(),
});

export const PropertiesByCityReportResponseSchema = z.object({
  generated_at: z.string().datetime(),
  items: z.array(PropertiesByCityRowSchema),
});

export class PropertiesByCityReportResponseDto extends createZodDto(
  PropertiesByCityReportResponseSchema,
) {}

// =========================================================
// 3. Detailed Report #2: Staff Performance
// =========================================================

export const STAFF_PERFORMANCE_SORT_FIELDS = [
  'completed_count',
  'total_assignments',
  'completion_rate',
  'active_count',
  'declined_count',
  'user_name',
] as const;

export const StaffPerformanceReportQuerySchema = z.object({
  staff_type: z
    .enum(staff_type)
    .optional()
    .describe('Optional filter by staff specialization (field or office)'),
  sort_by: z
    .enum(STAFF_PERFORMANCE_SORT_FIELDS)
    .default('completed_count')
    .describe('Metric column to sort by'),
  sort_dir: ReportSortDirectionSchema,
  limit: KeysetLimitSchema,
});

export class StaffPerformanceReportQueryDto extends createZodDto(
  StaffPerformanceReportQuerySchema,
) {}

export const StaffPerformanceRowSchema = z.object({
  staff_id: z.string(),
  user_name: z.string(),
  display_name: z.string().nullable(),
  job_title: z.string(),
  staff_type: z.enum(staff_type),
  staff_status: z.enum(staff_status),
  total_assignments: z.number().int().nonnegative(),
  active_count: z.number().int().nonnegative(),
  completed_count: z.number().int().nonnegative(),
  declined_count: z.number().int().nonnegative(),
  no_show_count: z.number().int().nonnegative(),
  cancelled_count: z.number().int().nonnegative(),
  completion_rate: z
    .number()
    .nullable()
    .describe('Percentage of completed assignments (0-100), or null if 0'),
});

export const StaffPerformanceReportResponseSchema = z.object({
  generated_at: z.string().datetime(),
  items: z.array(StaffPerformanceRowSchema),
});

export class StaffPerformanceReportResponseDto extends createZodDto(
  StaffPerformanceReportResponseSchema,
) {}

// =========================================================
// 4. Detailed Report #3: Landlord Revenue & Contracts
// =========================================================

export const LANDLORD_REVENUE_SORT_FIELDS = [
  'active_monthly_rent',
  'active_contracts_count',
  'apartments_count',
  'published_listings_count',
  'avg_apartment_rating',
  'user_name',
] as const;

export const LandlordRevenueReportQuerySchema = z.object({
  owner_type: z
    .enum(landlord_owner_type)
    .optional()
    .describe('Optional filter by landlord ownership type'),
  sort_by: z
    .enum(LANDLORD_REVENUE_SORT_FIELDS)
    .default('active_monthly_rent')
    .describe('Metric column to sort by'),
  sort_dir: ReportSortDirectionSchema,
  limit: KeysetLimitSchema,
});

export class LandlordRevenueReportQueryDto extends createZodDto(
  LandlordRevenueReportQuerySchema,
) {}

export const LandlordRevenueRowSchema = z.object({
  landlord_id: z.string(),
  user_name: z.string(),
  business_name: z.string().nullable(),
  owner_type: z.enum(landlord_owner_type),
  apartments_count: z.number().int().nonnegative(),
  published_listings_count: z.number().int().nonnegative(),
  active_contracts_count: z.number().int().nonnegative(),
  completed_contracts_count: z.number().int().nonnegative(),
  active_monthly_rent: z.number().nonnegative(),
  avg_contract_rent: z.number().nullable(),
  avg_apartment_rating: z.number().nullable(),
});

export const LandlordRevenueReportResponseSchema = z.object({
  generated_at: z.string().datetime(),
  items: z.array(LandlordRevenueRowSchema),
});

export class LandlordRevenueReportResponseDto extends createZodDto(
  LandlordRevenueReportResponseSchema,
) {}
