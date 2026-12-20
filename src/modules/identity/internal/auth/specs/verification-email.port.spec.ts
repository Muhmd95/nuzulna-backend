import type { Logger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import type { ConfigurationService } from '../../../../../platform/configuration/configuration.service.js';
import { NUZULNA_EMAIL_BRAND } from '../../../../../platform/mailer/email-layout.js';
import type { MailerService } from '../../../../../platform/mailer/mailer.service.js';
import { SmtpVerificationEmailAdapter } from '../ports/verification-email.port.js';

function createSut(overrides: {
  readonly isMailerConfigured: boolean;
  readonly isDevelopment: boolean;
  readonly isProduction: boolean;
  readonly frontendUrl?: string;
}) {
  const sendMail = vi.fn().mockResolvedValue(undefined);
  const mailer = { sendMail } as unknown as MailerService;
  const config = {
    frontendUrl: 'https://nuzulna.vercel.app',
    ...overrides,
  } as unknown as ConfigurationService;
  const log = vi.fn();
  const logger = { log } as unknown as Logger;

  const adapter = new SmtpVerificationEmailAdapter(mailer, config, logger);
  return { adapter, sendMail, log };
}

describe('SmtpVerificationEmailAdapter', () => {
  const expiresAt = new Date('2026-12-18T12:00:00.000Z');

  it('dispatches branded verification OTP and password reset emails with inline logos when configured', async () => {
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

    const otpCall = sendMail.mock.calls[0]?.[0] as {
      readonly to: string;
      readonly subject: string;
      readonly text: string;
      readonly html: string;
      readonly attachments: readonly {
        readonly filename: string;
        readonly cid: string;
        readonly contentDisposition: string;
      }[];
    };
    expect(otpCall.to).toBe('mohamed@example.com');
    expect(otpCall.subject).toBe('Nuzulna — Verify your email address');
    expect(otpCall.text).toContain('482910');
    expect(otpCall.text).toContain('Dec 18, 2026 at 12:00 UTC');
    expect(otpCall.html).toContain('Hi mohamed&lt;95&gt;,');
    expect(otpCall.html).not.toContain('mohamed<95>');
    expect(otpCall.html).toContain('482910');
    expect(otpCall.html).toContain(NUZULNA_EMAIL_BRAND.forestPrimary);
    expect(otpCall.html).toContain(NUZULNA_EMAIL_BRAND.canvasBg);
    expect(otpCall.html).toContain(`cid:${NUZULNA_EMAIL_BRAND.logoLightCid}`);
    expect(otpCall.html).toContain(`cid:${NUZULNA_EMAIL_BRAND.logoDarkCid}`);
    expect(otpCall.attachments).toEqual([
      expect.objectContaining({
        filename: 'logo-light.png',
        cid: NUZULNA_EMAIL_BRAND.logoLightCid,
        contentDisposition: 'inline',
      }),
      expect.objectContaining({
        filename: 'logo.png',
        cid: NUZULNA_EMAIL_BRAND.logoDarkCid,
        contentDisposition: 'inline',
      }),
    ]);

    await adapter.sendPasswordResetLink({
      userId: '101',
      email: 'mohamed@example.com',
      userName: 'mohamed95',
      resetUrl: 'https://nuzulna.app/reset-password?token=abc&next=home',
      expiresAt,
    });

    const resetCall = sendMail.mock.calls[1]?.[0] as {
      readonly to: string;
      readonly subject: string;
      readonly text: string;
      readonly html: string;
      readonly attachments: readonly {
        readonly filename: string;
        readonly cid: string;
        readonly contentDisposition: string;
      }[];
    };
    expect(resetCall.to).toBe('mohamed@example.com');
    expect(resetCall.subject).toBe('Nuzulna — Reset your password');
    expect(resetCall.text).toContain(
      'https://nuzulna.app/reset-password?token=abc&next=home',
    );
    expect(resetCall.text).toContain('Dec 18, 2026 at 12:00 UTC');
    expect(resetCall.html).toContain(
      'href="https://nuzulna.app/reset-password?token=abc&amp;next=home"',
    );
    expect(resetCall.html).toContain('Reset password');
    expect(resetCall.html).toContain(`cid:${NUZULNA_EMAIL_BRAND.logoLightCid}`);
    expect(resetCall.html).toContain(`cid:${NUZULNA_EMAIL_BRAND.logoDarkCid}`);
    expect(resetCall.attachments).toHaveLength(2);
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
