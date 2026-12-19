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
import { AuthProvider } from '../domain/identity.enums.js';
import {
  issueOAuthSignupTicket,
  verifyOAuthNonce,
  verifyOAuthSignupTicket,
} from '../domain/oauth-tokens.js';
import type { VerificationEmailPort } from '../ports/verification-email.port.js';
import { FakeOAuthIdentityVerifier } from './fake-oauth-identity-verifier.js';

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
    const resolveGoogleOAuthIdentity = vi.fn();
    const createOAuthUser = vi.fn();
    const findLinkedOAuthAccounts = vi.fn();
    const linkOAuthAccount = vi.fn();
    const unlinkOAuthAccount = vi.fn();
    const purgeStalePendingUsers = vi.fn();
    const createUserSession = vi.fn().mockResolvedValue(undefined);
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
      resolveGoogleOAuthIdentity,
      createOAuthUser,
      findLinkedOAuthAccounts,
      linkOAuthAccount,
      unlinkOAuthAccount,
      purgeStalePendingUsers,
      createUserSession,
    } as unknown as AuthenticationRepository;

    const oauthTicketSecret =
      'test-oauth-ticket-secret-at-least-32-characters-long';
    const cronSecret = 'test-cron-secret-value-12345';
    const config = {
      verificationOtpTtlMinutes: 15,
      sessionTtlDays: 30,
      oauthTicketSecret,
      oauthTicketTtlMinutes: 10,
      pendingAccountTtlDays: 7,
      cronSecret,
      isProduction: false,
    } as ConfigurationService;

    const tracing = new TracingService();
    const withSpanSpy = vi.spyOn(tracing, 'withSpan');
    const setAttributesSpy = vi.spyOn(tracing, 'setAttributes');

    const logSpy = vi.fn();
    const warnSpy = vi.fn();
    const logger = { log: logSpy, warn: warnSpy } as unknown as Logger;

    const sendOtpSpy = vi.fn().mockResolvedValue(undefined);
    const sendResetLinkSpy = vi.fn().mockResolvedValue(undefined);
    const verificationEmail: VerificationEmailPort = {
      sendAccountVerificationOtp: sendOtpSpy,
      sendPasswordResetLink: sendResetLinkSpy,
    };

    const oauthVerifier = new FakeOAuthIdentityVerifier();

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
      oauthVerifier,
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
      resolveGoogleOAuthIdentity,
      createOAuthUser,
      findLinkedOAuthAccounts,
      linkOAuthAccount,
      unlinkOAuthAccount,
      purgeStalePendingUsers,
      createUserSession,
      oauthVerifier,
      oauthTicketSecret,
      cronSecret,
      config,
      signAsync,
      withSpanSpy,
      setAttributesSpy,
      logSpy,
      warnSpy,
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

  describe('Google OAuth', () => {
    it('issues a valid signed nonce JWT', () => {
      const { service, oauthTicketSecret } = createSut();
      const issued = service.issueOAuthNonce();

      expect(issued.nonce).toBeTypeOf('string');
      expect(Date.parse(issued.expires_at)).toBeGreaterThan(Date.now());
      expect(
        verifyOAuthNonce(issued.nonce, oauthTicketSecret).jti,
      ).toBeTruthy();
    });

    it('rejects an invalid nonce before calling the OAuth verifier', async () => {
      const { service, oauthVerifier, resolveGoogleOAuthIdentity } =
        createSut();
      const verifySpy = vi.spyOn(oauthVerifier, 'verifyGoogleIdToken');

      await expect(
        service.signInWithGoogle({
          id_token: 'some-token',
          nonce: 'not-a-valid-nonce',
        }),
      ).rejects.toMatchObject({
        code: 'INVALID_PROVIDER_TOKEN',
        category: 'UNAUTHORIZED',
      });

      expect(verifySpy).not.toHaveBeenCalled();
      expect(resolveGoogleOAuthIdentity).not.toHaveBeenCalled();
    });

    it('authenticates a returning Google user and issues a session', async () => {
      const {
        service,
        oauthVerifier,
        resolveGoogleOAuthIdentity,
        createUserSession,
        logSpy,
      } = createSut();
      const { nonce } = service.issueOAuthNonce();
      oauthVerifier.registerToken(
        'valid-google-id-token',
        {
          provider: AuthProvider.GOOGLE,
          providerAccountId: 'google-sub-1',
          email: 'alice@example.com',
          emailVerified: true,
        },
        nonce,
      );
      resolveGoogleOAuthIdentity.mockResolvedValue({
        outcome: 'authenticated',
        linked: false,
        user: {
          user_id: 42n,
          user_name: 'alice',
          email: 'alice@example.com',
          role_type: 'standard',
          account_status: 'active',
        },
      });

      const result = await service.signInWithGoogle(
        { id_token: 'valid-google-id-token', nonce },
        { userAgent: 'vitest', ipAddress: '127.0.0.1' },
      );

      expect(result.session).toBeDefined();
      expect(result.response.status).toBe('authenticated');
      if (result.response.status === 'authenticated') {
        expect(result.response.access_token).toBe('signed-jwt-token');
        expect(result.response.user.user_id).toBe('42');
      }
      expect(createUserSession).toHaveBeenCalledTimes(1);
      expect(logSpy).toHaveBeenCalledWith(
        { provider: 'google', userId: '42', outcome: 'login' },
        'User authenticated with Google OAuth',
      );
    });

    it('authenticates an auto-linked user and logs auto_linked_login', async () => {
      const { service, oauthVerifier, resolveGoogleOAuthIdentity, logSpy } =
        createSut();
      const { nonce } = service.issueOAuthNonce();
      oauthVerifier.registerToken(
        'auto-link-token',
        {
          provider: AuthProvider.GOOGLE,
          providerAccountId: 'google-sub-2',
          email: 'linked@example.com',
          emailVerified: true,
        },
        nonce,
      );
      resolveGoogleOAuthIdentity.mockResolvedValue({
        outcome: 'authenticated',
        linked: true,
        user: {
          user_id: 77n,
          user_name: 'linked_user',
          email: 'linked@example.com',
          role_type: 'standard',
          account_status: 'active',
        },
      });

      const result = await service.signInWithGoogle({
        id_token: 'auto-link-token',
        nonce,
      });

      expect(result.response.status).toBe('authenticated');
      expect(result.session).toBeDefined();
      expect(logSpy).toHaveBeenCalledWith(
        { provider: 'google', userId: '77', outcome: 'auto_linked_login' },
        'User authenticated with Google OAuth',
      );
    });

    it('returns signup_required with a valid ticket for a new Google user', async () => {
      const {
        service,
        oauthVerifier,
        resolveGoogleOAuthIdentity,
        oauthTicketSecret,
        warnSpy,
      } = createSut();
      const { nonce } = service.issueOAuthNonce();
      oauthVerifier.registerToken(
        'new-user-token',
        {
          provider: AuthProvider.GOOGLE,
          providerAccountId: 'google-sub-new',
          email: 'new@example.com',
          emailVerified: true,
          name: 'New User',
          picture: 'https://lh3.googleusercontent.com/new.png',
        },
        nonce,
      );
      resolveGoogleOAuthIdentity.mockResolvedValue({
        outcome: 'signup_required',
      });

      const result = await service.signInWithGoogle({
        id_token: 'new-user-token',
        nonce,
      });

      expect(result.session).toBeUndefined();
      expect(result.response.status).toBe('signup_required');
      if (result.response.status === 'signup_required') {
        expect(result.response.prefill).toEqual({
          email: 'new@example.com',
          name: 'New User',
          picture: 'https://lh3.googleusercontent.com/new.png',
        });
        expect(
          verifyOAuthSignupTicket(
            result.response.signup_ticket,
            oauthTicketSecret,
          ),
        ).toEqual({
          provider: 'google',
          sub: 'google-sub-new',
          email: 'new@example.com',
          name: 'New User',
          picture: 'https://lh3.googleusercontent.com/new.png',
        });
      }
      expect(warnSpy).not.toHaveBeenCalled();
    });

    it('logs a warning without leaking secrets when a pending squatter account is purged', async () => {
      const { service, oauthVerifier, resolveGoogleOAuthIdentity, warnSpy } =
        createSut();
      const { nonce } = service.issueOAuthNonce();
      oauthVerifier.registerToken(
        'secret-id-token',
        {
          provider: AuthProvider.GOOGLE,
          providerAccountId: 'google-sub-victim',
          email: 'victim@example.com',
          emailVerified: true,
        },
        nonce,
      );
      resolveGoogleOAuthIdentity.mockResolvedValue({
        outcome: 'signup_required',
        purgedUserId: 999n,
      });

      const result = await service.signInWithGoogle({
        id_token: 'secret-id-token',
        nonce,
      });

      expect(result.response.status).toBe('signup_required');
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalledWith(
        {
          provider: 'google',
          purgedUserId: '999',
          outcome: 'purged_squatter',
        },
        'Purged unverified pending account during verified Google sign-in',
      );
      const warnPayload = JSON.stringify(warnSpy.mock.calls[0]);
      expect(warnPayload).not.toContain('secret-id-token');
      expect(warnPayload).not.toContain(nonce);
      if (result.response.status === 'signup_required') {
        expect(warnPayload).not.toContain(result.response.signup_ticket);
      }
    });

    it('completes OAuth signup for a standard user with Google name/picture and logs safely', async () => {
      const {
        service,
        createOAuthUser,
        createUserSession,
        oauthTicketSecret,
        logSpy,
      } = createSut();
      const { ticket } = issueOAuthSignupTicket(
        {
          provider: 'google',
          sub: 'google-sub-complete',
          email: 'alice@gmail.com',
          name: 'Alice Smith',
          picture: 'https://lh3.googleusercontent.com/alice.png',
        },
        oauthTicketSecret,
        10,
      );
      createOAuthUser.mockResolvedValue({
        user_id: 202n,
        user_name: 'alice_oauth',
        email: 'alice@gmail.com',
        role_type: 'standard',
        account_status: 'active',
      });

      const result = await service.completeOAuthSignup(
        {
          signup_ticket: ticket,
          user_name: 'alice_oauth',
          national_id: '29901011234567',
          role: 'standard',
        },
        { userAgent: 'vitest', ipAddress: '127.0.0.1' },
      );

      expect(createOAuthUser).toHaveBeenCalledWith(
        expect.objectContaining({
          userName: 'alice_oauth',
          nationalId: '29901011234567',
          email: 'alice@gmail.com',
          roleType: 'standard',
          provider: 'google',
          providerAccountId: 'google-sub-complete',
          displayName: 'Alice Smith',
          profilePictureUrl: 'https://lh3.googleusercontent.com/alice.png',
          landlord: undefined,
        }),
      );
      expect(createUserSession).toHaveBeenCalledTimes(1);
      expect(result.response).toMatchObject({
        status: 'authenticated',
        access_token: 'signed-jwt-token',
        user: {
          user_id: '202',
          user_name: 'alice_oauth',
          email: 'alice@gmail.com',
          role_type: 'standard',
          account_status: 'active',
        },
      });

      const logPayload = JSON.stringify(logSpy.mock.calls);
      expect(logPayload).not.toContain(ticket);
      expect(logPayload).not.toContain('29901011234567');
    });

    it('completes OAuth signup for a landlord user and falls back displayName to user_name', async () => {
      const { service, createOAuthUser, oauthTicketSecret } = createSut();
      const { ticket } = issueOAuthSignupTicket(
        {
          provider: 'google',
          sub: 'google-sub-landlord',
          email: 'owner@gmail.com',
        },
        oauthTicketSecret,
        10,
      );
      createOAuthUser.mockResolvedValue({
        user_id: 303n,
        user_name: 'owner_oauth',
        email: 'owner@gmail.com',
        role_type: 'landlord',
        account_status: 'active',
      });

      const result = await service.completeOAuthSignup({
        signup_ticket: ticket,
        user_name: 'owner_oauth',
        national_id: '29901011234567',
        role: 'landlord',
        owner_type: 'agency',
        business_name: 'Cairo Homes',
        business_phone: '01012345678',
      });

      expect(createOAuthUser).toHaveBeenCalledWith(
        expect.objectContaining({
          roleType: 'landlord',
          displayName: 'owner_oauth',
          landlord: {
            ownerType: 'agency',
            businessName: 'Cairo Homes',
            businessPhone: '01012345678',
            registrationNo: undefined,
            about: undefined,
          },
        }),
      );
      expect(result.response.user.role_type).toBe('landlord');
    });

    it('Case 10: rejects tampered or expired signup ticket without calling repository', async () => {
      const { service, createOAuthUser } = createSut();

      await expect(
        service.completeOAuthSignup({
          signup_ticket: 'tampered.ticket.value',
          user_name: 'alice_oauth',
          national_id: '29901011234567',
          role: 'standard',
        }),
      ).rejects.toMatchObject({
        code: 'INVALID_OR_EXPIRED_OAUTH_TICKET',
        category: 'UNAUTHORIZED',
      });

      expect(createOAuthUser).not.toHaveBeenCalled();
    });

    it('lists linked OAuth accounts for the authenticated user', async () => {
      const { service, findLinkedOAuthAccounts } = createSut();
      const linkedAt = new Date('2026-12-10T10:00:00.000Z');
      const lastUsedAt = new Date('2026-12-19T12:00:00.000Z');
      findLinkedOAuthAccounts.mockResolvedValue([
        {
          provider: 'google',
          provider_email: 'alice@gmail.com',
          created_at: linkedAt,
          last_used_at: lastUsedAt,
        },
      ]);

      const result = await service.listLinkedOAuthAccounts({
        userId: '101',
        sessionId: '11111111-1111-4111-8111-111111111111',
        roleType: 'standard',
        roles: ['standard'],
      });

      expect(result).toEqual({
        accounts: [
          {
            provider: 'google',
            provider_email: 'alice@gmail.com',
            linked_at: linkedAt.toISOString(),
            last_used_at: lastUsedAt.toISOString(),
          },
        ],
      });
    });

    it('Case 19: rejects linkGoogleAccount when authTime is missing or stale (>10m)', async () => {
      const { service, oauthVerifier, linkOAuthAccount } = createSut();
      const { nonce } = service.issueOAuthNonce();
      const verifySpy = vi.spyOn(oauthVerifier, 'verifyGoogleIdToken');

      for (const authTime of [
        undefined,
        Math.floor(Date.now() / 1000) - 11 * 60,
      ]) {
        await expect(
          service.linkGoogleAccount(
            {
              userId: '101',
              sessionId: '11111111-1111-4111-8111-111111111111',
              roleType: 'standard',
              roles: ['standard'],
              authTime,
            },
            { id_token: 'tok', nonce },
          ),
        ).rejects.toMatchObject({
          code: 'REAUTH_REQUIRED',
          category: 'FORBIDDEN',
        });
      }

      expect(verifySpy).not.toHaveBeenCalled();
      expect(linkOAuthAccount).not.toHaveBeenCalled();
    });

    it('links a Google account when authTime is recent and returns updated list', async () => {
      const { service, oauthVerifier, linkOAuthAccount } = createSut();
      const { nonce } = service.issueOAuthNonce();
      const linkedAt = new Date('2026-12-19T22:40:00.000Z');
      oauthVerifier.registerToken(
        'link-id-token',
        {
          provider: AuthProvider.GOOGLE,
          providerAccountId: 'google-sub-link',
          email: 'personal@gmail.com',
          emailVerified: true,
        },
        nonce,
      );
      linkOAuthAccount.mockResolvedValue([
        {
          provider: 'google',
          provider_email: 'personal@gmail.com',
          created_at: linkedAt,
          last_used_at: null,
        },
      ]);

      const result = await service.linkGoogleAccount(
        {
          userId: '101',
          sessionId: '11111111-1111-4111-8111-111111111111',
          roleType: 'standard',
          roles: ['standard'],
          authTime: Math.floor(Date.now() / 1000),
        },
        { id_token: 'link-id-token', nonce },
      );

      expect(linkOAuthAccount).toHaveBeenCalledWith({
        userId: 101n,
        provider: AuthProvider.GOOGLE,
        providerAccountId: 'google-sub-link',
        providerEmail: 'personal@gmail.com',
      });
      expect(result).toEqual({
        accounts: [
          {
            provider: 'google',
            provider_email: 'personal@gmail.com',
            linked_at: linkedAt.toISOString(),
            last_used_at: null,
          },
        ],
      });
    });

    it('unlinks the Google account for the authenticated user', async () => {
      const { service, unlinkOAuthAccount } = createSut();
      unlinkOAuthAccount.mockResolvedValue(undefined);

      await expect(
        service.unlinkGoogleAccount({
          userId: '101',
          sessionId: '11111111-1111-4111-8111-111111111111',
          roleType: 'standard',
          roles: ['standard'],
        }),
      ).resolves.toBeUndefined();

      expect(unlinkOAuthAccount).toHaveBeenCalledWith({
        userId: 101n,
        provider: AuthProvider.GOOGLE,
      });
    });

    it('T8: purges stale pending_verification accounts using configured TTL cutoff and logs when deletedCount > 0', async () => {
      const { service, purgeStalePendingUsers, logSpy } = createSut();
      const now = new Date('2026-12-19T03:00:00.000Z');
      const expectedCutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

      purgeStalePendingUsers.mockResolvedValueOnce(3);
      await expect(service.purgeStalePendingAccounts(now)).resolves.toBe(3);
      expect(purgeStalePendingUsers).toHaveBeenCalledWith(expectedCutoff);
      expect(logSpy).toHaveBeenCalledWith(
        {
          deletedCount: 3,
          cutoff: expectedCutoff.toISOString(),
          ttlDays: 7,
        },
        'Purged stale pending_verification accounts',
      );

      logSpy.mockClear();
      purgeStalePendingUsers.mockResolvedValueOnce(0);
      await expect(service.purgeStalePendingAccounts(now)).resolves.toBe(0);
      expect(logSpy).not.toHaveBeenCalled();
    });

    it('runPurgePendingUsersCron validates CRON_SECRET bearer token and returns deleted_count', async () => {
      const { service, config, cronSecret, purgeStalePendingUsers } =
        createSut();

      await expect(
        service.runPurgePendingUsersCron(undefined),
      ).rejects.toMatchObject({
        code: 'INVALID_CRON_SECRET',
        category: 'UNAUTHORIZED',
      });
      await expect(
        service.runPurgePendingUsersCron('Bearer wrong-secret-value'),
      ).rejects.toMatchObject({
        code: 'INVALID_CRON_SECRET',
        category: 'UNAUTHORIZED',
      });

      Object.assign(config, { cronSecret: undefined });
      await expect(
        service.runPurgePendingUsersCron(`Bearer ${cronSecret}`),
      ).rejects.toMatchObject({
        code: 'INVALID_CRON_SECRET',
        category: 'UNAUTHORIZED',
      });

      Object.assign(config, { cronSecret });
      purgeStalePendingUsers.mockResolvedValueOnce(4);
      await expect(
        service.runPurgePendingUsersCron(`Bearer ${cronSecret}`),
      ).resolves.toEqual({ deleted_count: 4 });
    });
  });
});
