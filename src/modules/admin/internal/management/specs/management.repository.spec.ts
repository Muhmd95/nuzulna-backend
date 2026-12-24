import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../../../platform/database/prisma.service.js';
import { ManagementRepository } from '../management.repository.js';
import { DELETED_USER_SENTINEL_ID } from '../management.types.js';

function createSut() {
  const txMock = {
    users: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      count: vi.fn(),
    },
    staff: {
      create: vi.fn(),
      update: vi.fn(),
    },
    moderators: {
      create: vi.fn(),
      delete: vi.fn(),
    },
    admins: {
      findUnique: vi.fn(),
      create: vi.fn(),
      delete: vi.fn(),
    },
    user_sessions: {
      updateMany: vi.fn(),
    },
  };

  const prismaMock = {
    $transaction: vi.fn(
      async (callback: (tx: typeof txMock) => Promise<unknown>) =>
        callback(txMock),
    ),
    users: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    user_credentials: {
      update: vi.fn(),
    },
    staff: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
    v_admin_staff_overview: {
      findMany: vi.fn(),
    },
    moderators: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
    admins: {
      findMany: vi.fn(),
    },
    user_sessions: {
      updateMany: vi.fn(),
    },
  };

  return {
    repository: new ManagementRepository(
      prismaMock as unknown as PrismaService,
    ),
    prismaMock,
    txMock,
  };
}

describe('ManagementRepository', () => {
  it('excludes the deleted-user sentinel from user queries', async () => {
    const { repository, prismaMock } = createSut();
    prismaMock.users.findMany.mockResolvedValue([]);

    await expect(
      repository.findUserById(DELETED_USER_SENTINEL_ID),
    ).resolves.toBeNull();
    expect(prismaMock.users.findUnique).not.toHaveBeenCalled();

    await repository.findUsers({ limit: 20 });
    expect(prismaMock.users.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: expect.arrayContaining([
            { user_id: { not: DELETED_USER_SENTINEL_ID } },
          ]),
        },
      }),
    );
  });

  it('omits the gender predicate when searching users with a non-enum term', async () => {
    const { repository, prismaMock } = createSut();
    prismaMock.users.findMany.mockResolvedValue([]);

    await repository.findUsers({ limit: 20, search: 'alice' });

    expect(prismaMock.users.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: expect.arrayContaining([
            {
              OR: [
                { user_name: { contains: 'alice', mode: 'insensitive' } },
                { email: { contains: 'alice', mode: 'insensitive' } },
                { national_id: { contains: 'alice' } },
              ],
            },
          ]),
        },
      }),
    );
  });

  it('includes the normalized gender predicate when searching users with an enum value', async () => {
    const { repository, prismaMock } = createSut();
    prismaMock.users.findMany.mockResolvedValue([]);

    await repository.findUsers({ limit: 20, search: 'male' });
    expect(prismaMock.users.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          AND: expect.arrayContaining([
            {
              OR: [
                { user_name: { contains: 'male', mode: 'insensitive' } },
                { email: { contains: 'male', mode: 'insensitive' } },
                { national_id: { contains: 'male' } },
                { gender: { equals: 'male' } },
              ],
            },
          ]),
        },
      }),
    );

    await repository.findUsers({ limit: 20, search: 'Female' });
    expect(prismaMock.users.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          AND: expect.arrayContaining([
            {
              OR: [
                { user_name: { contains: 'Female', mode: 'insensitive' } },
                { email: { contains: 'Female', mode: 'insensitive' } },
                { national_id: { contains: 'Female' } },
                { gender: { equals: 'female' } },
              ],
            },
          ]),
        },
      }),
    );
  });

  it('provisions staff as active and email-verified inside one transaction', async () => {
    const { repository, txMock } = createSut();
    txMock.users.create.mockResolvedValue({ user_id: 55n });
    txMock.staff.create.mockResolvedValue({
      staff_id: 55n,
      job_title: 'Inspector',
      salary: 7000,
      hire_date: new Date('2026-12-01T00:00:00.000Z'),
      working_hours: 40,
      status: 'active',
      staff_type: 'field',
      updated_at: new Date('2026-12-01T10:00:00.000Z'),
      users: {
        user_name: 'inspector_1',
        email: 'inspector@nuzulna.test',
        account_status: 'active',
        created_at: new Date('2026-12-01T10:00:00.000Z'),
      },
    });

    await repository.createStaff({
      userName: 'inspector_1',
      email: 'inspector@nuzulna.test',
      passwordHash: '$argon2id$hash',
      nationalId: '30101010101234',
      birthDate: new Date('2001-01-01T00:00:00.000Z'),
      gender: 'male',
      jobTitle: 'Inspector',
      salary: 7000,
      hireDate: new Date('2026-12-01T00:00:00.000Z'),
      workingHours: 40,
      status: 'active',
      staffType: 'field',
    });

    expect(txMock.users.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        role_type: 'staff',
        account_status: 'active',
        email_verified_at: expect.any(Date),
        user_credentials: { create: { password_hash: '$argon2id$hash' } },
      }),
      select: { user_id: true },
    });
  });

  it('prevents suspending the last active admin', async () => {
    const { repository, txMock } = createSut();
    txMock.users.findUnique.mockResolvedValue({
      role_type: 'admin',
      account_status: 'active',
    });
    txMock.users.count.mockResolvedValue(1);

    await expect(
      repository.updateUserStatus(2n, 'suspended'),
    ).rejects.toMatchObject({
      code: 'LAST_ACTIVE_ADMIN',
      category: 'CONFLICT',
    });
  });

  it('maps foreign-key delete restrictions to 409 USER_HAS_RESTRICTING_RECORDS', async () => {
    const { repository, txMock } = createSut();
    txMock.users.findUnique.mockResolvedValue({
      role_type: 'standard',
      account_status: 'active',
    });
    txMock.users.delete.mockRejectedValue({
      code: 'P2003',
      meta: { driverAdapterError: { cause: { originalCode: '23503' } } },
    });

    await expect(repository.deleteUser(15n)).rejects.toMatchObject({
      code: 'USER_HAS_RESTRICTING_RECORDS',
      category: 'CONFLICT',
    });
  });

  it('maps unique email violations to EMAIL_ALREADY_EXISTS', async () => {
    const { repository, prismaMock } = createSut();
    prismaMock.users.update.mockRejectedValue({
      code: 'P2002',
      meta: { target: ['email'] },
    });

    await expect(
      repository.updateUser({ userId: 10n, email: 'dup@example.com' }),
    ).rejects.toMatchObject({
      code: 'EMAIL_ALREADY_EXISTS',
      category: 'CONFLICT',
    });
  });

  it('queries v_admin_staff_overview when listing staff for admins', async () => {
    const { repository, prismaMock } = createSut();
    prismaMock.v_admin_staff_overview.findMany.mockResolvedValue([]);

    await repository.findStaff({
      status: 'active',
      staffType: 'office',
      search: 'sara',
      minSalary: 5000,
      maxSalary: 12000,
      limit: 20,
    });

    expect(prismaMock.v_admin_staff_overview.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: expect.arrayContaining([
            { staff_status: 'active' },
            { staff_type: 'office' },
            { salary: { gte: 5000 } },
            { salary: { lte: 12000 } },
          ]),
        },
        orderBy: [{ created_at: 'desc' }, { staff_id: 'desc' }],
        take: 21,
      }),
    );
  });
});
