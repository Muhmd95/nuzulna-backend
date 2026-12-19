import { describe, expect, it } from 'vitest';
import {
  ChangePasswordSchema,
  CompleteOAuthSignupSchema,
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
        national_id: '  29901011234567  ',
        password: 'Password123!',
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toEqual({
          user_name: 'mohamed_95',
          email: 'mohamed@example.com',
          national_id: '29901011234567',
          password: 'Password123!',
        });
      }
    });

    it('rejects invalid username, email, national_id, and short password', () => {
      const result = RegisterSchema.safeParse({
        user_name: 'ab',
        email: 'not-an-email',
        national_id: '19901011234567',
        password: 'short',
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        const fields = result.error.issues.map((issue) => issue.path.join('.'));
        expect(fields).toEqual(
          expect.arrayContaining([
            'user_name',
            'email',
            'national_id',
            'password',
          ]),
        );
      }
    });

    it('rejects usernames containing spaces', () => {
      const result = RegisterSchema.safeParse({
        user_name: 'mohamed ali',
        email: 'mohamed@example.com',
        national_id: '29901011234567',
        password: 'Password123!',
      });

      expect(result.success).toBe(false);
    });

    it('rejects national_id with invalid calendar date or future date', () => {
      const invalidMonth = RegisterSchema.safeParse({
        user_name: 'mohamed_95',
        email: 'mohamed@example.com',
        national_id: '29913011234567',
        password: 'Password123!',
      });
      expect(invalidMonth.success).toBe(false);

      const invalidDay = RegisterSchema.safeParse({
        user_name: 'mohamed_95',
        email: 'mohamed@example.com',
        national_id: '29902301234567',
        password: 'Password123!',
      });
      expect(invalidDay.success).toBe(false);

      const futureDate = RegisterSchema.safeParse({
        user_name: 'mohamed_95',
        email: 'mohamed@example.com',
        national_id: '39901011234567',
        password: 'Password123!',
      });
      expect(futureDate.success).toBe(false);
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

  describe('ChangePasswordSchema', () => {
    it('accepts distinct current and new passwords meeting length bounds', () => {
      const result = ChangePasswordSchema.safeParse({
        current_password: 'OldPassword123!',
        new_password: 'NewPassword123!',
      });

      expect(result.success).toBe(true);
    });

    it('rejects empty current_password or short new_password', () => {
      expect(
        ChangePasswordSchema.safeParse({
          current_password: '',
          new_password: 'NewPassword123!',
        }).success,
      ).toBe(false);

      expect(
        ChangePasswordSchema.safeParse({
          current_password: 'OldPassword123!',
          new_password: 'short',
        }).success,
      ).toBe(false);
    });

    it('rejects new_password identical to current_password with path on new_password', () => {
      const result = ChangePasswordSchema.safeParse({
        current_password: 'SamePassword123!',
        new_password: 'SamePassword123!',
      });

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.path).toEqual(['new_password']);
      }
    });
  });

  describe('CompleteOAuthSignupSchema', () => {
    it('accepts a valid standard user payload and defaults role to standard', () => {
      const parsed = CompleteOAuthSignupSchema.parse({
        signup_ticket: 'ticket-jwt',
        user_name: 'oauth_user',
        national_id: '29901011234567',
      });
      expect(parsed.role).toBe('standard');
    });

    it('accepts a valid individual landlord payload', () => {
      const parsed = CompleteOAuthSignupSchema.safeParse({
        signup_ticket: 'ticket-jwt',
        user_name: 'landlord_oauth',
        national_id: '29901011234567',
        role: 'landlord',
        owner_type: 'individual',
        business_phone: '01012345678',
      });
      expect(parsed.success).toBe(true);
    });

    it('rejects landlord without owner_type and business_phone', () => {
      const result = CompleteOAuthSignupSchema.safeParse({
        signup_ticket: 'ticket-jwt',
        user_name: 'landlord_oauth',
        national_id: '29901011234567',
        role: 'landlord',
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        const paths = result.error.issues.map((issue) => issue.path.join('.'));
        expect(paths).toContain('owner_type');
        expect(paths).toContain('business_phone');
      }
    });

    it('Case 14: rejects agency landlord without business_name', () => {
      const result = CompleteOAuthSignupSchema.safeParse({
        signup_ticket: 'ticket-jwt',
        user_name: 'agency_oauth',
        national_id: '29901011234567',
        role: 'landlord',
        owner_type: 'agency',
        business_phone: '01012345678',
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0]?.path).toEqual(['business_name']);
      }
    });
  });
});
