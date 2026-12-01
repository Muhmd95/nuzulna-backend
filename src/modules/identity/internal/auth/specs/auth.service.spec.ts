import { describe, expect, it, vi } from 'vitest';
import type { JwtService } from '@nestjs/jwt';
import type { Logger } from 'nestjs-pino';
import type { ConfigurationService } from '../../../../../platform/configuration/configuration.service.js';
import { TracingService } from '../../../../../platform/telemetry/tracing.service.js';
import { DomainError } from '../../../../../shared/errors/index.js';
import type { AuthenticationRepository } from '../auth.repository.js';
import { AuthenticationService } from '../auth.service.js';
import { hashSha256Hex, verifyPassword } from '../domain/auth-crypto.js';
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
    const rotateUserSession = vi.fn();
    const revokeUserSession = vi.fn();
    const resetPasswordWithToken = vi.fn();
    const repository = {
      createRegisteredUser,
      rotateUserSession,
      revokeUserSession,
      resetPasswordWithToken,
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
      rotateUserSession,
      revokeUserSession,
      resetPasswordWithToken,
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
        password: 'Password123!',
      }),
    ).rejects.toMatchObject({
      code: 'EMAIL_ALREADY_EXISTS',
      category: 'CONFLICT',
    });

    expect(sendOtpSpy).not.toHaveBeenCalled();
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
});
