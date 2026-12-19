import { describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { DomainError } from '../../../../../shared/errors/index.js';
import type { AuthenticatedUser } from '../../../public/auth.types.js';
import { AuthenticationController } from '../auth.controller.js';
import type { AuthenticationService } from '../auth.service.js';

describe('AuthenticationController', () => {
  it('delegates register to AuthenticationService', async () => {
    const expected = {
      user_id: '1',
      user_name: 'mohamed95',
      email: 'mohamed@example.com',
      role_type: 'standard' as const,
      account_status: 'pending_verification' as const,
      created_at: '2026-11-28T09:45:00.000Z',
    };
    const registerMock = vi.fn().mockResolvedValue(expected);
    const service = {
      register: registerMock,
    } as unknown as AuthenticationService;
    const controller = new AuthenticationController(service);

    const payload = {
      user_name: 'mohamed95',
      email: 'mohamed@example.com',
      national_id: '29901011234567',
      password: 'Password123!',
    };

    await expect(controller.register(payload)).resolves.toEqual(expected);
    expect(registerMock).toHaveBeenCalledWith(payload);
  });

  it('extracts cookies for refresh, delegates to service, and attaches rotated cookies', async () => {
    const sessionId = '11111111-1111-4111-8111-111111111111';
    const cookieOptions = {
      httpOnly: true as const,
      secure: false,
      sameSite: 'lax' as const,
      path: '/api/v1/auth',
      expires: new Date('2026-12-30T00:00:00.000Z'),
    };
    const refreshResponse = {
      access_token: 'new-jwt',
      user: {
        user_id: '1',
        user_name: 'mohamed95',
        email: 'mohamed@example.com',
        role_type: 'standard' as const,
        account_status: 'active' as const,
      },
      refreshed_at: '2026-12-01T00:00:00.000Z',
    };
    const refreshSessionMock = vi.fn().mockResolvedValue({
      response: refreshResponse,
      session: {
        accessToken: 'new-jwt',
        refreshToken: 'rotated-refresh',
        sessionId,
        sessionExpiresAt: cookieOptions.expires,
        cookieOptions,
      },
    });
    const controller = new AuthenticationController({
      refreshSession: refreshSessionMock,
    } as unknown as AuthenticationService);

    const req = {
      get: vi.fn((header: string) => {
        if (header.toLowerCase() === 'cookie') {
          return `session_id=${sessionId}; refresh_token=old-refresh`;
        }
        if (header.toLowerCase() === 'user-agent') {
          return 'vitest-agent';
        }
        return undefined;
      }),
      ip: '127.0.0.1',
      body: undefined,
    } as unknown as Request;
    const cookieSpy = vi.fn();
    const res = { cookie: cookieSpy } as unknown as Response;

    await expect(controller.refresh(req, res)).resolves.toEqual(
      refreshResponse,
    );
    expect(refreshSessionMock).toHaveBeenCalledWith({
      refreshToken: 'old-refresh',
      sessionId,
      userAgent: 'vitest-agent',
      ipAddress: '127.0.0.1',
    });
    expect(cookieSpy).toHaveBeenCalledWith(
      'session_id',
      sessionId,
      cookieOptions,
    );
    expect(cookieSpy).toHaveBeenCalledWith(
      'refresh_token',
      'rotated-refresh',
      cookieOptions,
    );
  });

  it('extracts fallback body credentials for logout and clears session cookies', async () => {
    const clearOptions = {
      httpOnly: true as const,
      secure: false,
      sameSite: 'lax' as const,
      path: '/api/v1/auth',
    };
    const logoutMock = vi.fn().mockResolvedValue(clearOptions);
    const controller = new AuthenticationController({
      logout: logoutMock,
    } as unknown as AuthenticationService);

    const sessionId = '11111111-1111-4111-8111-111111111111';
    const req = {
      get: vi.fn().mockReturnValue(undefined),
      body: {
        refresh_token: 'body-refresh',
        session_id: sessionId,
      },
    } as unknown as Request;
    const clearCookieSpy = vi.fn();
    const res = { clearCookie: clearCookieSpy } as unknown as Response;

    await expect(controller.logout(req, res)).resolves.toBeUndefined();
    expect(logoutMock).toHaveBeenCalledWith({
      refreshToken: 'body-refresh',
      sessionId,
    });
    expect(clearCookieSpy).toHaveBeenCalledWith('session_id', clearOptions);
    expect(clearCookieSpy).toHaveBeenCalledWith('refresh_token', clearOptions);
  });

  it('clears stale session cookies even when logout throws for an expired/revoked cookie session', async () => {
    const clearOptions = {
      httpOnly: true as const,
      secure: false,
      sameSite: 'lax' as const,
      path: '/api/v1/auth',
    };
    const authError = DomainError.unauthorized(
      'INVALID_OR_EXPIRED_SESSION',
      'Your session is invalid or has expired.',
    );
    const controller = new AuthenticationController({
      logout: vi.fn().mockRejectedValue(authError),
      getClearSessionCookieOptions: vi.fn().mockReturnValue(clearOptions),
    } as unknown as AuthenticationService);

    const req = {
      get: vi.fn((header: string) =>
        header.toLowerCase() === 'cookie'
          ? 'session_id=11111111-1111-4111-8111-111111111111; refresh_token=expired'
          : undefined,
      ),
      body: undefined,
    } as unknown as Request;
    const clearCookieSpy = vi.fn();
    const res = { clearCookie: clearCookieSpy } as unknown as Response;

    await expect(controller.logout(req, res)).rejects.toBe(authError);
    expect(clearCookieSpy).toHaveBeenCalledWith('session_id', clearOptions);
    expect(clearCookieSpy).toHaveBeenCalledWith('refresh_token', clearOptions);
  });

  it('clears session cookies after resetPassword succeeds and leaves them intact on error', async () => {
    const clearOptions = {
      httpOnly: true as const,
      secure: false,
      sameSite: 'lax' as const,
      path: '/api/v1/auth',
    };
    const resetPasswordMock = vi
      .fn()
      .mockResolvedValueOnce(clearOptions)
      .mockRejectedValueOnce(
        DomainError.unauthorized(
          'INVALID_OR_EXPIRED_RESET_TOKEN',
          'The password reset token is invalid or has expired.',
        ),
      );
    const controller = new AuthenticationController({
      resetPassword: resetPasswordMock,
    } as unknown as AuthenticationService);

    const payload = {
      token: 'raw-reset-token',
      new_password: 'NewPassword123!',
    };
    const clearCookieSpy = vi.fn();
    const res = { clearCookie: clearCookieSpy } as unknown as Response;

    await expect(
      controller.resetPassword(payload, res),
    ).resolves.toBeUndefined();
    expect(resetPasswordMock).toHaveBeenCalledWith(payload);
    expect(clearCookieSpy).toHaveBeenCalledWith('session_id', clearOptions);
    expect(clearCookieSpy).toHaveBeenCalledWith('refresh_token', clearOptions);

    clearCookieSpy.mockClear();
    await expect(controller.resetPassword(payload, res)).rejects.toMatchObject({
      code: 'INVALID_OR_EXPIRED_RESET_TOKEN',
    });
    expect(clearCookieSpy).not.toHaveBeenCalled();
  });

  it('delegates listMySessions to AuthenticationService', async () => {
    const currentUser: AuthenticatedUser = {
      userId: '1',
      sessionId: '11111111-1111-4111-8111-111111111111',
      roleType: 'standard',
      roles: ['standard'],
    };
    const expected = {
      sessions: [
        {
          session_id: currentUser.sessionId,
          user_agent: 'vitest',
          ip_address: '127.0.0.1',
          is_current: true,
          expires_at: '2026-12-30T00:00:00.000Z',
          created_at: '2026-12-01T00:00:00.000Z',
        },
      ],
    };
    const listActiveSessionsMock = vi.fn().mockResolvedValue(expected);
    const controller = new AuthenticationController({
      listActiveSessions: listActiveSessionsMock,
    } as unknown as AuthenticationService);

    await expect(controller.listMySessions(currentUser)).resolves.toEqual(
      expected,
    );
    expect(listActiveSessionsMock).toHaveBeenCalledWith(currentUser);
  });

  it('delegates revokeMySession and clears cookies only when revoking current session', async () => {
    const clearOptions = {
      httpOnly: true as const,
      secure: false,
      sameSite: 'lax' as const,
      path: '/api/v1/auth',
    };
    const currentUser: AuthenticatedUser = {
      userId: '1',
      sessionId: '11111111-1111-4111-8111-111111111111',
      roleType: 'standard',
      roles: ['standard'],
    };
    const otherSessionId = '22222222-2222-4222-8222-222222222222';
    const revokeOwnSessionByIdMock = vi
      .fn()
      .mockResolvedValueOnce({ revokedCurrentSession: false })
      .mockResolvedValueOnce({
        revokedCurrentSession: true,
        clearCookieOptions: clearOptions,
      });
    const controller = new AuthenticationController({
      revokeOwnSessionById: revokeOwnSessionByIdMock,
    } as unknown as AuthenticationService);
    const clearCookieSpy = vi.fn();
    const res = { clearCookie: clearCookieSpy } as unknown as Response;

    await expect(
      controller.revokeMySession(
        currentUser,
        { sessionId: otherSessionId },
        res,
      ),
    ).resolves.toBeUndefined();
    expect(clearCookieSpy).not.toHaveBeenCalled();

    await expect(
      controller.revokeMySession(
        currentUser,
        { sessionId: currentUser.sessionId },
        res,
      ),
    ).resolves.toBeUndefined();
    expect(clearCookieSpy).toHaveBeenCalledWith('session_id', clearOptions);
    expect(clearCookieSpy).toHaveBeenCalledWith('refresh_token', clearOptions);
  });

  it('delegates revokeAllMySessions and clears authentication cookies', async () => {
    const clearOptions = {
      httpOnly: true as const,
      secure: false,
      sameSite: 'lax' as const,
      path: '/api/v1/auth',
    };
    const currentUser: AuthenticatedUser = {
      userId: '1',
      sessionId: '11111111-1111-4111-8111-111111111111',
      roleType: 'standard',
      roles: ['standard'],
    };
    const revokeAllOwnSessionsMock = vi.fn().mockResolvedValue(clearOptions);
    const controller = new AuthenticationController({
      revokeAllOwnSessions: revokeAllOwnSessionsMock,
    } as unknown as AuthenticationService);
    const clearCookieSpy = vi.fn();
    const res = { clearCookie: clearCookieSpy } as unknown as Response;

    await expect(
      controller.revokeAllMySessions(currentUser, res),
    ).resolves.toBeUndefined();
    expect(revokeAllOwnSessionsMock).toHaveBeenCalledWith('1');
    expect(clearCookieSpy).toHaveBeenCalledWith('session_id', clearOptions);
    expect(clearCookieSpy).toHaveBeenCalledWith('refresh_token', clearOptions);
  });

  it('delegates changePassword to AuthenticationService and clears session cookies', async () => {
    const clearOptions = {
      httpOnly: true as const,
      secure: false,
      sameSite: 'lax' as const,
      path: '/api/v1/auth',
    };
    const changePasswordMock = vi.fn().mockResolvedValue(clearOptions);
    const service = {
      changePassword: changePasswordMock,
    } as unknown as AuthenticationService;
    const controller = new AuthenticationController(service);
    const currentUser: AuthenticatedUser = {
      userId: '1',
      roleType: 'standard',
      roles: ['standard'],
      sessionId: '11111111-1111-4111-8111-111111111111',
    };
    const payload = {
      current_password: 'OldPassword123!',
      new_password: 'NewPassword456!',
    };
    const clearCookieSpy = vi.fn();
    const res = { clearCookie: clearCookieSpy } as unknown as Response;

    await expect(
      controller.changePassword(currentUser, payload, res),
    ).resolves.toBeUndefined();
    expect(changePasswordMock).toHaveBeenCalledWith(currentUser, payload);
    expect(clearCookieSpy).toHaveBeenCalledWith('session_id', clearOptions);
    expect(clearCookieSpy).toHaveBeenCalledWith('refresh_token', clearOptions);
  });

  it('delegates getOAuthNonce to AuthenticationService', () => {
    const expected = {
      nonce: 'signed-nonce-jwt',
      expires_at: '2026-12-19T22:15:00.000Z',
    };
    const issueOAuthNonce = vi.fn().mockReturnValue(expected);
    const controller = new AuthenticationController({
      issueOAuthNonce,
    } as unknown as AuthenticationService);

    expect(controller.getOAuthNonce()).toEqual(expected);
    expect(issueOAuthNonce).toHaveBeenCalledTimes(1);
  });

  it('attaches session cookies when signInWithGoogle returns authenticated', async () => {
    const sessionId = '11111111-1111-4111-8111-111111111111';
    const cookieOptions = {
      httpOnly: true as const,
      secure: false,
      sameSite: 'lax' as const,
      path: '/api/v1/auth',
      expires: new Date('2027-01-19T00:00:00.000Z'),
    };
    const responseBody = {
      status: 'authenticated' as const,
      access_token: 'google-access-jwt',
      user: {
        user_id: '10',
        user_name: 'alice',
        email: 'alice@example.com',
        role_type: 'standard' as const,
        account_status: 'active' as const,
      },
      logged_in_at: '2026-12-19T22:10:00.000Z',
    };
    const signInWithGoogle = vi.fn().mockResolvedValue({
      response: responseBody,
      session: {
        accessToken: 'google-access-jwt',
        refreshToken: 'refresh-tok',
        sessionId,
        sessionExpiresAt: cookieOptions.expires,
        cookieOptions,
      },
    });
    const controller = new AuthenticationController({
      signInWithGoogle,
    } as unknown as AuthenticationService);

    const req = {
      get: vi.fn((header: string) =>
        header.toLowerCase() === 'user-agent' ? 'vitest-agent' : undefined,
      ),
      ip: '127.0.0.1',
    } as unknown as Request;
    const cookieSpy = vi.fn();
    const res = { cookie: cookieSpy } as unknown as Response;

    await expect(
      controller.signInWithGoogle(
        { id_token: 'id-tok', nonce: 'nonce-jwt' },
        req,
        res,
      ),
    ).resolves.toEqual(responseBody);

    expect(signInWithGoogle).toHaveBeenCalledWith(
      { id_token: 'id-tok', nonce: 'nonce-jwt' },
      { userAgent: 'vitest-agent', ipAddress: '127.0.0.1' },
    );
    expect(cookieSpy).toHaveBeenCalledWith(
      'session_id',
      sessionId,
      cookieOptions,
    );
    expect(cookieSpy).toHaveBeenCalledWith(
      'refresh_token',
      'refresh-tok',
      cookieOptions,
    );
  });

  it('does not attach cookies when signInWithGoogle returns signup_required', async () => {
    const responseBody = {
      status: 'signup_required' as const,
      signup_ticket: 'ticket-jwt',
      expires_at: '2026-12-19T22:20:00.000Z',
      prefill: {
        email: 'new@example.com',
        name: 'New User',
        picture: null,
      },
    };
    const signInWithGoogle = vi.fn().mockResolvedValue({
      response: responseBody,
    });
    const controller = new AuthenticationController({
      signInWithGoogle,
    } as unknown as AuthenticationService);

    const req = {
      get: vi.fn().mockReturnValue(undefined),
      ip: '127.0.0.1',
    } as unknown as Request;
    const cookieSpy = vi.fn();
    const res = { cookie: cookieSpy } as unknown as Response;

    await expect(
      controller.signInWithGoogle(
        { id_token: 'id-tok', nonce: 'nonce-jwt' },
        req,
        res,
      ),
    ).resolves.toEqual(responseBody);
    expect(cookieSpy).not.toHaveBeenCalled();
  });

  it('delegates completeOAuthSignup to AuthenticationService and attaches session cookies', async () => {
    const sessionId = '11111111-1111-4111-8111-111111111111';
    const cookieOptions = {
      httpOnly: true as const,
      secure: false,
      sameSite: 'lax' as const,
      path: '/api/v1/auth',
      expires: new Date('2027-01-19T00:00:00.000Z'),
    };
    const responseBody = {
      status: 'authenticated' as const,
      access_token: 'signup-access-jwt',
      user: {
        user_id: '202',
        user_name: 'alice_oauth',
        email: 'alice@gmail.com',
        role_type: 'standard' as const,
        account_status: 'active' as const,
      },
      logged_in_at: '2026-12-19T22:35:00.000Z',
    };
    const completeOAuthSignup = vi.fn().mockResolvedValue({
      response: responseBody,
      session: {
        accessToken: 'signup-access-jwt',
        refreshToken: 'refresh-tok',
        sessionId,
        sessionExpiresAt: cookieOptions.expires,
        cookieOptions,
      },
    });
    const controller = new AuthenticationController({
      completeOAuthSignup,
    } as unknown as AuthenticationService);

    const payload = {
      signup_ticket: 'ticket-jwt',
      user_name: 'alice_oauth',
      national_id: '29901011234567',
      role: 'standard' as const,
    };
    const req = {
      get: vi.fn((header: string) =>
        header.toLowerCase() === 'user-agent' ? 'vitest-agent' : undefined,
      ),
      ip: '127.0.0.1',
    } as unknown as Request;
    const cookieSpy = vi.fn();
    const res = { cookie: cookieSpy } as unknown as Response;

    await expect(
      controller.completeOAuthSignup(payload, req, res),
    ).resolves.toEqual(responseBody);

    expect(completeOAuthSignup).toHaveBeenCalledWith(payload, {
      userAgent: 'vitest-agent',
      ipAddress: '127.0.0.1',
    });
    expect(cookieSpy).toHaveBeenCalledWith(
      'session_id',
      sessionId,
      cookieOptions,
    );
    expect(cookieSpy).toHaveBeenCalledWith(
      'refresh_token',
      'refresh-tok',
      cookieOptions,
    );
  });

  it('delegates listLinkedOAuthAccounts, linkGoogleAccount, and unlinkGoogleAccount', async () => {
    const accountsResponse = {
      accounts: [
        {
          provider: 'google' as const,
          provider_email: 'alice@gmail.com',
          linked_at: '2026-12-19T22:40:00.000Z',
          last_used_at: null,
        },
      ],
    };
    const listLinkedOAuthAccounts = vi.fn().mockResolvedValue(accountsResponse);
    const linkGoogleAccount = vi.fn().mockResolvedValue(accountsResponse);
    const unlinkGoogleAccount = vi.fn().mockResolvedValue(undefined);
    const controller = new AuthenticationController({
      listLinkedOAuthAccounts,
      linkGoogleAccount,
      unlinkGoogleAccount,
    } as unknown as AuthenticationService);

    const user: AuthenticatedUser = {
      userId: '1',
      roleType: 'standard',
      roles: ['standard'],
      sessionId: '11111111-1111-4111-8111-111111111111',
      authTime: Math.floor(Date.now() / 1000),
    };
    const dto = { id_token: 'id-tok', nonce: 'nonce-jwt' };

    await expect(controller.listLinkedOAuthAccounts(user)).resolves.toEqual(
      accountsResponse,
    );
    await expect(controller.linkGoogleAccount(user, dto)).resolves.toEqual(
      accountsResponse,
    );
    await expect(controller.unlinkGoogleAccount(user)).resolves.toBeUndefined();

    expect(listLinkedOAuthAccounts).toHaveBeenCalledWith(user);
    expect(linkGoogleAccount).toHaveBeenCalledWith(user, dto);
    expect(unlinkGoogleAccount).toHaveBeenCalledWith(user);
  });

  it('delegates purgePendingUsersCron with authorization header', async () => {
    const runPurgePendingUsersCron = vi
      .fn()
      .mockResolvedValue({ deleted_count: 2 });
    const controller = new AuthenticationController({
      runPurgePendingUsersCron,
    } as unknown as AuthenticationService);
    const req = {
      get: vi.fn((header: string) =>
        header.toLowerCase() === 'authorization'
          ? 'Bearer test-cron-secret'
          : undefined,
      ),
    } as unknown as Request;

    await expect(controller.purgePendingUsersCron(req)).resolves.toEqual({
      deleted_count: 2,
    });
    expect(runPurgePendingUsersCron).toHaveBeenCalledWith(
      'Bearer test-cron-secret',
    );
  });
});
