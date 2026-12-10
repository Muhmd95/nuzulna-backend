import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../../../platform/database/prisma.service.js';
import type {
  AuthenticatedRequest,
  AuthenticatedUser,
  AuthUserRole,
} from '../../../public/auth.types.js';
import { RolesGuard } from '../guards/roles.guard.js';

describe('RolesGuard', () => {
  function createSut(options?: {
    readonly contextType?: 'http' | 'rpc';
    readonly isPublic?: boolean;
    readonly requiredRoles?: readonly AuthUserRole[];
    readonly user?: AuthenticatedUser;
  }) {
    const getAllAndOverride = vi
      .fn()
      .mockReturnValueOnce(options?.isPublic ?? false)
      .mockReturnValueOnce(options?.requiredRoles);
    const reflector = {
      getAllAndOverride,
    } as unknown as Reflector;

    const findUnique = vi.fn();
    const prisma = {
      users: { findUnique },
    } as unknown as PrismaService;

    const request = (options?.user
      ? { user: options.user }
      : {}) as unknown as AuthenticatedRequest;

    const handler = function testHandler(): void {};
    class TestController {}

    const context = {
      getType: () => options?.contextType ?? 'http',
      getHandler: () => handler,
      getClass: () => TestController,
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as unknown as ExecutionContext;

    return {
      guard: new RolesGuard(reflector, prisma),
      context,
      getAllAndOverride,
      findUnique,
    };
  }

  function makeUser(roleType: AuthUserRole): AuthenticatedUser {
    return {
      userId: '10',
      sessionId: '11111111-1111-4111-8111-111111111111',
      roleType,
      roles: [roleType],
    };
  }

  it('bypasses non-HTTP execution contexts', async () => {
    const { guard, context, getAllAndOverride, findUnique } = createSut({
      contextType: 'rpc',
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(getAllAndOverride).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('allows @Public() routes even when @Roles metadata is present', async () => {
    const { guard, context, findUnique } = createSut({
      isPublic: true,
      requiredRoles: ['admin'],
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('allows routes with no @Roles metadata without hitting DB', async () => {
    const { guard, context, findUnique } = createSut({
      user: makeUser('standard'),
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('throws 401 MISSING_ACCESS_TOKEN when @Roles is set without an authenticated user', async () => {
    const { guard, context } = createSut({
      requiredRoles: ['admin'],
    });

    await expect(guard.canActivate(context)).rejects.toMatchObject({
      code: 'MISSING_ACCESS_TOKEN',
      category: 'UNAUTHORIZED',
    });
  });

  it('fast-fails with 403 INSUFFICIENT_ROLE without querying DB when JWT role does not match', async () => {
    const { guard, context, findUnique } = createSut({
      requiredRoles: ['admin'],
      user: makeUser('moderator'),
    });

    await expect(guard.canActivate(context)).rejects.toMatchObject({
      code: 'INSUFFICIENT_ROLE',
      category: 'FORBIDDEN',
    });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('allows non-critical roles (e.g. landlord) without querying DB', async () => {
    const { guard, context, findUnique } = createSut({
      requiredRoles: ['landlord'],
      user: makeUser('landlord'),
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('verifies critical roles (admin, moderator, staff) against the database', async () => {
    const adminSut = createSut({
      requiredRoles: ['admin'],
      user: makeUser('admin'),
    });
    adminSut.findUnique.mockResolvedValue({
      role_type: 'admin',
      account_status: 'active',
      admins: { admin_id: 10n },
      moderators: null,
      staff: null,
    });
    await expect(adminSut.guard.canActivate(adminSut.context)).resolves.toBe(
      true,
    );
    expect(adminSut.findUnique).toHaveBeenCalledWith({
      where: { user_id: 10n },
      select: {
        role_type: true,
        account_status: true,
        admins: { select: { admin_id: true } },
      },
    });

    const modSut = createSut({
      requiredRoles: ['admin', 'moderator'],
      user: makeUser('moderator'),
    });
    modSut.findUnique.mockResolvedValue({
      role_type: 'moderator',
      account_status: 'active',
      moderators: { moderator_id: 10n },
    });
    await expect(modSut.guard.canActivate(modSut.context)).resolves.toBe(true);
    expect(modSut.findUnique).toHaveBeenCalledWith({
      where: { user_id: 10n },
      select: {
        role_type: true,
        account_status: true,
        moderators: { select: { moderator_id: true } },
      },
    });
  });

  it('rejects suspended, demoted, or inactive critical-role accounts even with a valid JWT', async () => {
    // Suspended admin
    const suspendedSut = createSut({
      requiredRoles: ['admin'],
      user: makeUser('admin'),
    });
    suspendedSut.findUnique.mockResolvedValue({
      role_type: 'admin',
      account_status: 'suspended',
      admins: { admin_id: 10n },
      moderators: null,
      staff: null,
    });
    await expect(
      suspendedSut.guard.canActivate(suspendedSut.context),
    ).rejects.toMatchObject({
      code: 'ACCOUNT_UNAVAILABLE',
      category: 'FORBIDDEN',
    });

    // Demoted admin (DB role is now standard)
    const demotedSut = createSut({
      requiredRoles: ['admin'],
      user: makeUser('admin'),
    });
    demotedSut.findUnique.mockResolvedValue({
      role_type: 'standard',
      account_status: 'active',
      admins: null,
      moderators: null,
      staff: null,
    });
    await expect(
      demotedSut.guard.canActivate(demotedSut.context),
    ).rejects.toMatchObject({
      code: 'INSUFFICIENT_ROLE',
      category: 'FORBIDDEN',
    });

    // Inactive staff member
    const inactiveStaffSut = createSut({
      requiredRoles: ['staff'],
      user: makeUser('staff'),
    });
    inactiveStaffSut.findUnique.mockResolvedValue({
      role_type: 'staff',
      account_status: 'active',
      admins: null,
      moderators: null,
      staff: { staff_id: 10n, status: 'inactive' },
    });
    await expect(
      inactiveStaffSut.guard.canActivate(inactiveStaffSut.context),
    ).rejects.toMatchObject({
      code: 'INSUFFICIENT_ROLE',
      category: 'FORBIDDEN',
    });
  });
});
