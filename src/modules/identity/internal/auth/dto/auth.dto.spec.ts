import { describe, expect, it } from 'vitest';
import {
  RegisterSchema,
  SessionCredentialsSchema,
  SessionIdParamSchema,
} from './auth.dto.js';

describe('Auth DTO schemas', () => {
  describe('RegisterSchema', () => {
    it('accepts valid registration input, trims whitespace, and lowercases email', () => {
      const result = RegisterSchema.safeParse({
        user_name: '  mohamed_95  ',
        email: '  Mohamed@Example.com  ',
        password: 'Password123!',
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toEqual({
          user_name: 'mohamed_95',
          email: 'mohamed@example.com',
          password: 'Password123!',
        });
      }
    });

    it('rejects invalid username, email, and short password', () => {
      const result = RegisterSchema.safeParse({
        user_name: 'ab',
        email: 'not-an-email',
        password: 'short',
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        const fields = result.error.issues.map((issue) => issue.path.join('.'));
        expect(fields).toEqual(
          expect.arrayContaining(['user_name', 'email', 'password']),
        );
      }
    });

    it('rejects usernames containing spaces', () => {
      const result = RegisterSchema.safeParse({
        user_name: 'mohamed ali',
        email: 'mohamed@example.com',
        password: 'Password123!',
      });

      expect(result.success).toBe(false);
    });
  });

  describe('SessionCredentialsSchema', () => {
    it('accepts valid refresh_token with optional UUID session_id', () => {
      const valid = SessionCredentialsSchema.safeParse({
        refresh_token: '  opaque-token-value  ',
        session_id: '11111111-1111-4111-8111-111111111111',
      });
      expect(valid.success).toBe(true);
      if (valid.success) {
        expect(valid.data).toEqual({
          refresh_token: 'opaque-token-value',
          session_id: '11111111-1111-4111-8111-111111111111',
        });
      }

      const withoutSessionId = SessionCredentialsSchema.safeParse({
        refresh_token: 'opaque-token-value',
      });
      expect(withoutSessionId.success).toBe(true);
    });

    it('rejects empty refresh_token or malformed session_id UUID', () => {
      expect(
        SessionCredentialsSchema.safeParse({ refresh_token: '   ' }).success,
      ).toBe(false);
      expect(
        SessionCredentialsSchema.safeParse({
          refresh_token: 'valid-token',
          session_id: 'not-a-uuid',
        }).success,
      ).toBe(false);
    });
  });

  describe('SessionIdParamSchema', () => {
    it('accepts and trims a valid UUID sessionId', () => {
      const result = SessionIdParamSchema.safeParse({
        sessionId: ' 11111111-1111-4111-8111-111111111111 ',
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.sessionId).toBe(
          '11111111-1111-4111-8111-111111111111',
        );
      }
    });

    it('rejects non-UUID sessionId params', () => {
      expect(
        SessionIdParamSchema.safeParse({ sessionId: 'not-a-uuid' }).success,
      ).toBe(false);
    });
  });
});
