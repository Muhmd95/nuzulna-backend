import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { JwtService } from '@nestjs/jwt';
import { describe, expect, it, vi } from 'vitest';
import { IS_PUBLIC_KEY } from '../../../public/auth.decorators.js';
import type { AuthenticatedRequest } from '../../../public/auth.types.js';
import { JwtAuthGuard } from '../guards/jwt-auth.guard.js';

describe('JwtAuthGuard', () => {
  const validSessionId = '11111111-1111-4111-8111-111111111111';

  function createSut(options?: {
    readonly isPublic?: boolean;
    readonly contextType?: 'http' | 'rpc';
    readonly authorization?: string;
  }) {
    const getAllAndOverride = vi
      .fn()
      .mockReturnValue(options?.isPublic ?? false);
    const reflector = {
      getAllAndOverride,
    } as unknown as Reflector;

    const verifyAsync = vi.fn();
    const jwtService = {
      verifyAsync,
    } as unknown as JwtService;

    const request = {
      headers:
        options?.authorization !== undefined
          ? { authorization: options.authorization }
          : {},
    } as unknown as AuthenticatedRequest;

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

    const guard = new JwtAuthGuard(reflector, jwtService);

    return {
      guard,
      reflector,
      getAllAndOverride,
      verifyAsync,
      request,
      context,
      handler,
      TestController,
    };
  }

  it('bypasses authentication for non-HTTP execution contexts', async () => {
    const { guard, context, getAllAndOverride, verifyAsync } = createSut({
      contextType: 'rpc',
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(getAllAndOverride).not.toHaveBeenCalled();
    expect(verifyAsync).not.toHaveBeenCalled();
  });

  it('allows routes decorated with @Public() without checking Authorization header', async () => {
    const {
      guard,
      context,
      getAllAndOverride,
      verifyAsync,
      handler,
      TestController,
    } = createSut({ isPublic: true });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(getAllAndOverride).toHaveBeenCalledWith(IS_PUBLIC_KEY, [
      handler,
      TestController,
    ]);
    expect(verifyAsync).not.toHaveBeenCalled();
  });

  it('rejects requests missing or containing an empty Authorization header', async () => {
    const missing = createSut();
    await expect(
      missing.guard.canActivate(missing.context),
    ).rejects.toMatchObject({
      code: 'MISSING_ACCESS_TOKEN',
      category: 'UNAUTHORIZED',
    });

    const blank = createSut({ authorization: '   ' });
    await expect(blank.guard.canActivate(blank.context)).rejects.toMatchObject({
      code: 'MISSING_ACCESS_TOKEN',
      category: 'UNAUTHORIZED',
    });
  });

  it('rejects malformed or non-Bearer Authorization headers', async () => {
    for (const header of ['Basic abc123', 'Bearer', 'Bearer ', 'Bearer a b']) {
      const { guard, context, verifyAsync } = createSut({
        authorization: header,
      });

      await expect(guard.canActivate(context)).rejects.toMatchObject({
        code: 'INVALID_ACCESS_TOKEN',
        category: 'UNAUTHORIZED',
      });
      expect(verifyAsync).not.toHaveBeenCalled();
    }
  });

  it('rejects expired or invalid JWTs thrown by JwtService', async () => {
    const { guard, context, verifyAsync } = createSut({
      authorization: 'Bearer invalid.jwt.token',
    });
    verifyAsync.mockRejectedValue(new Error('jwt expired'));

    await expect(guard.canActivate(context)).rejects.toMatchObject({
      code: 'INVALID_OR_EXPIRED_ACCESS_TOKEN',
      category: 'UNAUTHORIZED',
    });
    expect(verifyAsync).toHaveBeenCalledWith('invalid.jwt.token');
  });

  it('rejects tokens whose payload is missing required claims or fails validation', async () => {
    const badPayloads: unknown[] = [
      { sub: '42', user_id: '42', roles: ['standard'] }, // missing session_id
      {
        sub: '42',
        user_id: '42',
        session_id: 'not-a-uuid',
        roles: ['standard'],
      },
      {
        sub: '42',
        user_id: '99', // mismatched subject
        session_id: validSessionId,
        roles: ['standard'],
      },
      {
        sub: '42',
        user_id: '42',
        session_id: validSessionId,
        roles: [],
      },
      {
        sub: '42',
        user_id: '42',
        session_id: validSessionId,
        roles: ['super_hacker'],
      },
      {
        sub: 'abc',
        user_id: 'abc',
        session_id: validSessionId,
        roles: ['standard'],
      },
      {
        sub: '0',
        user_id: '0',
        session_id: validSessionId,
        roles: ['standard'],
      },
      {
        sub: '-1',
        user_id: '-1',
        session_id: validSessionId,
        roles: ['standard'],
      },
    ];

    for (const payload of badPayloads) {
      const { guard, context, verifyAsync, request } = createSut({
        authorization: 'Bearer some.jwt.token',
      });
      verifyAsync.mockResolvedValue(payload);

      await expect(guard.canActivate(context)).rejects.toMatchObject({
        code: 'INVALID_OR_EXPIRED_ACCESS_TOKEN',
        category: 'UNAUTHORIZED',
      });
      expect(request.user).toBeUndefined();
    }
  });

  it('verifies a valid Bearer JWT and attaches AuthenticatedUser to request.user', async () => {
    const { guard, context, verifyAsync, request } = createSut({
      authorization: 'bearer valid.jwt.token',
    });
    verifyAsync.mockResolvedValue({
      sub: '42',
      user_id: '42',
      session_id: validSessionId,
      roles: ['landlord'],
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(verifyAsync).toHaveBeenCalledWith('valid.jwt.token');
    expect(request.user).toEqual({
      userId: '42',
      sessionId: validSessionId,
      roleType: 'landlord',
      roles: ['landlord'],
    });
    expect(request.user?.authTime).toBeUndefined();
  });

  it('attaches authTime when auth_time claim is present in the access JWT', async () => {
    const authTime = 1766184000;
    const { guard, context, verifyAsync, request } = createSut({
      authorization: 'Bearer valid.with.auth_time',
    });
    verifyAsync.mockResolvedValue({
      sub: '42',
      user_id: '42',
      session_id: validSessionId,
      roles: ['standard'],
      auth_time: authTime,
    });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual({
      userId: '42',
      sessionId: validSessionId,
      roleType: 'standard',
      roles: ['standard'],
      authTime,
    });
  });
});
