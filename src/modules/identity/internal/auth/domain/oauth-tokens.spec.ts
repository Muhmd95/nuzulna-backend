import { DomainError } from '../../../../../shared/errors/index.js';
import {
  OAUTH_NONCE_TTL_SECONDS,
  issueOAuthNonce,
  issueOAuthSignupTicket,
  verifyOAuthNonce,
  verifyOAuthSignupTicket,
} from './oauth-tokens.js';

describe('oauth-tokens', () => {
  const secret = 'test-oauth-ticket-secret-at-least-32-characters-long';
  const otherSecret = 'other-oauth-ticket-secret-at-least-32-characters-long';
  const baseNow = new Date('2026-12-19T12:00:00.000Z');

  describe('nonce', () => {
    it('issues and verifies a valid nonce JWT', () => {
      const issued = issueOAuthNonce(secret, baseNow);
      expect(issued.expiresAt.getTime()).toBe(
        baseNow.getTime() + OAUTH_NONCE_TTL_SECONDS * 1000,
      );

      const verified = verifyOAuthNonce(issued.nonce, secret, baseNow);
      expect(verified.jti).toMatch(/^[a-f0-9]{32}$/);
    });

    it('rejects a nonce signed with a different secret', () => {
      const issued = issueOAuthNonce(secret, baseNow);
      expect(() =>
        verifyOAuthNonce(issued.nonce, otherSecret, baseNow),
      ).toThrow(DomainError);
      try {
        verifyOAuthNonce(issued.nonce, otherSecret, baseNow);
      } catch (error) {
        expect(error).toBeInstanceOf(DomainError);
        expect((error as DomainError).code).toBe('INVALID_PROVIDER_TOKEN');
        expect((error as DomainError).category).toBe('UNAUTHORIZED');
      }
    });

    it('rejects a tampered nonce', () => {
      const issued = issueOAuthNonce(secret, baseNow);
      const parts = issued.nonce.split('.');
      const tamperedPayload = Buffer.from(
        JSON.stringify({
          iss: 'nuzulna-backend',
          aud: 'oauth_nonce',
          jti: 'tampered',
          iat: Math.floor(baseNow.getTime() / 1000),
          exp: Math.floor(baseNow.getTime() / 1000) + 300,
        }),
        'utf8',
      ).toString('base64url');
      const tampered = `${parts[0]}.${tamperedPayload}.${parts[2]}`;

      expect(() => verifyOAuthNonce(tampered, secret, baseNow)).toThrow(
        DomainError,
      );
    });

    it('rejects an expired nonce', () => {
      const issued = issueOAuthNonce(secret, baseNow);
      const expiredAt = new Date(
        baseNow.getTime() + OAUTH_NONCE_TTL_SECONDS * 1000,
      );
      expect(() => verifyOAuthNonce(issued.nonce, secret, expiredAt)).toThrow(
        DomainError,
      );
    });

    it('rejects a signup ticket passed as a nonce (wrong audience)', () => {
      const ticket = issueOAuthSignupTicket(
        {
          provider: 'google',
          sub: '1234567890',
          email: 'user@example.com',
        },
        secret,
        10,
        baseNow,
      );
      expect(() => verifyOAuthNonce(ticket.ticket, secret, baseNow)).toThrow(
        DomainError,
      );
    });
  });

  describe('signup ticket', () => {
    it('issues and verifies a signup ticket with optional name and picture', () => {
      const issued = issueOAuthSignupTicket(
        {
          provider: 'google',
          sub: 'google-sub-123',
          email: 'user@example.com',
          name: 'Test User',
          picture: 'https://lh3.googleusercontent.com/avatar.png',
        },
        secret,
        10,
        baseNow,
      );
      expect(issued.expiresAt.getTime()).toBe(
        baseNow.getTime() + 10 * 60 * 1000,
      );

      const verified = verifyOAuthSignupTicket(issued.ticket, secret, baseNow);
      expect(verified).toEqual({
        provider: 'google',
        sub: 'google-sub-123',
        email: 'user@example.com',
        name: 'Test User',
        picture: 'https://lh3.googleusercontent.com/avatar.png',
      });
    });

    it('issues and verifies a signup ticket without name or picture', () => {
      const issued = issueOAuthSignupTicket(
        {
          provider: 'google',
          sub: 'google-sub-456',
          email: 'minimal@example.com',
        },
        secret,
        10,
        baseNow,
      );

      const verified = verifyOAuthSignupTicket(issued.ticket, secret, baseNow);
      expect(verified).toEqual({
        provider: 'google',
        sub: 'google-sub-456',
        email: 'minimal@example.com',
        name: undefined,
        picture: undefined,
      });
    });

    it('rejects wrong secret, tampered token, and expired ticket', () => {
      const issued = issueOAuthSignupTicket(
        {
          provider: 'google',
          sub: 'google-sub-123',
          email: 'user@example.com',
        },
        secret,
        10,
        baseNow,
      );

      expect(() =>
        verifyOAuthSignupTicket(issued.ticket, otherSecret, baseNow),
      ).toThrow(DomainError);

      expect(() =>
        verifyOAuthSignupTicket(`${issued.ticket}x`, secret, baseNow),
      ).toThrow(DomainError);

      const expiredAt = new Date(baseNow.getTime() + 10 * 60 * 1000);
      try {
        verifyOAuthSignupTicket(issued.ticket, secret, expiredAt);
        expect.unreachable(
          'Should have thrown INVALID_OR_EXPIRED_OAUTH_TICKET',
        );
      } catch (error) {
        expect(error).toBeInstanceOf(DomainError);
        expect((error as DomainError).code).toBe(
          'INVALID_OR_EXPIRED_OAUTH_TICKET',
        );
        expect((error as DomainError).category).toBe('UNAUTHORIZED');
      }
    });

    it('rejects a nonce passed as a signup ticket (wrong audience)', () => {
      const nonce = issueOAuthNonce(secret, baseNow);
      expect(() =>
        verifyOAuthSignupTicket(nonce.nonce, secret, baseNow),
      ).toThrow(DomainError);
    });

    it('rejects a signup ticket with sub longer than 128 characters', () => {
      const issued = issueOAuthSignupTicket(
        {
          provider: 'google',
          sub: 'a'.repeat(129),
          email: 'user@example.com',
        },
        secret,
        10,
        baseNow,
      );
      expect(() =>
        verifyOAuthSignupTicket(issued.ticket, secret, baseNow),
      ).toThrow(DomainError);
    });
  });
});
