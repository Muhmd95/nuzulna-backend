import { describe, expect, it, vi } from 'vitest';
import type { JwtService } from '@nestjs/jwt';
import type { Logger } from 'nestjs-pino';
import type { ConfigurationService } from '../../../../../platform/configuration/configuration.service.js';
import { TracingService } from '../../../../../platform/telemetry/tracing.service.js';
import { DomainError } from '../../../../../shared/errors/index.js';
import type { AuthenticationRepository } from '../authentication.repository.js';
import { AuthenticationService } from '../authentication.service.js';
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
    const repository = {
      createRegisteredUser,
    } as unknown as AuthenticationRepository;

    const config = {
      verificationOtpTtlMinutes: 15,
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

    const jwtService = {
      signAsync: vi.fn(),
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
});
