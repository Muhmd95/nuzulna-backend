import type {
  account_status,
  gender_type,
  staff_status,
  staff_type,
  user_role_type,
} from '../../../../generated/prisma/enums.js';

export const DELETED_USER_SENTINEL_ID = -1n;

export interface KeysetPage<T> {
  readonly items: readonly T[];
  readonly hasMore: boolean;
}

export interface KeysetCursorInput {
  readonly afterCreatedAt?: Date | undefined;
  readonly afterUserId?: bigint | undefined;
  readonly limit: number;
}

export interface AdminListUsersInput extends KeysetCursorInput {
  readonly search?: string | undefined;
  readonly roleType?: user_role_type | undefined;
  readonly accountStatus?: account_status | undefined;
  readonly isLocked?: boolean | undefined;
}

export interface AdminUserRecord {
  readonly user_id: bigint;
  readonly user_name: string;
  readonly email: string;
  readonly email_verified_at: Date | null;
  readonly phone_number: string | null;
  readonly national_id: string;
  readonly gender: gender_type | null;
  readonly birth_date: Date | null;
  readonly role_type: user_role_type;
  readonly account_status: account_status;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly user_credentials: {
    readonly failed_attempts: number;
    readonly locked_until: Date | null;
    readonly last_login_at: Date | null;
  } | null;
}

export interface AdminUpdateUserInput {
  readonly userId: bigint;
  readonly userName?: string | undefined;
  readonly email?: string | undefined;
  readonly phoneNumber?: string | null | undefined;
  readonly nationalId?: string | undefined;
  readonly gender?: gender_type | undefined;
  readonly birthDate?: Date | undefined;
}

export interface BaseProvisionInput {
  readonly userName: string;
  readonly email: string;
  readonly passwordHash: string;
  readonly nationalId: string;
  readonly birthDate: Date;
  readonly gender: gender_type;
  readonly phoneNumber?: string | undefined;
}

export interface CreateStaffInput extends BaseProvisionInput {
  readonly jobTitle: string;
  readonly salary: number;
  readonly hireDate: Date;
  readonly workingHours: number;
  readonly status: staff_status;
  readonly staffType: staff_type;
}

export interface AdminListStaffInput extends KeysetCursorInput {
  readonly status?: staff_status | undefined;
  readonly staffType?: staff_type | undefined;
  readonly search?: string | undefined;
  readonly minSalary?: number | undefined;
  readonly maxSalary?: number | undefined;
}

export interface UpdateStaffInput {
  readonly staffId: bigint;
  readonly jobTitle?: string | undefined;
  readonly salary?: number | undefined;
  readonly workingHours?: number | undefined;
  readonly status?: staff_status | undefined;
  readonly staffType?: staff_type | undefined;
}

export interface StaffMemberRecord {
  readonly staff_id: bigint;
  readonly job_title: string;
  readonly salary: number;
  readonly hire_date: Date;
  readonly working_hours: number;
  readonly status: staff_status;
  readonly staff_type: staff_type;
  readonly updated_at: Date;
  readonly users: {
    readonly user_name: string;
    readonly email: string;
    readonly phone_number: string | null;
    readonly account_status: account_status;
    readonly created_at: Date;
  };
}

export interface AdminStaffOverviewRecord {
  readonly staff_id: bigint;
  readonly user_name: string;
  readonly email: string;
  readonly phone_number: string | null;
  readonly national_id: string;
  readonly display_name: string | null;
  readonly job_title: string;
  readonly staff_type: staff_type;
  readonly salary: number;
  readonly hire_date: Date;
  readonly working_hours: number;
  readonly staff_status: staff_status;
  readonly account_status: account_status;
  readonly active_assignments_count: number;
  readonly total_completed_count: number;
  readonly total_declined_count: number;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface CreateModeratorInput extends BaseProvisionInput {
  readonly canAssignStaff: boolean;
  readonly canVerifyStudents: boolean;
  readonly canVerifyApartments: boolean;
  readonly canModerateReviews: boolean;
  readonly canModerateListings: boolean;
  readonly canManageUsers: boolean;
}

export interface AdminListModeratorsInput extends KeysetCursorInput {
  readonly accountStatus?: account_status | undefined;
  readonly search?: string | undefined;
}

export interface UpdateModeratorInput {
  readonly moderatorId: bigint;
  readonly canAssignStaff?: boolean | undefined;
  readonly canVerifyStudents?: boolean | undefined;
  readonly canVerifyApartments?: boolean | undefined;
  readonly canModerateReviews?: boolean | undefined;
  readonly canModerateListings?: boolean | undefined;
  readonly canManageUsers?: boolean | undefined;
}

export interface ModeratorRecord {
  readonly moderator_id: bigint;
  readonly can_assign_staff: boolean;
  readonly can_verify_students: boolean;
  readonly can_verify_apartments: boolean;
  readonly can_moderate_reviews: boolean;
  readonly can_moderate_listings: boolean;
  readonly can_manage_users: boolean;
  readonly updated_at: Date;
  readonly users: {
    readonly user_name: string;
    readonly email: string;
    readonly phone_number: string | null;
    readonly account_status: account_status;
    readonly created_at: Date;
  };
}

export interface AdminListAdminsInput extends KeysetCursorInput {
  readonly accountStatus?: account_status | undefined;
  readonly search?: string | undefined;
}

export interface AdminRecord {
  readonly admin_id: bigint;
  readonly updated_at: Date;
  readonly users: {
    readonly user_name: string;
    readonly email: string;
    readonly phone_number: string | null;
    readonly account_status: account_status;
    readonly created_at: Date;
  };
}
