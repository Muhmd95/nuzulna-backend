import type { Logger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import type { ConfigurationService } from '../../../../../platform/configuration/configuration.service.js';
import type { MailerService } from '../../../../../platform/mailer/mailer.service.js';
import { SmtpVerificationEmailAdapter } from '../ports/verification-email.port.js';

function createSut(overrides: {
  readonly isMailerConfigured: boolean;
  readonly isDevelopment: boolean;
  readonly isProduction: boolean;
}) {
  const sendMail = vi.fn().mockResolvedValue(undefined);
  const mailer = { sendMail } as unknown as MailerService;
  const config = overrides as unknown as ConfigurationService;
  const log = vi.fn();
  const logger = { log } as unknown as Logger;

  const adapter = new SmtpVerificationEmailAdapter(mailer, config, logger);
  return { adapter, sendMail, log };
}

describe('SmtpVerificationEmailAdapter', () => {
  const expiresAt = new Date('2026-12-18T12:00:00.000Z');

  it('dispatches verification OTP and password reset emails via MailerService when configured', async () => {
    const { adapter, sendMail } = createSut({
      isMailerConfigured: true,
      isDevelopment: false,
      isProduction: true,
    });

    await adapter.sendAccountVerificationOtp({
      userId: '101',
      email: 'mohamed@example.com',
      userName: 'mohamed<95>',
      otp: '482910',
      expiresAt,
    });

    expect(sendMail).toHaveBeenCalledWith({
      to: 'mohamed@example.com',
      subject: 'Nuzulna — Verify your email address',
      text: expect.stringContaining('482910'),
      html: '<p>Hi mohamed&lt;95&gt;,</p><p>Your Nuzulna verification code is: <strong>482910</strong></p><p>This code expires at 2026-12-18T12:00:00.000Z.</p>',
    });

    await adapter.sendPasswordResetLink({
      userId: '101',
      email: 'mohamed@example.com',
      userName: 'mohamed95',
      resetUrl: 'https://nuzulna.app/reset-password?token=abc&next=home',
      expiresAt,
    });

    expect(sendMail).toHaveBeenCalledWith({
      to: 'mohamed@example.com',
      subject: 'Nuzulna — Reset your password',
      text: expect.stringContaining(
        'https://nuzulna.app/reset-password?token=abc&next=home',
      ),
      html: expect.stringContaining(
        'href="https://nuzulna.app/reset-password?token=abc&amp;next=home"',
      ),
    });
  });

  it('falls back to dev logging in development when MAIL_HOST is unset', async () => {
    const { adapter, sendMail, log } = createSut({
      isMailerConfigured: false,
      isDevelopment: true,
      isProduction: false,
    });

    await adapter.sendAccountVerificationOtp({
      userId: '101',
      email: 'mohamed@example.com',
      userName: 'mohamed95',
      otp: '482910',
      expiresAt,
    });

    expect(sendMail).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: '101',
        otp: '482910',
      }),
      '[DEV ONLY] Account verification OTP generated',
    );
  });

  it('throws MAILER_NOT_CONFIGURED in production when MAIL_HOST is unset', async () => {
    const { adapter, sendMail } = createSut({
      isMailerConfigured: false,
      isDevelopment: false,
      isProduction: true,
    });

    await expect(
      adapter.sendAccountVerificationOtp({
        userId: '101',
        email: 'mohamed@example.com',
        userName: 'mohamed95',
        otp: '482910',
        expiresAt,
      }),
    ).rejects.toMatchObject({
      code: 'MAILER_NOT_CONFIGURED',
      category: 'INTERNAL',
    });

    await expect(
      adapter.sendPasswordResetLink({
        userId: '101',
        email: 'mohamed@example.com',
        userName: 'mohamed95',
        resetUrl: 'https://nuzulna.app/reset-password?token=abc',
        expiresAt,
      }),
    ).rejects.toMatchObject({
      code: 'MAILER_NOT_CONFIGURED',
      category: 'INTERNAL',
    });

    expect(sendMail).not.toHaveBeenCalled();
  });
});
