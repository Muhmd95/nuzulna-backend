import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { ConfigurationService } from '../../../../../platform/configuration/configuration.service.js';
import { MailerService } from '../../../../../platform/mailer/mailer.service.js';
import { DomainError } from '../../../../../shared/errors/index.js';

export const VERIFICATION_EMAIL_PORT = Symbol('VERIFICATION_EMAIL_PORT');

export interface VerificationEmailPayload {
  readonly userId: string;
  readonly email: string;
  readonly userName: string;
  readonly otp: string;
  readonly expiresAt: Date;
}

export interface PasswordResetEmailPayload {
  readonly userId: string;
  readonly email: string;
  readonly userName: string;
  readonly resetUrl: string;
  readonly expiresAt: Date;
}

export interface VerificationEmailPort {
  sendAccountVerificationOtp(payload: VerificationEmailPayload): Promise<void>;
  sendPasswordResetLink(payload: PasswordResetEmailPayload): Promise<void>;
}

/**
 * Development email-delivery adapter.
 * Logs the generated OTP or reset link only when NODE_ENV === 'development' so local
 * registration/verification/reset flows can be tested without an SMTP provider.
 */
@Injectable()
export class DevVerificationEmailAdapter implements VerificationEmailPort {
  constructor(
    @Inject(ConfigurationService)
    private readonly config: ConfigurationService,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  sendAccountVerificationOtp(payload: VerificationEmailPayload): Promise<void> {
    if (this.config.isDevelopment) {
      this.logger.log(
        {
          userId: payload.userId,
          email: payload.email,
          otp: payload.otp,
          expiresAt: payload.expiresAt.toISOString(),
        },
        '[DEV ONLY] Account verification OTP generated',
      );
      return Promise.resolve();
    }

    this.logger.log(
      {
        userId: payload.userId,
        purpose: 'account_email',
        expiresAt: payload.expiresAt.toISOString(),
      },
      'Verification email dispatch queued without external mail provider',
    );
    return Promise.resolve();
  }

  sendPasswordResetLink(payload: PasswordResetEmailPayload): Promise<void> {
    if (this.config.isDevelopment) {
      this.logger.log(
        {
          userId: payload.userId,
          email: payload.email,
          resetUrl: payload.resetUrl,
          expiresAt: payload.expiresAt.toISOString(),
        },
        '[DEV ONLY] Password reset link generated',
      );
      return Promise.resolve();
    }

    this.logger.log(
      {
        userId: payload.userId,
        purpose: 'password_reset',
        expiresAt: payload.expiresAt.toISOString(),
      },
      'Password reset email dispatch queued without external mail provider',
    );
    return Promise.resolve();
  }
}

/**
 * SMTP email-delivery adapter backed by MailerService.
 * Falls back to DevVerificationEmailAdapter when MAIL_HOST is not configured.
 */
@Injectable()
export class SmtpVerificationEmailAdapter implements VerificationEmailPort {
  private readonly devFallback: DevVerificationEmailAdapter;

  constructor(
    @Inject(MailerService)
    private readonly mailer: MailerService,
    @Inject(ConfigurationService)
    private readonly config: ConfigurationService,
    @Inject(Logger)
    logger: Logger,
  ) {
    this.devFallback = new DevVerificationEmailAdapter(config, logger);
  }

  async sendAccountVerificationOtp(
    payload: VerificationEmailPayload,
  ): Promise<void> {
    if (!this.config.isMailerConfigured) {
      if (this.config.isProduction) {
        throw DomainError.internal(
          'MAILER_NOT_CONFIGURED',
          'SMTP mailer is not configured.',
        );
      }
      return this.devFallback.sendAccountVerificationOtp(payload);
    }

    const safeUserName = escapeHtml(payload.userName);
    const safeOtp = escapeHtml(payload.otp);
    const expiresIso = payload.expiresAt.toISOString();

    await this.mailer.sendMail({
      to: payload.email,
      subject: 'Nuzulna — Verify your email address',
      text: `Hi ${payload.userName},\n\nYour Nuzulna verification code is: ${payload.otp}\n\nThis code expires at ${expiresIso}.\n`,
      html: `<p>Hi ${safeUserName},</p><p>Your Nuzulna verification code is: <strong>${safeOtp}</strong></p><p>This code expires at ${expiresIso}.</p>`,
    });
  }

  async sendPasswordResetLink(
    payload: PasswordResetEmailPayload,
  ): Promise<void> {
    if (!this.config.isMailerConfigured) {
      if (this.config.isProduction) {
        throw DomainError.internal(
          'MAILER_NOT_CONFIGURED',
          'SMTP mailer is not configured.',
        );
      }
      return this.devFallback.sendPasswordResetLink(payload);
    }

    const safeUserName = escapeHtml(payload.userName);
    const safeResetUrl = escapeHtml(payload.resetUrl);
    const expiresIso = payload.expiresAt.toISOString();

    await this.mailer.sendMail({
      to: payload.email,
      subject: 'Nuzulna — Reset your password',
      text: `Hi ${payload.userName},\n\nReset your Nuzulna password using this link:\n${payload.resetUrl}\n\nThis link expires at ${expiresIso}.\n`,
      html: `<p>Hi ${safeUserName},</p><p>Reset your Nuzulna password using this link:</p><p><a href="${safeResetUrl}">${safeResetUrl}</a></p><p>This link expires at ${expiresIso}.</p>`,
    });
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
