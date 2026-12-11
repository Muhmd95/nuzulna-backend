import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type {
  CreateAdminDto,
  CreateModeratorDto,
  CreateStaffDto,
} from '../dto/management.dto.js';
import type { ManagementRepository } from '../management.repository.js';
import { ManagementService } from '../management.service.js';
import type {
  AdminStaffOverviewRecord,
  AdminUserRecord,
  ModeratorRecord,
  StaffMemberRecord,
} from '../management.types.js';

const ADMIN_ACTOR: AuthenticatedUser = {
  userId: '1',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'admin',
  roles: ['admin'],
};

function userRecord(overrides: Partial<AdminUserRecord> = {}): AdminUserRecord {
  return {
    user_id: 25n,
    user_name: 'omar_ahmed',
    email: 'omar@example.com',
    email_verified_at: new Date('2026-12-01T10:00:00.000Z'),
    phone_number: '01001234567',
    national_id: '30101010101234',
    gender: 'male',
    birth_date: new Date('2001-01-01T00:00:00.000Z'),
    role_type: 'standard',
    account_status: 'active',
    created_at: new Date('2026-12-01T10:00:00.000Z'),
    updated_at: new Date('2026-12-02T10:00:00.000Z'),
    user_credentials: {
      failed_attempts: 0,
      locked_until: null,
      last_login_at: null,
    },
    ...overrides,
  };
}

function createSut() {
  const repositoryMock = {
    findUsers: vi.fn(),
    findUserById: vi.fn(),
    updateUser: vi.fn(),
    updateUserStatus: vi.fn(),
    deleteUser: vi.fn(),
    clearUserLockout: vi.fn(),
    createStaff: vi.fn(),
    findStaff: vi.fn(),
    updateStaff: vi.fn(),
    offboardStaff: vi.fn(),
    createModerator: vi.fn(),
    findModerators: vi.fn(),
    updateModerator: vi.fn(),
    revokeModerator: vi.fn(),
    createAdmin: vi.fn(),
    findAdmins: vi.fn(),
    demoteAdmin: vi.fn(),
  };
  const log = vi.fn();
  const logger = { log } as unknown as Logger;

  return {
    service: new ManagementService(
      repositoryMock as unknown as ManagementRepository,
      logger,
    ),
    repositoryMock,
    log,
  };
}

describe('ManagementService', () => {
  it('blocks an admin from restricting, deleting, or demoting themselves', async () => {
    const { service, repositoryMock } = createSut();

    await expect(
      service.updateUserStatus(ADMIN_ACTOR, '1', {
        account_status: 'suspended',
      }),
    ).rejects.toMatchObject({
      code: 'CANNOT_RESTRICT_OWN_ADMIN_ACCOUNT',
      category: 'CONFLICT',
    });

    await expect(service.deleteUser(ADMIN_ACTOR, '1')).rejects.toMatchObject({
      code: 'CANNOT_DELETE_OWN_ADMIN_ACCOUNT',
      category: 'CONFLICT',
    });

    await expect(service.demoteAdmin(ADMIN_ACTOR, '1')).rejects.toMatchObject({
      code: 'CANNOT_DEMOTE_OWN_ADMIN_ACCOUNT',
      category: 'CONFLICT',
    });

    expect(repositoryMock.updateUserStatus).not.toHaveBeenCalled();
    expect(repositoryMock.deleteUser).not.toHaveBeenCalled();
    expect(repositoryMock.demoteAdmin).not.toHaveBeenCalled();
  });

  it('throws USER_NOT_FOUND when getUserById finds nothing', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.findUserById.mockResolvedValue(null);

    await expect(service.getUserById('999')).rejects.toMatchObject({
      code: 'USER_NOT_FOUND',
      category: 'NOT_FOUND',
    });
  });

  it('re-derives gender and birth_date when updating national_id', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.updateUser.mockResolvedValue(userRecord());

    await service.updateUser(ADMIN_ACTOR, '25', {
      national_id: '30101010101234',
    });

    expect(repositoryMock.updateUser).toHaveBeenCalledWith({
      userId: 25n,
      nationalId: '30101010101234',
      gender: 'male',
      birthDate: new Date('2001-01-01T00:00:00.000Z'),
    });
  });

  it('creates staff, moderator, and admin accounts with Argon2id hashes and never logs passwords', async () => {
    const { service, repositoryMock, log } = createSut();

    const staffRecord: StaffMemberRecord = {
      staff_id: 30n,
      job_title: 'Field Inspector',
      salary: 8500,
      hire_date: new Date('2026-12-01T00:00:00.000Z'),
      working_hours: 40,
      status: 'active',
      staff_type: 'field',
      updated_at: new Date('2026-12-01T10:00:00.000Z'),
      users: {
        user_name: 'staff_omar',
        email: 'staff@nuzulna.test',
        phone_number: null,
        account_status: 'active',
        created_at: new Date('2026-12-01T10:00:00.000Z'),
      },
    };
    repositoryMock.createStaff.mockResolvedValue(staffRecord);

    const staffDto: CreateStaffDto = {
      user_name: 'staff_omar',
      email: 'staff@nuzulna.test',
      password: 'StaffSecretPassword!',
      national_id: '30101010101234',
      job_title: 'Field Inspector',
      salary: 8500,
      hire_date: '2026-12-01',
      working_hours: 40,
      status: 'active',
      staff_type: 'field',
    };
    const createdStaff = await service.createStaff(ADMIN_ACTOR, staffDto);
    expect(createdStaff.staff_id).toBe('30');
    const staffInput = repositoryMock.createStaff.mock.calls[0]?.[0] as {
      passwordHash: string;
    };
    expect(staffInput.passwordHash).toMatch(/^\$argon2id\$/);

    const modRecord: ModeratorRecord = {
      moderator_id: 31n,
      can_assign_staff: true,
      can_verify_students: false,
      can_verify_apartments: true,
      can_moderate_reviews: false,
      can_moderate_listings: true,
      can_manage_users: false,
      updated_at: new Date('2026-12-01T10:00:00.000Z'),
      users: {
        user_name: 'mod_sara',
        email: 'mod@nuzulna.test',
        phone_number: null,
        account_status: 'active',
        created_at: new Date('2026-12-01T10:00:00.000Z'),
      },
    };
    repositoryMock.createModerator.mockResolvedValue(modRecord);

    const modDto: CreateModeratorDto = {
      user_name: 'mod_sara',
      email: 'mod@nuzulna.test',
      password: 'ModSecretPassword!',
      national_id: '30101010101224',
      can_assign_staff: true,
      can_verify_students: false,
      can_verify_apartments: true,
      can_moderate_reviews: false,
      can_moderate_listings: true,
      can_manage_users: false,
    };
    const createdMod = await service.createModerator(ADMIN_ACTOR, modDto);
    expect(createdMod.moderator_id).toBe('31');

    repositoryMock.createAdmin.mockResolvedValue({
      admin_id: 32n,
      updated_at: new Date('2026-12-01T10:00:00.000Z'),
      users: {
        user_name: 'super_2',
        email: 'super2@nuzulna.test',
        phone_number: null,
        account_status: 'active',
        created_at: new Date('2026-12-01T10:00:00.000Z'),
      },
    });

    const adminDto: CreateAdminDto = {
      user_name: 'super_2',
      email: 'super2@nuzulna.test',
      password: 'AdminSecretPassword!',
      national_id: '29505050101234',
    };
    const createdAdmin = await service.createAdmin(ADMIN_ACTOR, adminDto);
    expect(createdAdmin.admin_id).toBe('32');

    const serializedLogs = JSON.stringify(log.mock.calls);
    expect(serializedLogs).not.toContain('StaffSecretPassword!');
    expect(serializedLogs).not.toContain('ModSecretPassword!');
    expect(serializedLogs).not.toContain('AdminSecretPassword!');
  });

  it('maps v_admin_staff_overview rows with HR fields and task metrics in listStaff', async () => {
    const { service, repositoryMock } = createSut();
    const overviewRow: AdminStaffOverviewRecord = {
      staff_id: 30n,
      user_name: 'staff_omar',
      email: 'staff@nuzulna.test',
      phone_number: '01001234567',
      national_id: '30101010101234',
      display_name: 'Omar Staff',
      job_title: 'Field Inspector',
      staff_type: 'field',
      salary: 8500,
      hire_date: new Date('2026-12-01T00:00:00.000Z'),
      working_hours: 40,
      staff_status: 'active',
      account_status: 'active',
      active_assignments_count: 2,
      total_completed_count: 14,
      total_declined_count: 1,
      created_at: new Date('2026-12-01T10:00:00.000Z'),
      updated_at: new Date('2026-12-02T10:00:00.000Z'),
    };
    repositoryMock.findStaff.mockResolvedValue({
      items: [overviewRow],
      hasMore: true,
    });

    const result = await service.listStaff({ limit: 1 });

    expect(result.has_more).toBe(true);
    expect(result.next_cursor).toEqual({
      after_created_at: '2026-12-01T10:00:00.000Z',
      after_user_id: '30',
    });
    expect(result.items[0]).toEqual({
      staff_id: '30',
      user_name: 'staff_omar',
      email: 'staff@nuzulna.test',
      phone_number: '01001234567',
      national_id: '30101010101234',
      display_name: 'Omar Staff',
      job_title: 'Field Inspector',
      staff_type: 'field',
      salary: 8500,
      hire_date: '2026-12-01',
      working_hours: 40,
      status: 'active',
      account_status: 'active',
      active_assignments_count: 2,
      total_completed_count: 14,
      total_declined_count: 1,
      created_at: '2026-12-01T10:00:00.000Z',
      updated_at: '2026-12-02T10:00:00.000Z',
    });
  });
});
