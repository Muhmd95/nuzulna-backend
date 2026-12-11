import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { account_status } from '../../../../generated/prisma/enums.js';
import { DomainError } from '../../../../shared/errors/index.js';
import {
  extractEgyptianNationalIdDetails,
  hashPassword,
} from '../../../identity/public/auth.crypto.js';
import type { AuthenticatedUser } from '../../../identity/public/auth.types.js';
import {
  AdminAccountResponseDto,
  type AdminListAdminsQueryDto,
  AdminListAdminsResponseDto,
  type AdminListModeratorsQueryDto,
  AdminListModeratorsResponseDto,
  type AdminListStaffQueryDto,
  AdminListStaffResponseDto,
  type AdminListUsersQueryDto,
  AdminListUsersResponseDto,
  AdminStaffOverviewResponseDto,
  type AdminUpdateUserDto,
  type AdminUpdateUserStatusDto,
  AdminUserResponseDto,
  type CreateAdminDto,
  type CreateModeratorDto,
  type CreateStaffDto,
  ModeratorResponseDto,
  StaffResponseDto,
  type UpdateModeratorDto,
  type UpdateStaffDto,
} from './dto/management.dto.js';
import { ManagementRepository } from './management.repository.js';
import type {
  AdminRecord,
  AdminStaffOverviewRecord,
  AdminUpdateUserInput,
  AdminUserRecord,
  ModeratorRecord,
  StaffMemberRecord,
  UpdateModeratorInput,
  UpdateStaffInput,
} from './management.types.js';

/** Business workflows for admin user moderation and staff/moderator/admin management. */
@Injectable()
export class ManagementService {
  constructor(
    @Inject(ManagementRepository)
    private readonly repository: ManagementRepository,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  // =========================================================
  // Users
  // =========================================================

  async listUsers(
    query: AdminListUsersQueryDto,
  ): Promise<AdminListUsersResponseDto> {
    const page = await this.repository.findUsers({
      limit: query.limit,
      ...(query.search !== undefined ? { search: query.search } : {}),
      ...(query.role_type !== undefined ? { roleType: query.role_type } : {}),
      ...(query.account_status !== undefined
        ? { accountStatus: query.account_status }
        : {}),
      ...(query.is_locked !== undefined ? { isLocked: query.is_locked } : {}),
      ...(query.after_created_at !== undefined
        ? { afterCreatedAt: new Date(query.after_created_at) }
        : {}),
      ...(query.after_user_id !== undefined
        ? { afterUserId: BigInt(query.after_user_id) }
        : {}),
    });

    const last = page.items[page.items.length - 1];
    return AdminListUsersResponseDto.create({
      items: page.items.map(toAdminUserResponse),
      next_cursor:
        page.hasMore && last
          ? {
              after_created_at: last.created_at.toISOString(),
              after_user_id: last.user_id.toString(),
            }
          : null,
      has_more: page.hasMore,
    } satisfies AdminListUsersResponseDto);
  }

  async getUserById(userId: string): Promise<AdminUserResponseDto> {
    const user = await this.repository.findUserById(BigInt(userId));
    if (!user) {
      throw DomainError.notFound('USER_NOT_FOUND', 'User not found.');
    }
    return toAdminUserResponse(user);
  }

  async updateUser(
    actor: AuthenticatedUser,
    userId: string,
    dto: AdminUpdateUserDto,
  ): Promise<AdminUserResponseDto> {
    const input: AdminUpdateUserInput = {
      userId: BigInt(userId),
      ...(dto.user_name !== undefined ? { userName: dto.user_name } : {}),
      ...(dto.email !== undefined ? { email: dto.email } : {}),
      ...(dto.phone_number !== undefined
        ? { phoneNumber: dto.phone_number }
        : {}),
      ...(dto.national_id !== undefined
        ? (() => {
            const details = extractEgyptianNationalIdDetails(dto.national_id);
            return {
              nationalId: dto.national_id,
              gender: details.gender,
              birthDate: details.birthDate,
            };
          })()
        : {}),
    };

    const updated = await this.repository.updateUser(input);
    this.logger.log(
      { actorUserId: actor.userId, targetUserId: userId },
      'Admin updated user account',
    );
    return toAdminUserResponse(updated);
  }

  async updateUserStatus(
    actor: AuthenticatedUser,
    userId: string,
    dto: AdminUpdateUserStatusDto,
  ): Promise<AdminUserResponseDto> {
    if (
      actor.userId === userId &&
      dto.account_status !== account_status.active
    ) {
      throw DomainError.conflict(
        'CANNOT_RESTRICT_OWN_ADMIN_ACCOUNT',
        'Admins cannot suspend, deactivate, or restrict their own account.',
      );
    }

    const updated = await this.repository.updateUserStatus(
      BigInt(userId),
      dto.account_status,
    );
    this.logger.log(
      {
        actorUserId: actor.userId,
        targetUserId: userId,
        accountStatus: dto.account_status,
      },
      'Admin updated user account status',
    );
    return toAdminUserResponse(updated);
  }

  async deleteUser(actor: AuthenticatedUser, userId: string): Promise<void> {
    if (actor.userId === userId) {
      throw DomainError.conflict(
        'CANNOT_DELETE_OWN_ADMIN_ACCOUNT',
        'Admins cannot delete their own account.',
      );
    }

    await this.repository.deleteUser(BigInt(userId));
    this.logger.log(
      { actorUserId: actor.userId, targetUserId: userId },
      'Admin deleted user account',
    );
  }

  async clearUserLockout(
    actor: AuthenticatedUser,
    userId: string,
  ): Promise<void> {
    await this.repository.clearUserLockout(BigInt(userId));
    this.logger.log(
      { actorUserId: actor.userId, targetUserId: userId },
      'Admin cleared user account lockout',
    );
  }

  // =========================================================
  // Staff
  // =========================================================

  async createStaff(
    actor: AuthenticatedUser,
    dto: CreateStaffDto,
  ): Promise<StaffResponseDto> {
    const passwordHash = await hashPassword(dto.password);
    const { birthDate, gender } = extractEgyptianNationalIdDetails(
      dto.national_id,
    );

    const created = await this.repository.createStaff({
      userName: dto.user_name,
      email: dto.email,
      passwordHash,
      nationalId: dto.national_id,
      birthDate,
      gender,
      ...(dto.phone_number !== undefined
        ? { phoneNumber: dto.phone_number }
        : {}),
      jobTitle: dto.job_title,
      salary: dto.salary,
      hireDate: new Date(`${dto.hire_date}T00:00:00.000Z`),
      workingHours: dto.working_hours,
      status: dto.status,
      staffType: dto.staff_type,
    });

    this.logger.log(
      { actorUserId: actor.userId, staffId: created.staff_id.toString() },
      'Admin created staff account',
    );
    return toStaffResponse(created);
  }

  async listStaff(
    query: AdminListStaffQueryDto,
  ): Promise<AdminListStaffResponseDto> {
    const page = await this.repository.findStaff({
      limit: query.limit,
      ...(query.status !== undefined ? { status: query.status } : {}),
      ...(query.staff_type !== undefined
        ? { staffType: query.staff_type }
        : {}),
      ...(query.search !== undefined ? { search: query.search } : {}),
      ...(query.after_created_at !== undefined
        ? { afterCreatedAt: new Date(query.after_created_at) }
        : {}),
      ...(query.after_user_id !== undefined
        ? { afterUserId: BigInt(query.after_user_id) }
        : {}),
      ...(query.min_salary !== undefined
        ? { minSalary: query.min_salary }
        : {}),
      ...(query.max_salary !== undefined
        ? { maxSalary: query.max_salary }
        : {}),
    });

    const last = page.items[page.items.length - 1];
    return AdminListStaffResponseDto.create({
      items: page.items.map(toAdminStaffOverviewResponse),
      next_cursor:
        page.hasMore && last
          ? {
              after_created_at: last.created_at.toISOString(),
              after_user_id: last.staff_id.toString(),
            }
          : null,
      has_more: page.hasMore,
    } satisfies AdminListStaffResponseDto);
  }

  async updateStaff(
    actor: AuthenticatedUser,
    staffId: string,
    dto: UpdateStaffDto,
  ): Promise<StaffResponseDto> {
    const input: UpdateStaffInput = {
      staffId: BigInt(staffId),
      ...(dto.job_title !== undefined ? { jobTitle: dto.job_title } : {}),
      ...(dto.salary !== undefined ? { salary: dto.salary } : {}),
      ...(dto.working_hours !== undefined
        ? { workingHours: dto.working_hours }
        : {}),
      ...(dto.status !== undefined ? { status: dto.status } : {}),
      ...(dto.staff_type !== undefined ? { staffType: dto.staff_type } : {}),
    };

    const updated = await this.repository.updateStaff(input);
    this.logger.log(
      { actorUserId: actor.userId, staffId },
      'Admin updated staff account',
    );
    return toStaffResponse(updated);
  }

  async offboardStaff(
    actor: AuthenticatedUser,
    staffId: string,
  ): Promise<void> {
    await this.repository.offboardStaff(BigInt(staffId));
    this.logger.log(
      { actorUserId: actor.userId, staffId },
      'Admin offboarded staff account',
    );
  }

  // =========================================================
  // Moderators
  // =========================================================

  async createModerator(
    actor: AuthenticatedUser,
    dto: CreateModeratorDto,
  ): Promise<ModeratorResponseDto> {
    const passwordHash = await hashPassword(dto.password);
    const { birthDate, gender } = extractEgyptianNationalIdDetails(
      dto.national_id,
    );

    const created = await this.repository.createModerator({
      userName: dto.user_name,
      email: dto.email,
      passwordHash,
      nationalId: dto.national_id,
      birthDate,
      gender,
      ...(dto.phone_number !== undefined
        ? { phoneNumber: dto.phone_number }
        : {}),
      canAssignStaff: dto.can_assign_staff,
      canVerifyStudents: dto.can_verify_students,
      canVerifyApartments: dto.can_verify_apartments,
      canModerateReviews: dto.can_moderate_reviews,
      canModerateListings: dto.can_moderate_listings,
      canManageUsers: dto.can_manage_users,
    });

    this.logger.log(
      {
        actorUserId: actor.userId,
        moderatorId: created.moderator_id.toString(),
      },
      'Admin created moderator account',
    );
    return toModeratorResponse(created);
  }

  async listModerators(
    query: AdminListModeratorsQueryDto,
  ): Promise<AdminListModeratorsResponseDto> {
    const page = await this.repository.findModerators({
      limit: query.limit,
      ...(query.account_status !== undefined
        ? { accountStatus: query.account_status }
        : {}),
      ...(query.search !== undefined ? { search: query.search } : {}),
      ...(query.after_created_at !== undefined
        ? { afterCreatedAt: new Date(query.after_created_at) }
        : {}),
      ...(query.after_user_id !== undefined
        ? { afterUserId: BigInt(query.after_user_id) }
        : {}),
    });

    const last = page.items[page.items.length - 1];
    return AdminListModeratorsResponseDto.create({
      items: page.items.map(toModeratorResponse),
      next_cursor:
        page.hasMore && last
          ? {
              after_created_at: last.users.created_at.toISOString(),
              after_user_id: last.moderator_id.toString(),
            }
          : null,
      has_more: page.hasMore,
    } satisfies AdminListModeratorsResponseDto);
  }

  async updateModerator(
    actor: AuthenticatedUser,
    moderatorId: string,
    dto: UpdateModeratorDto,
  ): Promise<ModeratorResponseDto> {
    const input: UpdateModeratorInput = {
      moderatorId: BigInt(moderatorId),
      ...(dto.can_assign_staff !== undefined
        ? { canAssignStaff: dto.can_assign_staff }
        : {}),
      ...(dto.can_verify_students !== undefined
        ? { canVerifyStudents: dto.can_verify_students }
        : {}),
      ...(dto.can_verify_apartments !== undefined
        ? { canVerifyApartments: dto.can_verify_apartments }
        : {}),
      ...(dto.can_moderate_reviews !== undefined
        ? { canModerateReviews: dto.can_moderate_reviews }
        : {}),
      ...(dto.can_moderate_listings !== undefined
        ? { canModerateListings: dto.can_moderate_listings }
        : {}),
      ...(dto.can_manage_users !== undefined
        ? { canManageUsers: dto.can_manage_users }
        : {}),
    };

    const updated = await this.repository.updateModerator(input);
    this.logger.log(
      { actorUserId: actor.userId, moderatorId },
      'Admin updated moderator permissions',
    );
    return toModeratorResponse(updated);
  }

  async revokeModerator(
    actor: AuthenticatedUser,
    moderatorId: string,
  ): Promise<void> {
    await this.repository.revokeModerator(BigInt(moderatorId));
    this.logger.log(
      { actorUserId: actor.userId, moderatorId },
      'Admin revoked moderator role',
    );
  }

  // =========================================================
  // Admins
  // =========================================================

  async createAdmin(
    actor: AuthenticatedUser,
    dto: CreateAdminDto,
  ): Promise<AdminAccountResponseDto> {
    const passwordHash = await hashPassword(dto.password);
    const { birthDate, gender } = extractEgyptianNationalIdDetails(
      dto.national_id,
    );

    const created = await this.repository.createAdmin({
      userName: dto.user_name,
      email: dto.email,
      passwordHash,
      nationalId: dto.national_id,
      birthDate,
      gender,
      ...(dto.phone_number !== undefined
        ? { phoneNumber: dto.phone_number }
        : {}),
    });

    this.logger.log(
      { actorUserId: actor.userId, newAdminId: created.admin_id.toString() },
      'Admin created super-admin account',
    );
    return toAdminAccountResponse(created);
  }

  async listAdmins(
    query: AdminListAdminsQueryDto,
  ): Promise<AdminListAdminsResponseDto> {
    const page = await this.repository.findAdmins({
      limit: query.limit,
      ...(query.account_status !== undefined
        ? { accountStatus: query.account_status }
        : {}),
      ...(query.search !== undefined ? { search: query.search } : {}),
      ...(query.after_created_at !== undefined
        ? { afterCreatedAt: new Date(query.after_created_at) }
        : {}),
      ...(query.after_user_id !== undefined
        ? { afterUserId: BigInt(query.after_user_id) }
        : {}),
    });

    const last = page.items[page.items.length - 1];
    return AdminListAdminsResponseDto.create({
      items: page.items.map(toAdminAccountResponse),
      next_cursor:
        page.hasMore && last
          ? {
              after_created_at: last.users.created_at.toISOString(),
              after_user_id: last.admin_id.toString(),
            }
          : null,
      has_more: page.hasMore,
    } satisfies AdminListAdminsResponseDto);
  }

  async demoteAdmin(actor: AuthenticatedUser, adminId: string): Promise<void> {
    if (actor.userId === adminId) {
      throw DomainError.conflict(
        'CANNOT_DEMOTE_OWN_ADMIN_ACCOUNT',
        'Admins cannot demote their own account.',
      );
    }

    await this.repository.demoteAdmin(BigInt(adminId));
    this.logger.log(
      { actorUserId: actor.userId, targetAdminId: adminId },
      'Admin demoted super-admin account',
    );
  }
}

function toAdminUserResponse(record: AdminUserRecord): AdminUserResponseDto {
  return AdminUserResponseDto.create({
    user_id: record.user_id.toString(),
    user_name: record.user_name,
    email: record.email,
    email_verified_at: record.email_verified_at?.toISOString() ?? null,
    phone_number: record.phone_number,
    national_id: record.national_id,
    gender: record.gender,
    birth_date: record.birth_date
      ? record.birth_date.toISOString().slice(0, 10)
      : null,
    role_type: record.role_type,
    account_status: record.account_status,
    failed_attempts: record.user_credentials?.failed_attempts ?? 0,
    locked_until: record.user_credentials?.locked_until?.toISOString() ?? null,
    last_login_at:
      record.user_credentials?.last_login_at?.toISOString() ?? null,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  } satisfies AdminUserResponseDto);
}

function toStaffResponse(record: StaffMemberRecord): StaffResponseDto {
  return StaffResponseDto.create({
    staff_id: record.staff_id.toString(),
    user_name: record.users.user_name,
    email: record.users.email,
    phone_number: record.users.phone_number,
    account_status: record.users.account_status,
    job_title: record.job_title,
    salary: record.salary,
    hire_date: record.hire_date.toISOString().slice(0, 10),
    working_hours: record.working_hours,
    status: record.status,
    staff_type: record.staff_type,
    created_at: record.users.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  } satisfies StaffResponseDto);
}

function toAdminStaffOverviewResponse(
  record: AdminStaffOverviewRecord,
): AdminStaffOverviewResponseDto {
  return AdminStaffOverviewResponseDto.create({
    staff_id: record.staff_id.toString(),
    user_name: record.user_name,
    email: record.email,
    phone_number: record.phone_number,
    national_id: record.national_id,
    display_name: record.display_name,
    job_title: record.job_title,
    salary: record.salary,
    hire_date: record.hire_date.toISOString().slice(0, 10),
    working_hours: record.working_hours,
    status: record.staff_status,
    staff_type: record.staff_type,
    account_status: record.account_status,
    active_assignments_count: record.active_assignments_count,
    total_completed_count: record.total_completed_count,
    total_declined_count: record.total_declined_count,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  } satisfies AdminStaffOverviewResponseDto);
}

function toModeratorResponse(record: ModeratorRecord): ModeratorResponseDto {
  return ModeratorResponseDto.create({
    moderator_id: record.moderator_id.toString(),
    user_name: record.users.user_name,
    email: record.users.email,
    phone_number: record.users.phone_number,
    account_status: record.users.account_status,
    can_assign_staff: record.can_assign_staff,
    can_verify_students: record.can_verify_students,
    can_verify_apartments: record.can_verify_apartments,
    can_moderate_reviews: record.can_moderate_reviews,
    can_moderate_listings: record.can_moderate_listings,
    can_manage_users: record.can_manage_users,
    created_at: record.users.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  } satisfies ModeratorResponseDto);
}

function toAdminAccountResponse(record: AdminRecord): AdminAccountResponseDto {
  return AdminAccountResponseDto.create({
    admin_id: record.admin_id.toString(),
    user_name: record.users.user_name,
    email: record.users.email,
    phone_number: record.users.phone_number,
    account_status: record.users.account_status,
    created_at: record.users.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  } satisfies AdminAccountResponseDto);
}
