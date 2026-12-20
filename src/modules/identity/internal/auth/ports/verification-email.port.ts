import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { ConfigurationService } from '../../../../../platform/configuration/configuration.service.js';
import {
  formatEmailExpiry,
  renderGreeting,
  renderNuzulnaEmail,
  renderOtpCodeCard,
  renderParagraph,
  renderPrimaryCtaBlock,
  renderSecurityNotice,
} from '../../../../../platform/mailer/email-layout.js';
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

    const expiryText = formatEmailExpiry(payload.expiresAt);
    const rendered = renderNuzulnaEmail({
      preheader: `Your Nuzulna verification code is ${payload.otp}. It expires ${expiryText}.`,
      badge: 'Verification',
      eyebrow: 'A home that feels like yours',
      headingPrefix: 'Ahlan! Confirm your',
      headingAccent: 'email address',
      subtitle:
        'One quick step before you unlock inspected homes and rooms across Egypt.',
      bodyHtml: [
        renderGreeting(payload.userName),
        renderParagraph(
          'Enter the verification code below in the Nuzulna app or website to confirm your email address and activate your account.',
        ),
        renderOtpCodeCard({
          code: payload.otp,
          expiresAt: payload.expiresAt,
        }),
        renderSecurityNotice(
          'Never share this code with anyone — our team will never ask for it. If you did not create a Nuzulna account, you can safely ignore this email.',
        ),
      ].join('\n'),
      frontendUrl: this.config.frontendUrl,
    });

    await this.mailer.sendMail({
      to: payload.email,
      subject: 'Nuzulna — Verify your email address',
      text: `Hi ${payload.userName},\n\nYour Nuzulna verification code is: ${payload.otp}\n\nThis code expires ${expiryText}.\n\nNever share this code with anyone. If you did not create a Nuzulna account, you can safely ignore this email.\n`,
      html: rendered.html,
      attachments: rendered.attachments,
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

    const expiryText = formatEmailExpiry(payload.expiresAt);
    const rendered = renderNuzulnaEmail({
      preheader: `Reset your Nuzulna password. This link expires ${expiryText}.`,
      badge: 'Security',
      eyebrow: 'Account recovery',
      headingPrefix: 'Reset your',
      headingAccent: 'Nuzulna password',
      subtitle: 'We received a request to set a new password for your account.',
      bodyHtml: [
        renderGreeting(payload.userName),
        renderParagraph(
          'Click the button below to choose a new password for your Nuzulna account. For your security, this link can only be used once.',
        ),
        renderPrimaryCtaBlock({
          label: 'Reset password',
          href: payload.resetUrl,
          expiresAt: payload.expiresAt,
        }),
        renderSecurityNotice(
          'If you did not request a password reset, no action is needed — your current password remains unchanged.',
        ),
      ].join('\n'),
      frontendUrl: this.config.frontendUrl,
    });

    await this.mailer.sendMail({
      to: payload.email,
      subject: 'Nuzulna — Reset your password',
      text: `Hi ${payload.userName},\n\nReset your Nuzulna password using this link:\n${payload.resetUrl}\n\nThis link expires ${expiryText}.\n\nIf you did not request a password reset, you can safely ignore this email.\n`,
      html: rendered.html,
      attachments: rendered.attachments,
    });
  }
}
