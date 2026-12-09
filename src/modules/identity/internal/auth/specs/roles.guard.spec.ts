import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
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
      guard: new RolesGuard(reflector),
      context,
      getAllAndOverride,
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

  it('bypasses non-HTTP execution contexts', () => {
    const { guard, context, getAllAndOverride } = createSut({
      contextType: 'rpc',
    });

    expect(guard.canActivate(context)).toBe(true);
    expect(getAllAndOverride).not.toHaveBeenCalled();
  });

  it('allows @Public() routes even when @Roles metadata is present', () => {
    const { guard, context } = createSut({
      isPublic: true,
      requiredRoles: ['admin'],
    });

    expect(guard.canActivate(context)).toBe(true);
  });

  it('allows routes with no @Roles metadata', () => {
    const { guard, context } = createSut({
      user: makeUser('standard'),
    });

    expect(guard.canActivate(context)).toBe(true);
  });

  it('throws 401 MISSING_ACCESS_TOKEN when @Roles is set without an authenticated user', () => {
    const { guard, context } = createSut({
      requiredRoles: ['admin'],
    });

    expect(() => guard.canActivate(context)).toThrowError(
      expect.objectContaining({
        code: 'MISSING_ACCESS_TOKEN',
        category: 'UNAUTHORIZED',
      }),
    );
  });

  it('throws 403 INSUFFICIENT_ROLE when caller role is not allowed', () => {
    const { guard, context } = createSut({
      requiredRoles: ['admin'],
      user: makeUser('moderator'),
    });

    expect(() => guard.canActivate(context)).toThrowError(
      expect.objectContaining({
        code: 'INSUFFICIENT_ROLE',
        category: 'FORBIDDEN',
      }),
    );
  });

  it('allows callers holding any of the required roles', () => {
    const { guard, context } = createSut({
      requiredRoles: ['admin', 'moderator'],
      user: makeUser('moderator'),
    });

    expect(guard.canActivate(context)).toBe(true);
  });
});
