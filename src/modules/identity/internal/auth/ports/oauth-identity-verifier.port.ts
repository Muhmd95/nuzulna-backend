import { timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { OAuth2Client, type TokenPayload } from 'google-auth-library';
import { Logger } from 'nestjs-pino';
import { ConfigurationService } from '../../../../../platform/configuration/configuration.service.js';
import { DomainError } from '../../../../../shared/errors/index.js';
import { AuthProvider } from '../domain/identity.enums.js';

export const OAUTH_IDENTITY_VERIFIER = Symbol('OAUTH_IDENTITY_VERIFIER');

export interface VerifyGoogleIdTokenInput {
  readonly idToken: string;
  readonly expectedNonce: string;
}

export interface VerifiedOAuthIdentity {
  readonly provider: typeof AuthProvider.GOOGLE;
  readonly providerAccountId: string;
  readonly email: string;
  readonly emailVerified: true;
  readonly name?: string | undefined;
  readonly picture?: string | undefined;
}

export interface OAuthIdentityVerifierPort {
  verifyGoogleIdToken(
    input: VerifyGoogleIdTokenInput,
  ): Promise<VerifiedOAuthIdentity>;
}

const VALID_GOOGLE_ISSUERS = new Set([
  'https://accounts.google.com',
  'accounts.google.com',
]);

const TRANSIENT_ERROR_CODES = new Set([
  'ENOTFOUND',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'ECONNRESET',
]);

const TRANSIENT_MESSAGE_PATTERN =
  /fetch|network|certificate|jwks|timeout|socket|5\d\d/i;

/**
 * Verifies Google ID tokens using google-auth-library (JWKS signature, audience,
 * issuer, expiration) and enforces verified email and constant-time nonce match.
 */
@Injectable()
export class GoogleOAuthIdentityVerifier implements OAuthIdentityVerifierPort {
  private readonly client = new OAuth2Client();

  constructor(
    @Inject(ConfigurationService)
    private readonly config: ConfigurationService,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  async verifyGoogleIdToken(
    input: VerifyGoogleIdTokenInput,
  ): Promise<VerifiedOAuthIdentity> {
    if (this.config.googleClientIds.length === 0) {
      throw DomainError.notFound(
        'PROVIDER_NOT_SUPPORTED',
        'Google sign-in is not configured.',
      );
    }

    let payload: TokenPayload | undefined;
    try {
      const ticket = await this.client.verifyIdToken({
        idToken: input.idToken,
        audience: this.config.googleClientIds,
      });
      payload = ticket.getPayload();
    } catch (error: unknown) {
      if (isTransientProviderError(error)) {
        const errorName = error instanceof Error ? error.name : 'UnknownError';
        this.logger.warn(
          { provider: AuthProvider.GOOGLE, reason: errorName },
          'Google ID token verification failed due to provider unavailability',
        );
        throw DomainError.serviceUnavailable(
          'PROVIDER_UNAVAILABLE',
          'Google authentication service is temporarily unavailable. Please try again.',
        );
      }

      throw DomainError.unauthorized(
        'INVALID_PROVIDER_TOKEN',
        'Invalid or expired Google ID token.',
      );
    }

    if (!payload) {
      throw DomainError.unauthorized(
        'INVALID_PROVIDER_TOKEN',
        'Invalid or expired Google ID token.',
      );
    }

    if (!VALID_GOOGLE_ISSUERS.has(payload.iss)) {
      throw DomainError.unauthorized(
        'INVALID_PROVIDER_TOKEN',
        'Invalid or expired Google ID token.',
      );
    }

    if (
      typeof payload.sub !== 'string' ||
      payload.sub.length === 0 ||
      payload.sub.length > 128
    ) {
      throw DomainError.unauthorized(
        'INVALID_PROVIDER_TOKEN',
        'Invalid or expired Google ID token.',
      );
    }

    if (
      payload.email_verified !== true ||
      typeof payload.email !== 'string' ||
      payload.email.trim().length === 0
    ) {
      throw DomainError.unauthorized(
        'INVALID_PROVIDER_TOKEN',
        'Invalid or expired Google ID token.',
      );
    }

    if (
      typeof payload.nonce !== 'string' ||
      !constantTimeEquals(payload.nonce, input.expectedNonce)
    ) {
      throw DomainError.unauthorized(
        'INVALID_PROVIDER_TOKEN',
        'Invalid or expired Google ID token.',
      );
    }

    const email = payload.email.trim().toLowerCase();
    const name = payload.name?.trim() || undefined;
    const picture = payload.picture?.trim() || undefined;

    return {
      provider: AuthProvider.GOOGLE,
      providerAccountId: payload.sub,
      email,
      emailVerified: true,
      name,
      picture,
    };
  }
}

function constantTimeEquals(a: string, b: string): boolean {
  const actualBuf = Buffer.from(a, 'utf8');
  const expectedBuf = Buffer.from(b, 'utf8');
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }
  return timingSafeEqual(actualBuf, expectedBuf);
}

function isTransientProviderError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  const withCode = error as Error & { code?: unknown; cause?: unknown };
  if (
    typeof withCode.code === 'string' &&
    TRANSIENT_ERROR_CODES.has(withCode.code)
  ) {
    return true;
  }

  if (withCode.cause instanceof Error) {
    const causeWithCode = withCode.cause as Error & { code?: unknown };
    if (
      typeof causeWithCode.code === 'string' &&
      TRANSIENT_ERROR_CODES.has(causeWithCode.code)
    ) {
      return true;
    }
  }

  return TRANSIENT_MESSAGE_PATTERN.test(error.message);
}
