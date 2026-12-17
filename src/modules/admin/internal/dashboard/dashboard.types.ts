import type { Prisma } from '../../../../generated/prisma/client.js';
import type {
  landlord_owner_type,
  staff_status,
  staff_type,
  user_role_type,
} from '../../../../generated/prisma/enums.js';

export type ReportSortDirection = 'asc' | 'desc';

export type PropertiesByCitySortBy =
  | 'apartments_count'
  | 'published_listings_count'
  | 'active_contracts_count'
  | 'min_rent'
  | 'avg_rent'
  | 'max_rent'
  | 'avg_rating'
  | 'city';

export type StaffPerformanceSortBy =
  | 'completed_count'
  | 'total_assignments'
  | 'completion_rate'
  | 'active_count'
  | 'declined_count'
  | 'user_name';

export type LandlordRevenueSortBy =
  | 'active_monthly_rent'
  | 'active_contracts_count'
  | 'apartments_count'
  | 'published_listings_count'
  | 'avg_apartment_rating'
  | 'user_name';

export interface PropertiesByCityReportInput {
  readonly sortBy: PropertiesByCitySortBy;
  readonly sortDir: ReportSortDirection;
  readonly limit: number;
}

export interface StaffPerformanceReportInput {
  readonly staffType?: staff_type | undefined;
  readonly sortBy: StaffPerformanceSortBy;
  readonly sortDir: ReportSortDirection;
  readonly limit: number;
}

export interface LandlordRevenueReportInput {
  readonly ownerType?: landlord_owner_type | undefined;
  readonly sortBy: LandlordRevenueSortBy;
  readonly sortDir: ReportSortDirection;
  readonly limit: number;
}

export interface DashboardKpisRecord {
  readonly generated_at: Date;
  readonly users_total: number;
  readonly users_standard: number;
  readonly users_landlord: number;
  readonly users_staff: number;
  readonly users_moderator: number;
  readonly users_admin: number;
  readonly users_new_last_7_days: number;
  readonly landlords_new_last_7_days: number;
  readonly users_locked: number;
  readonly verifications_total: number;
  readonly verifications_pending: number;
  readonly verifications_assigned: number;
  readonly verifications_completed: number;
  readonly verifications_cancelled: number;
  readonly listings_total: number;
  readonly listings_published: number;
  readonly listings_paused: number;
  readonly listings_archived: number;
  readonly listings_rent_min: number | null;
  readonly listings_rent_max: number | null;
  readonly listings_rent_avg: number | null;
  readonly apartments_total: number;
  readonly apartments_new_last_7_days: number;
  readonly apartments_rated_count: number;
  readonly apartments_rating_avg: number | null;
  readonly apartments_rating_min: number | null;
  readonly apartments_rating_max: number | null;
  readonly contracts_active: number;
  readonly contracts_ending_this_month: number;
  readonly rent_due_this_month: number;
  readonly contracts_rent_min: number | null;
  readonly contracts_rent_max: number | null;
  readonly contracts_rent_avg: number | null;
  readonly property_reviews_total: number;
  readonly property_reviews_avg_rating: number | null;
  readonly property_reviews_min_rating: number | null;
  readonly property_reviews_max_rating: number | null;
  readonly person_reviews_total: number;
  readonly person_reviews_avg_rating: number | null;
  readonly person_reviews_min_rating: number | null;
  readonly person_reviews_max_rating: number | null;
  readonly assignments_total: number;
  readonly assignments_assigned: number;
  readonly assignments_accepted: number;
  readonly assignments_in_progress: number;
  readonly assignments_completed: number;
  readonly assignments_declined: number;
  readonly assignments_no_show: number;
  readonly assignments_cancelled: number;
}

export interface SignupByDayRecord {
  readonly signup_date: string;
  readonly signup_count: number;
}

export interface TopRatedApartmentRecord {
  readonly id: bigint;
  readonly neighborhood: string;
  readonly city: string;
  readonly rating: Prisma.Decimal | null;
}

export interface TopRatedTenantRecord {
  readonly user_id: bigint;
  readonly display_name: string;
  readonly location: string | null;
  readonly rating_value: Prisma.Decimal | null;
}

export interface NewestMemberRecord {
  readonly user_id: bigint;
  readonly user_name: string;
  readonly role_type: user_role_type;
  readonly created_at: Date;
}

export interface OldestPendingVerificationRecord {
  readonly id: bigint;
  readonly apartment_id: bigint;
  readonly created_at: Date;
}

export interface LockedUserRecord {
  readonly user_id: bigint;
  readonly locked_until: Date | null;
  readonly users: {
    readonly user_name: string;
    readonly role_type: user_role_type;
  };
}

export interface DashboardStatsSnapshotRecord {
  readonly kpis: DashboardKpisRecord;
  readonly signupsByDay: readonly SignupByDayRecord[];
  readonly topApartments: readonly TopRatedApartmentRecord[];
  readonly topTenants: readonly TopRatedTenantRecord[];
  readonly newestMembers: readonly NewestMemberRecord[];
  readonly oldestPendingVerifications: readonly OldestPendingVerificationRecord[];
  readonly lockedUsers: readonly LockedUserRecord[];
}

export interface PropertiesByCityRowRecord {
  readonly city: string;
  readonly neighborhood: string;
  readonly apartments_count: number;
  readonly published_listings_count: number;
  readonly active_contracts_count: number;
  readonly min_rent: number | null;
  readonly avg_rent: number | null;
  readonly max_rent: number | null;
  readonly avg_rating: number | null;
}

export interface StaffPerformanceRowRecord {
  readonly staff_id: string;
  readonly user_name: string;
  readonly display_name: string | null;
  readonly job_title: string;
  readonly staff_type: staff_type;
  readonly staff_status: staff_status;
  readonly total_assignments: number;
  readonly active_count: number;
  readonly completed_count: number;
  readonly declined_count: number;
  readonly no_show_count: number;
  readonly cancelled_count: number;
  readonly completion_rate: number | null;
}

export interface LandlordRevenueRowRecord {
  readonly landlord_id: string;
  readonly user_name: string;
  readonly business_name: string | null;
  readonly owner_type: landlord_owner_type;
  readonly apartments_count: number;
  readonly published_listings_count: number;
  readonly active_contracts_count: number;
  readonly completed_contracts_count: number;
  readonly active_monthly_rent: number;
  readonly avg_contract_rent: number | null;
  readonly avg_apartment_rating: number | null;
}
