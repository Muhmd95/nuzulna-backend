import { describe, expect, it } from 'vitest';
import {
  buildClearSessionCookieOptions,
  extractEgyptianNationalIdDetails,
  generateNumericOtp,
  hashPassword,
  hashSha256Hex,
  parseCookies,
  parseEgyptianNationalId,
  verifyPassword,
} from './auth-crypto.js';
import { GenderType } from './identity.enums.js';

describe('auth-crypto', () => {
  it('hashes and verifies passwords with Argon2id within VARCHAR(128)', async () => {
    const hash = await hashPassword('StrongPassword123!');

    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(hash.length).toBeLessThanOrEqual(128);
    await expect(verifyPassword('StrongPassword123!', hash)).resolves.toBe(
      true,
    );
    await expect(verifyPassword('WrongPassword!', hash)).resolves.toBe(false);
  });

  it('generates zero-padded numeric OTPs of requested length', () => {
    const otp = generateNumericOtp(6);
    expect(otp).toMatch(/^\d{6}$/);
    expect(() => generateNumericOtp(3)).toThrow(RangeError);
  });

  it('produces 64-char SHA-256 hex digests', () => {
    const digest = hashSha256Hex('123456');
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(digest).toBe(hashSha256Hex('123456'));
  });

  it('parses Cookie headers safely including = in values and malformed encodings', () => {
    expect(parseCookies(undefined)).toEqual({});
    expect(
      parseCookies(
        'session_id=11111111-1111-4111-8111-111111111111; refresh_token=abc%3D123==; bad=%E0%A4%A; ignored',
      ),
    ).toEqual({
      session_id: '11111111-1111-4111-8111-111111111111',
      refresh_token: 'abc=123==',
      bad: '%E0%A4%A',
    });
  });

  it('builds clear-cookie options matching /api/v1/auth path without expires', () => {
    expect(buildClearSessionCookieOptions(false)).toEqual({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
      path: '/api/v1/auth',
    });
    expect(buildClearSessionCookieOptions(true).secure).toBe(true);
  });

  it('extracts UTC birthDate and gender from valid Egyptian national IDs', () => {
    const female1900s = extractEgyptianNationalIdDetails(' 29901011234567 ');
    expect(female1900s.birthDate.toISOString()).toBe(
      '1999-01-01T00:00:00.000Z',
    );
    expect(female1900s.gender).toBe(GenderType.FEMALE);

    const male2000s = extractEgyptianNationalIdDetails('30205100101234');
    expect(male2000s.birthDate.toISOString()).toBe('2002-05-10T00:00:00.000Z');
    expect(male2000s.gender).toBe(GenderType.MALE);
  });

  it('returns null or throws DomainError.validation for invalid Egyptian national IDs', () => {
    expect(parseEgyptianNationalId('19901011234567')).toBeNull();
    expect(parseEgyptianNationalId('29913011234567')).toBeNull();
    expect(parseEgyptianNationalId('29902301234567')).toBeNull();
    expect(parseEgyptianNationalId('39901011234567')).toBeNull();

    expect(() =>
      extractEgyptianNationalIdDetails('29902301234567'),
    ).toThrowError(
      expect.objectContaining({
        name: 'DomainError',
        code: 'INVALID_NATIONAL_ID',
        category: 'VALIDATION',
      }),
    );
  });
});
