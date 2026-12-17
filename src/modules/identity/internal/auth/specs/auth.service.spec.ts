import { describe, expect, it, vi } from 'vitest';
import type { JwtService } from '@nestjs/jwt';
import type { Logger } from 'nestjs-pino';
import type { ConfigurationService } from '../../../../../platform/configuration/configuration.service.js';
import { TracingService } from '../../../../../platform/telemetry/tracing.service.js';
import { DomainError } from '../../../../../shared/errors/index.js';
import type { AuthenticationRepository } from '../auth.repository.js';
import { AuthenticationService } from '../auth.service.js';
import {
  hashPassword,
  hashSha256Hex,
  verifyPassword,
} from '../domain/auth-crypto.js';
import type { VerificationEmailPort } from '../ports/verification-email.port.js';

describe('AuthenticationService', () => {
  function createSut() {
    const createdAt = new Date('2026-11-28T09:45:00.000Z');
    const createRegisteredUser = vi.fn().mockResolvedValue({
      user_id: 101n,
      user_name: 'mohamed95',
      email: 'mohamed@example.com',
      role_type: 'standard',
      account_status: 'pending_verification',
      created_at: createdAt,
    });
    const reissueVerificationOtp = vi.fn().mockResolvedValue({
      user_id: 101n,
      user_name: 'mohamed95',
      email: 'mohamed@example.com',
    });
    const rotateUserSession = vi.fn();
    const revokeUserSession = vi.fn();
    const resetPasswordWithToken = vi.fn();
    const findActiveUserSessions = vi.fn();
    const revokeUserSessionById = vi.fn();
    const revokeAllUserSessions = vi.fn();
    const findPasswordCredentialsByUserId = vi.fn();
    const updateUserPasswordHash = vi.fn();
    const repository = {
      createRegisteredUser,
      reissueVerificationOtp,
      rotateUserSession,
      revokeUserSession,
      resetPasswordWithToken,
      findActiveUserSessions,
      revokeUserSessionById,
      revokeAllUserSessions,
      findPasswordCredentialsByUserId,
      updateUserPasswordHash,
    } as unknown as AuthenticationRepository;

    const config = {
      verificationOtpTtlMinutes: 15,
      sessionTtlDays: 30,
      isProduction: false,
    } as ConfigurationService;

    const tracing = new TracingService();
    const withSpanSpy = vi.spyOn(tracing, 'withSpan');
    const setAttributesSpy = vi.spyOn(tracing, 'setAttributes');

    const logSpy = vi.fn();
    const logger = { log: logSpy } as unknown as Logger;

    const sendOtpSpy = vi.fn().mockResolvedValue(undefined);
    const sendResetLinkSpy = vi.fn().mockResolvedValue(undefined);
    const verificationEmail: VerificationEmailPort = {
      sendAccountVerificationOtp: sendOtpSpy,
      sendPasswordResetLink: sendResetLinkSpy,
    };

    const signAsync = vi.fn().mockResolvedValue('signed-jwt-token');
    const jwtService = {
      signAsync,
    } as unknown as JwtService;

    const service = new AuthenticationService(
      repository,
      config,
      tracing,
      logger,
      verificationEmail,
      jwtService,
    );

    return {
      service,
      createRegisteredUser,
      reissueVerificationOtp,
      rotateUserSession,
      revokeUserSession,
      resetPasswordWithToken,
      findActiveUserSessions,
      revokeUserSessionById,
      revokeAllUserSessions,
      findPasswordCredentialsByUserId,
      updateUserPasswordHash,
      signAsync,
      withSpanSpy,
      setAttributesSpy,
      logSpy,
      sendOtpSpy,
    };
  }

  it('registers a user, hashes password with Argon2id, stores OTP hash with configured TTL, traces, and logs safely', async () => {
    const {
      service,
      createRegisteredUser,
      withSpanSpy,
      setAttributesSpy,
      logSpy,
      sendOtpSpy,
    } = createSut();

    const before = Date.now();
    const response = await service.register({
      user_name: 'mohamed95',
      email: 'mohamed@example.com',
      national_id: '29901011234567',
      password: 'Password123!',
    });
    const after = Date.now();

    expect(withSpanSpy).toHaveBeenCalledWith(
      'AuthenticationService.register',
      expect.any(Function),
    );
    expect(setAttributesSpy).toHaveBeenCalledWith({
      'auth.flow': 'email_password_register',
      'user.role': 'standard',
    });

    expect(createRegisteredUser).toHaveBeenCalledTimes(1);
    const repoArg = createRegisteredUser.mock.calls[0]?.[0];
    expect(repoArg.userName).toBe('mohamed95');
    expect(repoArg.nationalId).toBe('29901011234567');
    expect(repoArg.birthDate.toISOString()).toBe('1999-01-01T00:00:00.000Z');
    expect(repoArg.gender).toBe('female');
    expect(repoArg.email).toBe('mohamed@example.com');
    expect(repoArg.passwordHash).not.toBe('Password123!');
    await expect(
      verifyPassword('Password123!', repoArg.passwordHash),
    ).resolves.toBe(true);

    const ttlMs = 15 * 60 * 1000;
    expect(repoArg.verificationExpiresAt.getTime()).toBeGreaterThanOrEqual(
      before + ttlMs,
    );
    expect(repoArg.verificationExpiresAt.getTime()).toBeLessThanOrEqual(
      after + ttlMs,
    );

    expect(sendOtpSpy).toHaveBeenCalledTimes(1);
    const mailArg = sendOtpSpy.mock.calls[0]?.[0];
    expect(mailArg.otp).toMatch(/^\d{6}$/);
    expect(repoArg.verificationCodeHash).toBe(hashSha256Hex(mailArg.otp));

    expect(logSpy).toHaveBeenCalledWith(
      {
        userId: '101',
        roleType: 'standard',
        accountStatus: 'pending_verification',
      },
      'User registered; email verification pending',
    );
    const loggedContextJson = JSON.stringify(logSpy.mock.calls[0]?.[0]);
    expect(loggedContextJson).not.toContain('Password123!');
    expect(loggedContextJson).not.toContain(mailArg.otp);

    expect(response).toEqual({
      user_id: '101',
      user_name: 'mohamed95',
      email: 'mohamed@example.com',
      role_type: 'standard',
      account_status: 'pending_verification',
      created_at: '2026-11-28T09:45:00.000Z',
    });
  });

  it('propagates DomainError without sending verification email', async () => {
    const { service, createRegisteredUser, sendOtpSpy } = createSut();
    createRegisteredUser.mockRejectedValue(
      DomainError.conflict('EMAIL_ALREADY_EXISTS', 'Duplicate email', {
        field: 'email',
      }),
    );

    await expect(
      service.register({
        user_name: 'mohamed95',
        email: 'mohamed@example.com',
        national_id: '29901011234567',
        password: 'Password123!',
      }),
    ).rejects.toMatchObject({
      code: 'EMAIL_ALREADY_EXISTS',
      category: 'CONFLICT',
    });

    expect(sendOtpSpy).not.toHaveBeenCalled();
  });

  it('generates random 6-digit OTPs across registration and resendOtp without logging them', async () => {
    const {
      service,
      createRegisteredUser,
      reissueVerificationOtp,
      sendOtpSpy,
      logSpy,
    } = createSut();

    await service.register({
      user_name: 'mohamed95',
      email: 'mohamed@example.com',
      national_id: '29901011234567',
      password: 'Password123!',
    });

    const beforeResend = Date.now();
    await service.resendOtp({ email: 'mohamed@example.com' });
    await service.resendOtp({ email: 'mohamed@example.com' });
    await service.resendOtp({ email: 'mohamed@example.com' });
    await service.resendOtp({ email: 'mohamed@example.com' });
    const afterResend = Date.now();

    expect(createRegisteredUser).toHaveBeenCalledTimes(1);
    expect(reissueVerificationOtp).toHaveBeenCalledTimes(4);
    expect(sendOtpSpy).toHaveBeenCalledTimes(5);

    const otps = sendOtpSpy.mock.calls.map((call) => call[0].otp);
    for (const otp of otps) {
      expect(otp).toMatch(/^\d{6}$/);
    }
    expect(new Set(otps).size).toBeGreaterThan(1);

    const resendRepoArg = reissueVerificationOtp.mock.calls[0]?.[0];
    expect(resendRepoArg.verificationCodeHash).toBe(hashSha256Hex(otps[1]!));
    const ttlMs = 15 * 60 * 1000;
    expect(
      resendRepoArg.verificationExpiresAt.getTime(),
    ).toBeGreaterThanOrEqual(beforeResend + ttlMs);
    expect(resendRepoArg.verificationExpiresAt.getTime()).toBeLessThanOrEqual(
      afterResend + ttlMs,
    );

    const allLogged = JSON.stringify(logSpy.mock.calls);
    for (const otp of otps) {
      expect(allLogged).not.toContain(otp);
    }
  });

  it('refreshes an active session, rotates refresh token hash, signs new JWT, and logs safely', async () => {
    const { service, rotateUserSession, signAsync, logSpy } = createSut();
    const sessionId = '11111111-1111-4111-8111-111111111111';
    const incomingToken = 'incoming-refresh-token';
    const rotatedExpiresAt = new Date('2026-12-31T00:00:00.000Z');

    rotateUserSession.mockResolvedValue({
      session_id: sessionId,
      user_id: '101',
      user_name: 'mohamed95',
      email: 'mohamed@example.com',
      role_type: 'standard',
      account_status: 'active',
      expires_at: rotatedExpiresAt,
    });

    const result = await service.refreshSession({
      refreshToken: incomingToken,
      sessionId,
      userAgent: 'vitest',
      ipAddress: '127.0.0.1',
    });

    expect(rotateUserSession).toHaveBeenCalledTimes(1);
    const repoArg = rotateUserSession.mock.calls[0]?.[0];
    expect(repoArg.currentRefreshTokenHash).toBe(hashSha256Hex(incomingToken));
    expect(repoArg.sessionId).toBe(sessionId);
    expect(repoArg.newRefreshTokenHash).toBe(
      hashSha256Hex(result.session.refreshToken),
    );
    expect(result.session.refreshToken).not.toBe(incomingToken);
    expect(signAsync).toHaveBeenCalledWith({
      sub: '101',
      user_id: '101',
      session_id: sessionId,
      roles: ['standard'],
    });
    expect(result.response).toMatchObject({
      access_token: 'signed-jwt-token',
      user: {
        user_id: '101',
        user_name: 'mohamed95',
        email: 'mohamed@example.com',
        role_type: 'standard',
        account_status: 'active',
      },
    });
    const loggedJson = JSON.stringify(logSpy.mock.calls[0]?.[0]);
    expect(loggedJson).not.toContain(incomingToken);
    expect(loggedJson).not.toContain(result.session.refreshToken);
  });

  it('rejects refresh and logout when session credentials are missing or invalid UUID', async () => {
    const { service, rotateUserSession, revokeUserSession } = createSut();

    await expect(service.refreshSession({})).rejects.toMatchObject({
      code: 'INVALID_OR_EXPIRED_SESSION',
      category: 'UNAUTHORIZED',
    });
    await expect(
      service.logout({ refreshToken: 'token', sessionId: 'not-a-uuid' }),
    ).rejects.toMatchObject({
      code: 'INVALID_OR_EXPIRED_SESSION',
      category: 'UNAUTHORIZED',
    });

    expect(rotateUserSession).not.toHaveBeenCalled();
    expect(revokeUserSession).not.toHaveBeenCalled();
  });

  it('revokes the active session on logout and returns clear cookie options', async () => {
    const { service, revokeUserSession, logSpy } = createSut();
    const sessionId = '11111111-1111-4111-8111-111111111111';
    const rawToken = 'active-refresh-token';

    revokeUserSession.mockResolvedValue({
      session_id: sessionId,
      user_id: '101',
    });

    const clearOptions = await service.logout({
      refreshToken: rawToken,
      sessionId,
    });

    expect(revokeUserSession).toHaveBeenCalledWith({
      refreshTokenHash: hashSha256Hex(rawToken),
      sessionId,
    });
    expect(clearOptions).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/api/v1/auth',
    });
    expect(logSpy).toHaveBeenCalledWith(
      { userId: '101', sessionId },
      'User session revoked',
    );
    expect(JSON.stringify(logSpy.mock.calls[0]?.[0])).not.toContain(rawToken);
  });

  it('resets password with hashed token, revokes active sessions, and returns clear cookie options', async () => {
    const { service, resetPasswordWithToken, logSpy } = createSut();
    const rawResetToken = 'reset-token-secret';

    resetPasswordWithToken.mockResolvedValue({ user_id: 101n });

    const clearOptions = await service.resetPassword({
      token: rawResetToken,
      new_password: 'NewPassword123!',
    });

    expect(resetPasswordWithToken).toHaveBeenCalledTimes(1);
    const repoArg = resetPasswordWithToken.mock.calls[0]?.[0];
    expect(repoArg.tokenHash).toBe(hashSha256Hex(rawResetToken));
    await expect(
      verifyPassword('NewPassword123!', repoArg.newPasswordHash),
    ).resolves.toBe(true);
    expect(clearOptions).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/api/v1/auth',
    });
    expect(logSpy).toHaveBeenCalledWith(
      { userId: '101' },
      'User password reset; active sessions revoked',
    );
    expect(JSON.stringify(logSpy.mock.calls[0]?.[0])).not.toContain(
      rawResetToken,
    );
    expect(JSON.stringify(logSpy.mock.calls[0]?.[0])).not.toContain(
      'NewPassword123!',
    );
  });

  it('lists active sessions and flags the current session matching JWT sessionId', async () => {
    const { service, findActiveUserSessions } = createSut();
    const currentSessionId = '11111111-1111-4111-8111-111111111111';
    const otherSessionId = '22222222-2222-4222-8222-222222222222';

    findActiveUserSessions.mockResolvedValue([
      {
        session_id: currentSessionId,
        user_agent: 'Chrome',
        ip_address: '127.0.0.1',
        expires_at: new Date('2026-12-30T10:00:00.000Z'),
        created_at: new Date('2026-12-01T10:00:00.000Z'),
      },
      {
        session_id: otherSessionId,
        user_agent: null,
        ip_address: null,
        expires_at: new Date('2026-12-29T10:00:00.000Z'),
        created_at: new Date('2026-11-30T10:00:00.000Z'),
      },
    ]);

    const result = await service.listActiveSessions({
      userId: '101',
      sessionId: currentSessionId,
      roleType: 'standard',
      roles: ['standard'],
    });

    expect(findActiveUserSessions).toHaveBeenCalledWith(101n);
    expect(result).toEqual({
      sessions: [
        {
          session_id: currentSessionId,
          user_agent: 'Chrome',
          ip_address: '127.0.0.1',
          is_current: true,
          expires_at: '2026-12-30T10:00:00.000Z',
          created_at: '2026-12-01T10:00:00.000Z',
        },
        {
          session_id: otherSessionId,
          user_agent: null,
          ip_address: null,
          is_current: false,
          expires_at: '2026-12-29T10:00:00.000Z',
          created_at: '2026-11-30T10:00:00.000Z',
        },
      ],
    });
  });

  it('revokes a specific owned session and returns clearCookieOptions only when revoking the current session', async () => {
    const { service, revokeUserSessionById, logSpy } = createSut();
    const currentSessionId = '11111111-1111-4111-8111-111111111111';
    const otherSessionId = '22222222-2222-4222-8222-222222222222';
    revokeUserSessionById.mockResolvedValue(undefined);

    const otherResult = await service.revokeOwnSessionById({
      userId: '101',
      currentSessionId,
      targetSessionId: otherSessionId,
    });
    expect(revokeUserSessionById).toHaveBeenCalledWith({
      userId: 101n,
      sessionId: otherSessionId,
    });
    expect(otherResult).toEqual({ revokedCurrentSession: false });

    const currentResult = await service.revokeOwnSessionById({
      userId: '101',
      currentSessionId,
      targetSessionId: currentSessionId,
    });
    expect(currentResult).toEqual({
      revokedCurrentSession: true,
      clearCookieOptions: {
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        path: '/api/v1/auth',
      },
    });
    expect(logSpy).toHaveBeenCalledTimes(2);
  });

  it('revokes all active sessions for the user and returns clearCookieOptions', async () => {
    const { service, revokeAllUserSessions, logSpy } = createSut();
    revokeAllUserSessions.mockResolvedValue(2);

    const clearOptions = await service.revokeAllOwnSessions('101');

    expect(revokeAllUserSessions).toHaveBeenCalledWith(101n);
    expect(clearOptions).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/api/v1/auth',
    });
    expect(logSpy).toHaveBeenCalledWith(
      { userId: '101', revokedCount: 2 },
      'All active user sessions revoked',
    );
  });

  it('changes password when current password matches, updates hash, clears cookies, and logs safely', async () => {
    const {
      service,
      findPasswordCredentialsByUserId,
      updateUserPasswordHash,
      logSpy,
    } = createSut();
    const currentHash = await hashPassword('OldPassword123!');
    findPasswordCredentialsByUserId.mockResolvedValue({
      user_id: 101n,
      account_status: 'active',
      user_credentials: {
        password_hash: currentHash,
      },
    });
    updateUserPasswordHash.mockResolvedValue(undefined);

    const before = Date.now();
    const clearOptions = await service.changePassword(
      {
        userId: '101',
        roleType: 'standard',
        roles: ['standard'],
        sessionId: '11111111-1111-4111-8111-111111111111',
      },
      {
        current_password: 'OldPassword123!',
        new_password: 'NewPassword456!',
      },
    );
    const after = Date.now();

    expect(findPasswordCredentialsByUserId).toHaveBeenCalledWith(101n);
    expect(updateUserPasswordHash).toHaveBeenCalledTimes(1);
    const updateCall = updateUserPasswordHash.mock.calls[0]?.[0] as {
      userId: bigint;
      expectedPasswordHash: string;
      newPasswordHash: string;
      changedAt: Date;
    };
    expect(updateCall.userId).toBe(101n);
    expect(updateCall.expectedPasswordHash).toBe(currentHash);
    expect(updateCall.newPasswordHash).toMatch(/^\$argon2id\$/);
    await expect(
      verifyPassword('NewPassword456!', updateCall.newPasswordHash),
    ).resolves.toBe(true);
    expect(updateCall.changedAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(updateCall.changedAt.getTime()).toBeLessThanOrEqual(after);

    expect(clearOptions).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/api/v1/auth',
    });
    expect(logSpy).toHaveBeenCalledWith(
      { userId: '101' },
      'User password changed; active sessions revoked',
    );
    const serializedLog = JSON.stringify(logSpy.mock.calls);
    expect(serializedLog).not.toContain('OldPassword123!');
    expect(serializedLog).not.toContain('NewPassword456!');
    expect(serializedLog).not.toContain(updateCall.newPasswordHash);
  });

  it('throws INVALID_CURRENT_PASSWORD when current password does not match', async () => {
    const { service, findPasswordCredentialsByUserId, updateUserPasswordHash } =
      createSut();
    const currentHash = await hashPassword('OldPassword123!');
    findPasswordCredentialsByUserId.mockResolvedValue({
      user_id: 101n,
      account_status: 'active',
      user_credentials: {
        password_hash: currentHash,
      },
    });

    await expect(
      service.changePassword(
        {
          userId: '101',
          roleType: 'standard',
          roles: ['standard'],
          sessionId: '11111111-1111-4111-8111-111111111111',
        },
        {
          current_password: 'WrongPassword123!',
          new_password: 'NewPassword456!',
        },
      ),
    ).rejects.toThrowError(DomainError);

    try {
      await service.changePassword(
        {
          userId: '101',
          roleType: 'standard',
          roles: ['standard'],
          sessionId: '11111111-1111-4111-8111-111111111111',
        },
        {
          current_password: 'WrongPassword123!',
          new_password: 'NewPassword456!',
        },
      );
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe('INVALID_CURRENT_PASSWORD');
      expect((error as DomainError).category).toBe('UNAUTHORIZED');
    }

    expect(updateUserPasswordHash).not.toHaveBeenCalled();
  });

  it('throws ACCOUNT_UNAVAILABLE when account is missing or unavailable', async () => {
    const { service, findPasswordCredentialsByUserId, updateUserPasswordHash } =
      createSut();
    findPasswordCredentialsByUserId.mockResolvedValue({
      user_id: 101n,
      account_status: 'suspended',
      user_credentials: {
        password_hash: '$argon2id$dummy',
      },
    });

    try {
      await service.changePassword(
        {
          userId: '101',
          roleType: 'standard',
          roles: ['standard'],
          sessionId: '11111111-1111-4111-8111-111111111111',
        },
        {
          current_password: 'OldPassword123!',
          new_password: 'NewPassword456!',
        },
      );
      expect.unreachable('Expected DomainError to be thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe('ACCOUNT_UNAVAILABLE');
      expect((error as DomainError).category).toBe('FORBIDDEN');
    }

    expect(updateUserPasswordHash).not.toHaveBeenCalled();
  });

  it('throws PASSWORD_LOGIN_UNAVAILABLE when user has no password credentials', async () => {
    const { service, findPasswordCredentialsByUserId, updateUserPasswordHash } =
      createSut();
    findPasswordCredentialsByUserId.mockResolvedValue({
      user_id: 101n,
      account_status: 'incomplete_profile',
      user_credentials: null,
    });

    try {
      await service.changePassword(
        {
          userId: '101',
          roleType: 'standard',
          roles: ['standard'],
          sessionId: '11111111-1111-4111-8111-111111111111',
        },
        {
          current_password: 'OldPassword123!',
          new_password: 'NewPassword456!',
        },
      );
      expect.unreachable('Expected DomainError to be thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe('PASSWORD_LOGIN_UNAVAILABLE');
      expect((error as DomainError).category).toBe('VALIDATION');
    }

    expect(updateUserPasswordHash).not.toHaveBeenCalled();
  });
});
