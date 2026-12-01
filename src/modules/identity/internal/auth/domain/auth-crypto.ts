import {
  createHash,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';
import * as argon2 from 'argon2';

export const REFRESH_TOKEN_COOKIE_NAME = 'refresh_token';
export const SESSION_ID_COOKIE_NAME = 'session_id';

export interface RefreshTokenCookieOptions {
  readonly httpOnly: true;
  readonly secure: boolean;
  readonly sameSite: 'lax';
  readonly path: string;
  readonly expires: Date;
}

export interface ClearSessionCookieOptions {
  readonly httpOnly: true;
  readonly secure: boolean;
  readonly sameSite: 'lax';
  readonly path: string;
}

/** Hashes a plaintext password using Argon2id (PHC string fits VARCHAR(128)). */
export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
  });
}

/** Verifies a plaintext password against a stored Argon2id PHC hash. */
export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  return argon2.verify(storedHash, password);
}

/** Verifies a plaintext OTP against a stored SHA-256 hex digest in constant time. */
export function verifyOtp(otp: string, storedHash: string): boolean {
  const actual = Buffer.from(hashSha256Hex(otp), 'utf8');
  const expected = Buffer.from(storedHash, 'utf8');
  if (actual.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(actual, expected);
}

/** Generates a 256-bit cryptographically random opaque refresh token. */
export function generateRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Builds standard HttpOnly cookie options for storing the refresh token. */
export function buildRefreshTokenCookieOptions(
  expiresAt: Date,
  isProduction: boolean,
): RefreshTokenCookieOptions {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    path: '/api/v1/auth',
    expires: expiresAt,
  };
}

/** Builds matching HttpOnly cookie options for clearing session cookies. */
export function buildClearSessionCookieOptions(
  isProduction: boolean,
): ClearSessionCookieOptions {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    path: '/api/v1/auth',
  };
}

/** Parses an HTTP Cookie header string into a key-value map. */
export function parseCookies(
  cookieHeader: string | undefined,
): Record<string, string> {
  if (!cookieHeader) {
    return {};
  }

  const cookies: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const separatorIndex = part.indexOf('=');
    if (separatorIndex <= 0) {
      continue;
    }

    const name = part.slice(0, separatorIndex).trim();
    const rawValue = part.slice(separatorIndex + 1).trim();
    if (!name) {
      continue;
    }

    try {
      cookies[name] = decodeURIComponent(rawValue);
    } catch {
      cookies[name] = rawValue;
    }
  }

  return cookies;
}

/** Generates a cryptographically random numeric OTP of the requested length. */
export function generateNumericOtp(digits = 6): string {
  if (!Number.isInteger(digits) || digits < 4 || digits > 10) {
    throw new RangeError('OTP length must be an integer between 4 and 10');
  }

  const max = 10 ** digits;
  const value = randomInt(0, max);
  return value.toString().padStart(digits, '0');
}

/** Returns a 64-character lowercase SHA-256 hex digest (fits CHAR(64)). */
export function hashSha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
