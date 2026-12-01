import { describe, expect, it } from 'vitest';
import {
  buildClearSessionCookieOptions,
  generateNumericOtp,
  hashPassword,
  hashSha256Hex,
  parseCookies,
  verifyPassword,
} from './auth-crypto.js';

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
});
