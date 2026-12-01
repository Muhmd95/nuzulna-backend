import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { ConfigurationService } from '../../../../../platform/configuration/configuration.service.js';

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
