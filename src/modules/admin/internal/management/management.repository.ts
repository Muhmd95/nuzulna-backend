import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../../../generated/prisma/client.js';
import {
  account_status,
  staff_status,
  user_role_type,
  gender_type,
} from '../../../../generated/prisma/enums.js';
import { parsePrismaError } from '../../../../platform/database/prisma-error.mapper.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import {
  type AdminListAdminsInput,
  type AdminListModeratorsInput,
  type AdminListStaffInput,
  type AdminListUsersInput,
  type AdminRecord,
  type AdminStaffOverviewRecord,
  type AdminUpdateUserInput,
  type AdminUserRecord,
  type BaseProvisionInput,
  type CreateModeratorInput,
  type CreateStaffInput,
  DELETED_USER_SENTINEL_ID,
  type KeysetPage,
  type ModeratorRecord,
  type StaffMemberRecord,
  type UpdateModeratorInput,
  type UpdateStaffInput,
} from './management.types.js';

const USER_SELECT = {
  user_id: true,
  user_name: true,
  email: true,
  email_verified_at: true,
  phone_number: true,
  national_id: true,
  gender: true,
  birth_date: true,
  role_type: true,
  account_status: true,
  created_at: true,
  updated_at: true,
  user_credentials: {
    select: {
      failed_attempts: true,
      locked_until: true,
      last_login_at: true,
    },
  },
} satisfies Prisma.usersSelect;

const STAFF_SELECT = {
  staff_id: true,
  job_title: true,
  salary: true,
  hire_date: true,
  working_hours: true,
  status: true,
  staff_type: true,
  updated_at: true,
  users: {
    select: {
      user_name: true,
      email: true,
      phone_number: true,
      account_status: true,
      created_at: true,
    },
  },
} satisfies Prisma.staffSelect;

const ADMIN_STAFF_OVERVIEW_SELECT = {
  staff_id: true,
  user_name: true,
  email: true,
  phone_number: true,
  national_id: true,
  display_name: true,
  job_title: true,
  staff_type: true,
  salary: true,
  hire_date: true,
  working_hours: true,
  staff_status: true,
  account_status: true,
  active_assignments_count: true,
  total_completed_count: true,
  total_declined_count: true,
  created_at: true,
  updated_at: true,
} satisfies Prisma.v_admin_staff_overviewSelect;

const MODERATOR_SELECT = {
  moderator_id: true,
  can_assign_staff: true,
  can_verify_students: true,
  can_verify_apartments: true,
  can_moderate_reviews: true,
  can_moderate_listings: true,
  can_manage_users: true,
  updated_at: true,
  users: {
    select: {
      user_name: true,
      email: true,
      phone_number: true,
      account_status: true,
      created_at: true,
    },
  },
} satisfies Prisma.moderatorsSelect;

const ADMIN_SELECT = {
  admin_id: true,
  updated_at: true,
  users: {
    select: {
      user_name: true,
      email: true,
      phone_number: true,
      account_status: true,
      created_at: true,
    },
  },
} satisfies Prisma.adminsSelect;

/** Persistence layer for admin user moderation and staff/moderator/admin provisioning. */
@Injectable()
export class ManagementRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  // =========================================================
  // Users
  // =========================================================

  async findUsers(
    input: AdminListUsersInput,
  ): Promise<KeysetPage<AdminUserRecord>> {
    try {
      const filters: Prisma.usersWhereInput[] = [
        { user_id: { not: DELETED_USER_SENTINEL_ID } },
      ];
      if (input.roleType !== undefined) {
        filters.push({ role_type: input.roleType });
      }
      if (input.accountStatus !== undefined) {
        filters.push({ account_status: input.accountStatus });
      }
      if (input.search !== undefined) {
        filters.push({
          OR: [
            { user_name: { contains: input.search, mode: 'insensitive' } },
            { email: { contains: input.search, mode: 'insensitive' } },
            { phone_number: { contains: input.search, mode: 'insensitive' } },
            { national_id: { contains: input.search } },
            { gender: { equals: input.search as gender_type } },
          ],
        });
      }
      if (input.isLocked === true) {
        filters.push({
          user_credentials: { locked_until: { gt: new Date() } },
        });
      } else if (input.isLocked === false) {
        const now = new Date();
        filters.push({
          OR: [
            { user_credentials: null },
            { user_credentials: { locked_until: null } },
            { user_credentials: { locked_until: { lte: now } } },
          ],
        });
      }
      if (
        input.afterCreatedAt !== undefined &&
        input.afterUserId !== undefined
      ) {
        filters.push({
          OR: [
            { created_at: { lt: input.afterCreatedAt } },
            {
              created_at: input.afterCreatedAt,
              user_id: { lt: input.afterUserId },
            },
          ],
        });
      }

      const rows = await this.prisma.users.findMany({
        where: { AND: filters },
        orderBy: [{ created_at: 'desc' }, { user_id: 'desc' }],
        take: input.limit + 1,
        select: USER_SELECT,
      });

      return toKeysetPage(rows, input.limit);
    } catch (error: unknown) {
      mapManagementPersistenceError(error);
    }
  }

  async findUserById(userId: bigint): Promise<AdminUserRecord | null> {
    if (userId === DELETED_USER_SENTINEL_ID) {
      return null;
    }

    try {
      return await this.prisma.users.findUnique({
        where: { user_id: userId },
        select: USER_SELECT,
      });
    } catch (error: unknown) {
      mapManagementPersistenceError(error);
    }
  }

  async updateUser(input: AdminUpdateUserInput): Promise<AdminUserRecord> {
    if (input.userId === DELETED_USER_SENTINEL_ID) {
      throw notFoundUser();
    }

    try {
      const data: Prisma.usersUpdateInput = {};
      if (input.userName !== undefined) data.user_name = input.userName;
      if (input.email !== undefined) data.email = input.email;
      if (input.phoneNumber !== undefined)
        data.phone_number = input.phoneNumber;
      if (input.nationalId !== undefined) {
        data.national_id = input.nationalId;
        data.gender = input.gender ?? null;
        data.birth_date = input.birthDate ?? null;
      }

      return await this.prisma.users.update({
        where: { user_id: input.userId },
        data,
        select: USER_SELECT,
      });
    } catch (error: unknown) {
      mapManagementPersistenceError(error);
    }
  }

  async updateUserStatus(
    userId: bigint,
    nextStatus: account_status,
  ): Promise<AdminUserRecord> {
    if (userId === DELETED_USER_SENTINEL_ID) {
      throw notFoundUser();
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const current = await tx.users.findUnique({
          where: { user_id: userId },
          select: { role_type: true, account_status: true },
        });
        if (!current) {
          throw notFoundUser();
        }

        if (
          current.role_type === user_role_type.admin &&
          current.account_status === account_status.active &&
          nextStatus !== account_status.active
        ) {
          await assertAnotherActiveAdminExists(tx);
        }

        const updated = await tx.users.update({
          where: { user_id: userId },
          data: { account_status: nextStatus },
          select: USER_SELECT,
        });

        if (
          nextStatus === account_status.suspended ||
          nextStatus === account_status.deactivated
        ) {
          await revokeActiveSessionsInTx(tx, userId);
        }

        return updated;
      });
    } catch (error: unknown) {
      mapManagementPersistenceError(error);
    }
  }

  async deleteUser(userId: bigint): Promise<void> {
    if (userId === DELETED_USER_SENTINEL_ID) {
      throw notFoundUser();
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        const current = await tx.users.findUnique({
          where: { user_id: userId },
          select: { role_type: true, account_status: true },
        });
        if (!current) {
          throw notFoundUser();
        }

        if (
          current.role_type === user_role_type.admin &&
          current.account_status === account_status.active
        ) {
          await assertAnotherActiveAdminExists(tx);
        }

        await tx.users.delete({ where: { user_id: userId } });
      });
    } catch (error: unknown) {
      const dbError = parsePrismaError(error);
      if (dbError?.kind === 'FOREIGN_KEY') {
        throw DomainError.conflict(
          'USER_HAS_RESTRICTING_RECORDS',
          'User has linked records that prevent permanent deletion. Deactivate the account instead.',
        );
      }
      mapManagementPersistenceError(error);
    }
  }

  async clearUserLockout(userId: bigint): Promise<void> {
    if (userId === DELETED_USER_SENTINEL_ID) {
      throw notFoundUser();
    }

    try {
      const user = await this.prisma.users.findUnique({
        where: { user_id: userId },
        // using select over include to avoid loading unnecessary data into memory (password hashes, etc.)
        select: { user_credentials: { select: { user_id: true } } },
      });
      if (!user) {
        throw notFoundUser();
      }
      if (!user.user_credentials) {
        return;
      }

      await this.prisma.user_credentials.update({
        where: { user_id: userId },
        data: { failed_attempts: 0, last_failed_at: null, locked_until: null },
      });
    } catch (error: unknown) {
      mapManagementPersistenceError(error);
    }
  }

  // =========================================================
  // Staff
  // =========================================================

  async createStaff(input: CreateStaffInput): Promise<StaffMemberRecord> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const userId = await createProvisionedUserInTx(
          tx,
          input,
          user_role_type.staff,
        );
        return await tx.staff.create({
          data: {
            staff_id: userId,
            job_title: input.jobTitle,
            salary: input.salary,
            hire_date: input.hireDate,
            working_hours: input.workingHours,
            status: input.status,
            staff_type: input.staffType,
          },
          select: STAFF_SELECT,
        });
      });
    } catch (error: unknown) {
      mapManagementPersistenceError(error);
    }
  }

  async findStaff(
    input: AdminListStaffInput,
  ): Promise<KeysetPage<AdminStaffOverviewRecord>> {
    try {
      const filters: Prisma.v_admin_staff_overviewWhereInput[] = [];
      if (input.status !== undefined) {
        filters.push({ staff_status: input.status });
      }
      if (input.staffType !== undefined) {
        filters.push({ staff_type: input.staffType });
      }
      if (input.search !== undefined) {
        filters.push({
          OR: [
            { job_title: { contains: input.search, mode: 'insensitive' } },
            { user_name: { contains: input.search, mode: 'insensitive' } },
            { email: { contains: input.search, mode: 'insensitive' } },
            { display_name: { contains: input.search, mode: 'insensitive' } },
          ],
        });
      }
      if (input.minSalary !== undefined) {
        filters.push({ salary: { gte: input.minSalary } });
      }
      if (input.maxSalary !== undefined) {
        filters.push({ salary: { lte: input.maxSalary } });
      }
      if (
        input.afterCreatedAt !== undefined &&
        input.afterUserId !== undefined
      ) {
        filters.push({
          OR: [
            { created_at: { lt: input.afterCreatedAt } },
            {
              created_at: input.afterCreatedAt,
              staff_id: { lt: input.afterUserId },
            },
          ],
        });
      }

      const rows = await this.prisma.v_admin_staff_overview.findMany({
        ...(filters.length > 0 ? { where: { AND: filters } } : {}),
        orderBy: [{ created_at: 'desc' }, { staff_id: 'desc' }],
        take: input.limit + 1,
        select: ADMIN_STAFF_OVERVIEW_SELECT,
      });

      return toKeysetPage(rows, input.limit);
    } catch (error: unknown) {
      mapManagementPersistenceError(error);
    }
  }

  async updateStaff(input: UpdateStaffInput): Promise<StaffMemberRecord> {
    try {
      const data: Prisma.staffUpdateInput = {};
      if (input.jobTitle !== undefined) data.job_title = input.jobTitle;
      if (input.salary !== undefined) data.salary = input.salary;
      if (input.workingHours !== undefined)
        data.working_hours = input.workingHours;
      if (input.status !== undefined) data.status = input.status;
      if (input.staffType !== undefined) data.staff_type = input.staffType;

      const updated = await this.prisma.staff.update({
        where: { staff_id: input.staffId },
        data,
        select: STAFF_SELECT,
      });

      if (input.status === staff_status.inactive) {
        await revokeActiveSessionsInTx(this.prisma, input.staffId);
      }
      return updated;
    } catch (error: unknown) {
      mapManagementPersistenceError(error, 'STAFF_NOT_FOUND');
    }
  }

  async offboardStaff(staffId: bigint): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.staff.update({
          where: { staff_id: staffId },
          data: { status: staff_status.inactive },
        });
        await revokeActiveSessionsInTx(tx, staffId);
      });
    } catch (error: unknown) {
      mapManagementPersistenceError(error, 'STAFF_NOT_FOUND');
    }
  }

  // =========================================================
  // Moderators
  // =========================================================

  async createModerator(input: CreateModeratorInput): Promise<ModeratorRecord> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const userId = await createProvisionedUserInTx(
          tx,
          input,
          user_role_type.moderator,
        );
        return await tx.moderators.create({
          data: {
            moderator_id: userId,
            can_assign_staff: input.canAssignStaff,
            can_verify_students: input.canVerifyStudents,
            can_verify_apartments: input.canVerifyApartments,
            can_moderate_reviews: input.canModerateReviews,
            can_moderate_listings: input.canModerateListings,
            can_manage_users: input.canManageUsers,
          },
          select: MODERATOR_SELECT,
        });
      });
    } catch (error: unknown) {
      mapManagementPersistenceError(error);
    }
  }

  async findModerators(
    input: AdminListModeratorsInput,
  ): Promise<KeysetPage<ModeratorRecord>> {
    try {
      const filters: Prisma.moderatorsWhereInput[] = [];
      if (input.accountStatus !== undefined) {
        filters.push({ users: { account_status: input.accountStatus } });
      }
      if (input.search !== undefined) {
        filters.push({
          OR: [
            {
              users: {
                user_name: { contains: input.search, mode: 'insensitive' },
              },
            },
            {
              users: { email: { contains: input.search, mode: 'insensitive' } },
            },
          ],
        });
      }
      if (
        input.afterCreatedAt !== undefined &&
        input.afterUserId !== undefined
      ) {
        filters.push({
          OR: [
            { users: { created_at: { lt: input.afterCreatedAt } } },
            {
              users: { created_at: input.afterCreatedAt },
              moderator_id: { lt: input.afterUserId },
            },
          ],
        });
      }

      const rows = await this.prisma.moderators.findMany({
        ...(filters.length > 0 ? { where: { AND: filters } } : {}),
        orderBy: [{ users: { created_at: 'desc' } }, { moderator_id: 'desc' }],
        take: input.limit + 1,
        select: MODERATOR_SELECT,
      });

      return toKeysetPage(rows, input.limit);
    } catch (error: unknown) {
      mapManagementPersistenceError(error);
    }
  }

  async updateModerator(input: UpdateModeratorInput): Promise<ModeratorRecord> {
    try {
      const data: Prisma.moderatorsUpdateInput = {};
      if (input.canAssignStaff !== undefined)
        data.can_assign_staff = input.canAssignStaff;
      if (input.canVerifyStudents !== undefined)
        data.can_verify_students = input.canVerifyStudents;
      if (input.canVerifyApartments !== undefined)
        data.can_verify_apartments = input.canVerifyApartments;
      if (input.canModerateReviews !== undefined)
        data.can_moderate_reviews = input.canModerateReviews;
      if (input.canModerateListings !== undefined)
        data.can_moderate_listings = input.canModerateListings;
      if (input.canManageUsers !== undefined)
        data.can_manage_users = input.canManageUsers;

      return await this.prisma.moderators.update({
        where: { moderator_id: input.moderatorId },
        data,
        select: MODERATOR_SELECT,
      });
    } catch (error: unknown) {
      mapManagementPersistenceError(error, 'MODERATOR_NOT_FOUND');
    }
  }

  async revokeModerator(moderatorId: bigint): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.moderators.delete({ where: { moderator_id: moderatorId } });
        await tx.users.update({
          where: { user_id: moderatorId },
          data: { role_type: user_role_type.standard },
        });
        await revokeActiveSessionsInTx(tx, moderatorId);
      });
    } catch (error: unknown) {
      mapManagementPersistenceError(error, 'MODERATOR_NOT_FOUND');
    }
  }

  // =========================================================
  // Admins
  // =========================================================

  async createAdmin(input: BaseProvisionInput): Promise<AdminRecord> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const userId = await createProvisionedUserInTx(
          tx,
          input,
          user_role_type.admin,
        );
        return await tx.admins.create({
          data: { admin_id: userId },
          select: ADMIN_SELECT,
        });
      });
    } catch (error: unknown) {
      mapManagementPersistenceError(error);
    }
  }

  async findAdmins(
    input: AdminListAdminsInput,
  ): Promise<KeysetPage<AdminRecord>> {
    try {
      const filters: Prisma.adminsWhereInput[] = [];
      if (input.accountStatus !== undefined) {
        filters.push({ users: { account_status: input.accountStatus } });
      }
      if (input.search !== undefined) {
        filters.push({
          OR: [
            {
              users: {
                user_name: { contains: input.search, mode: 'insensitive' },
              },
            },
            {
              users: { email: { contains: input.search, mode: 'insensitive' } },
            },
          ],
        });
      }
      if (
        input.afterCreatedAt !== undefined &&
        input.afterUserId !== undefined
      ) {
        filters.push({
          OR: [
            { users: { created_at: { lt: input.afterCreatedAt } } },
            {
              users: { created_at: input.afterCreatedAt },
              admin_id: { lt: input.afterUserId },
            },
          ],
        });
      }

      const rows = await this.prisma.admins.findMany({
        ...(filters.length > 0 ? { where: { AND: filters } } : {}),
        orderBy: [{ users: { created_at: 'desc' } }, { admin_id: 'desc' }],
        take: input.limit + 1,
        select: ADMIN_SELECT,
      });

      return toKeysetPage(rows, input.limit);
    } catch (error: unknown) {
      mapManagementPersistenceError(error);
    }
  }

  async demoteAdmin(adminId: bigint): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        const adminRow = await tx.admins.findUnique({
          where: { admin_id: adminId },
          select: { users: { select: { account_status: true } } },
        });
        if (!adminRow) {
          throw DomainError.notFound('ADMIN_NOT_FOUND', 'Admin not found.');
        }

        if (adminRow.users.account_status === account_status.active) {
          await assertAnotherActiveAdminExists(tx);
        }

        await tx.admins.delete({ where: { admin_id: adminId } });
        await tx.users.update({
          where: { user_id: adminId },
          data: { role_type: user_role_type.standard },
        });
        await revokeActiveSessionsInTx(tx, adminId);
      });
    } catch (error: unknown) {
      mapManagementPersistenceError(error, 'ADMIN_NOT_FOUND');
    }
  }
}

async function createProvisionedUserInTx(
  tx: Prisma.TransactionClient,
  input: BaseProvisionInput,
  roleType: user_role_type,
): Promise<bigint> {
  const user = await tx.users.create({
    data: {
      user_name: input.userName,
      email: input.email,
      email_verified_at: new Date(),
      phone_number: input.phoneNumber ?? null,
      national_id: input.nationalId,
      birth_date: input.birthDate,
      gender: input.gender,
      role_type: roleType,
      account_status: account_status.active,
      user_credentials: { create: { password_hash: input.passwordHash } },
    },
    select: { user_id: true },
  });
  return user.user_id;
}

async function assertAnotherActiveAdminExists(
  tx: Prisma.TransactionClient,
): Promise<void> {
  const activeAdmins = await tx.users.count({
    where: {
      role_type: user_role_type.admin,
      account_status: account_status.active,
      user_id: { not: DELETED_USER_SENTINEL_ID },
    },
  });
  if (activeAdmins <= 1) {
    throw DomainError.conflict(
      'LAST_ACTIVE_ADMIN',
      'Cannot modify or remove the last active admin.',
    );
  }
}

async function revokeActiveSessionsInTx(
  client: Pick<Prisma.TransactionClient, 'user_sessions'>,
  userId: bigint,
): Promise<void> {
  const now = new Date();
  await client.user_sessions.updateMany({
    where: { user_id: userId, revoked_at: null, expires_at: { gt: now } },
    data: { revoked_at: now },
  });
}

function toKeysetPage<T>(rows: readonly T[], limit: number): KeysetPage<T> {
  const hasMore = rows.length > limit;
  return { items: hasMore ? rows.slice(0, limit) : rows, hasMore };
}

function notFoundUser(): DomainError {
  return DomainError.notFound('USER_NOT_FOUND', 'User not found.');
}

function mapManagementPersistenceError(
  error: unknown,
  notFoundCode = 'USER_NOT_FOUND',
): never {
  if (error instanceof DomainError) {
    throw error;
  }

  const dbError = parsePrismaError(error);
  if (!dbError) {
    throw error;
  }

  if (dbError.kind === 'NOT_FOUND') {
    throw DomainError.notFound(notFoundCode, 'Target record not found.');
  }

  if (dbError.kind === 'UNIQUE') {
    if (dbError.target.includes('email')) {
      throw DomainError.conflict(
        'EMAIL_ALREADY_EXISTS',
        'An account with this email already exists.',
        { field: 'email' },
      );
    }
    if (dbError.target.includes('user_name')) {
      throw DomainError.conflict(
        'USERNAME_ALREADY_EXISTS',
        'This username is already taken.',
        { field: 'user_name' },
      );
    }
    if (dbError.target.includes('phone_number')) {
      throw DomainError.conflict(
        'PHONE_ALREADY_EXISTS',
        'An account with this phone number already exists.',
        { field: 'phone_number' },
      );
    }
    if (dbError.target.includes('national_id')) {
      throw DomainError.conflict(
        'NATIONAL_ID_ALREADY_EXISTS',
        'An account with this national ID already exists.',
        { field: 'national_id' },
      );
    }
    throw DomainError.conflict(
      'CONFLICT',
      'A conflicting record already exists.',
    );
  }

  if (dbError.kind === 'CHECK') {
    throw DomainError.validation(
      'CONSTRAINT_VIOLATION',
      'Input violates database constraints.',
    );
  }

  throw error;
}
