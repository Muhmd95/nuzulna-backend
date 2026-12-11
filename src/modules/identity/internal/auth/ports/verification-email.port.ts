import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { ConfigurationService } from '../../../../../platform/configuration/configuration.service.js';
import { MailerService } from '../../../../../platform/mailer/mailer.service.js';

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
      return this.devFallback.sendAccountVerificationOtp(payload);
    }

    await this.mailer.sendMail({
      to: payload.email,
      subject: 'Nuzulna — Verify your email address',
      text: `Hi ${payload.userName},\n\nYour Nuzulna verification code is: ${payload.otp}\n\nThis code expires at ${payload.expiresAt.toISOString()}.\n`,
      html: `<p>Hi ${payload.userName},</p><p>Your Nuzulna verification code is: <strong>${payload.otp}</strong></p><p>This code expires at ${payload.expiresAt.toISOString()}.</p>`,
    });
  }

  async sendPasswordResetLink(
    payload: PasswordResetEmailPayload,
  ): Promise<void> {
    if (!this.config.isMailerConfigured) {
      return this.devFallback.sendPasswordResetLink(payload);
    }

    await this.mailer.sendMail({
      to: payload.email,
      subject: 'Nuzulna — Reset your password',
      text: `Hi ${payload.userName},\n\nReset your Nuzulna password using this link:\n${payload.resetUrl}\n\nThis link expires at ${payload.expiresAt.toISOString()}.\n`,
      html: `<p>Hi ${payload.userName},</p><p>Reset your Nuzulna password using this link:</p><p><a href="${payload.resetUrl}">${payload.resetUrl}</a></p><p>This link expires at ${payload.expiresAt.toISOString()}.</p>`,
    });
  }
}
