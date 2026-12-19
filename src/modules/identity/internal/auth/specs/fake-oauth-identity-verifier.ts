import { DomainError } from '../../../../../shared/errors/index.js';
import type {
  OAuthIdentityVerifierPort,
  VerifiedOAuthIdentity,
  VerifyGoogleIdTokenInput,
} from '../ports/oauth-identity-verifier.port.js';

interface RegisteredFakeToken {
  readonly identity: VerifiedOAuthIdentity;
  readonly expectedNonce?: string | undefined;
}

/** In-memory fake OAuth verifier for unit and E2E tests (never hits the network). */
export class FakeOAuthIdentityVerifier implements OAuthIdentityVerifierPort {
  private readonly tokens = new Map<string, RegisteredFakeToken>();
  private readonly failures = new Map<string, Error>();

  registerToken(
    idToken: string,
    identity: VerifiedOAuthIdentity,
    expectedNonce?: string,
  ): void {
    this.failures.delete(idToken);
    this.tokens.set(idToken, { identity, expectedNonce });
  }

  setFailure(idToken: string, error: Error): void {
    this.tokens.delete(idToken);
    this.failures.set(idToken, error);
  }

  clear(): void {
    this.tokens.clear();
    this.failures.clear();
  }

  verifyGoogleIdToken(
    input: VerifyGoogleIdTokenInput,
  ): Promise<VerifiedOAuthIdentity> {
    const failure = this.failures.get(input.idToken);
    if (failure) {
      return Promise.reject(failure);
    }

    const entry = this.tokens.get(input.idToken);
    if (!entry) {
      return Promise.reject(
        DomainError.unauthorized(
          'INVALID_PROVIDER_TOKEN',
          'Invalid or expired Google ID token.',
        ),
      );
    }

    if (
      entry.expectedNonce !== undefined &&
      entry.expectedNonce !== input.expectedNonce
    ) {
      return Promise.reject(
        DomainError.unauthorized(
          'INVALID_PROVIDER_TOKEN',
          'Invalid or expired Google ID token.',
        ),
      );
    }

    return Promise.resolve(entry.identity);
  }
}
