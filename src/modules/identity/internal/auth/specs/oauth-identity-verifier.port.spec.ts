import {
  LoginTicket,
  OAuth2Client,
  type TokenPayload,
} from 'google-auth-library';
import type { Logger } from 'nestjs-pino';
import type { ConfigurationService } from '../../../../../platform/configuration/configuration.service.js';
import { DomainError } from '../../../../../shared/errors/index.js';
import { AuthProvider } from '../domain/identity.enums.js';
import { GoogleOAuthIdentityVerifier } from '../ports/oauth-identity-verifier.port.js';

describe('GoogleOAuthIdentityVerifier', () => {
  const basePayload: TokenPayload = {
    iss: 'https://accounts.google.com',
    sub: '109876543210987654321',
    aud: 'web-client-id.apps.googleusercontent.com',
    iat: 1700000000,
    exp: 1700003600,
    email: '  Alice@Example.com ',
    email_verified: true,
    nonce: 'expected-nonce-jwt',
    name: '  Alice Smith ',
    picture: ' https://lh3.googleusercontent.com/alice.png ',
  };

  function withoutKey<T extends object, K extends keyof T>(
    obj: T,
    key: K,
  ): Omit<T, K> {
    const copy = { ...obj };
    delete copy[key];
    return copy;
  }

  function createVerifier(
    googleClientIds: string[] = ['web-client-id.apps.googleusercontent.com'],
  ) {
    const config = {
      googleClientIds,
    } as ConfigurationService;
    const warn = vi.fn();
    const logger = {
      warn,
      log: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
    } as unknown as Logger;

    return {
      verifier: new GoogleOAuthIdentityVerifier(config, logger),
      warn,
    };
  }

  function mockVerifyIdTokenResolved(payload: TokenPayload) {
    return vi
      .spyOn(
        OAuth2Client.prototype as unknown as {
          verifyIdToken(options: {
            idToken: string;
            audience: string[];
          }): Promise<LoginTicket>;
        },
        'verifyIdToken',
      )
      .mockResolvedValue(new LoginTicket(undefined, payload));
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('throws PROVIDER_NOT_SUPPORTED (404) when googleClientIds is empty', async () => {
    const { verifier } = createVerifier([]);
    await expect(
      verifier.verifyGoogleIdToken({
        idToken: 'some-id-token',
        expectedNonce: 'expected-nonce-jwt',
      }),
    ).rejects.toMatchObject({
      code: 'PROVIDER_NOT_SUPPORTED',
      category: 'NOT_FOUND',
    });
  });

  it('verifies a valid Google ID token and returns normalized identity', async () => {
    const { verifier } = createVerifier();
    const spy = mockVerifyIdTokenResolved(basePayload);

    const result = await verifier.verifyGoogleIdToken({
      idToken: 'valid-id-token',
      expectedNonce: 'expected-nonce-jwt',
    });

    expect(spy).toHaveBeenCalledWith({
      idToken: 'valid-id-token',
      audience: ['web-client-id.apps.googleusercontent.com'],
    });
    expect(result).toEqual({
      provider: AuthProvider.GOOGLE,
      providerAccountId: '109876543210987654321',
      email: 'alice@example.com',
      emailVerified: true,
      name: 'Alice Smith',
      picture: 'https://lh3.googleusercontent.com/alice.png',
    });
  });

  it('throws INVALID_PROVIDER_TOKEN (401) when google-auth-library rejects the token', async () => {
    const { verifier } = createVerifier();
    vi.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockRejectedValue(
      new Error('Wrong recipient, payload audience != requiredAudience'),
    );

    await expect(
      verifier.verifyGoogleIdToken({
        idToken: 'bad-id-token',
        expectedNonce: 'expected-nonce-jwt',
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_PROVIDER_TOKEN',
      category: 'UNAUTHORIZED',
    });
  });

  it.each<[string, TokenPayload]>([
    ['email_verified is false', { ...basePayload, email_verified: false }],
    ['email is missing', withoutKey(basePayload, 'email')],
    ['issuer is invalid', { ...basePayload, iss: 'https://evil.example.com' }],
    ['nonce is missing', withoutKey(basePayload, 'nonce')],
    ['nonce does not match', { ...basePayload, nonce: 'wrong-nonce' }],
    ['sub exceeds 128 chars', { ...basePayload, sub: 'x'.repeat(129) }],
  ])('throws INVALID_PROVIDER_TOKEN (401) when %s', async (_label, payload) => {
    const { verifier } = createVerifier();
    mockVerifyIdTokenResolved(payload);

    await expect(
      verifier.verifyGoogleIdToken({
        idToken: 'id-token',
        expectedNonce: 'expected-nonce-jwt',
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_PROVIDER_TOKEN',
      category: 'UNAUTHORIZED',
    });
  });

  it('throws PROVIDER_UNAVAILABLE (503) on network/JWKS failure without logging token or nonce', async () => {
    const { verifier, warn } = createVerifier();
    const networkError = Object.assign(
      new Error('getaddrinfo ENOTFOUND oauth2.googleapis.com'),
      { code: 'ENOTFOUND' },
    );
    vi.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockRejectedValue(
      networkError,
    );

    try {
      await verifier.verifyGoogleIdToken({
        idToken: 'secret-id-token-value',
        expectedNonce: 'secret-nonce-value',
      });
      expect.unreachable('Should have thrown PROVIDER_UNAVAILABLE');
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe('PROVIDER_UNAVAILABLE');
      expect((error as DomainError).category).toBe('SERVICE_UNAVAILABLE');
    }

    expect(warn).toHaveBeenCalledTimes(1);
    const loggedJson = JSON.stringify(warn.mock.calls[0]);
    expect(loggedJson).not.toContain('secret-id-token-value');
    expect(loggedJson).not.toContain('secret-nonce-value');
  });
});
