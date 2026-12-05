import {
  createHash,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';
import * as argon2 from 'argon2';
import { DomainError } from '../../../../../shared/errors/index.js';
import { GenderType } from './identity.enums.js';

export const REFRESH_TOKEN_COOKIE_NAME = 'refresh_token';
export const SESSION_ID_COOKIE_NAME = 'session_id';

export interface EgyptianNationalIdDetails {
  readonly birthDate: Date;
  readonly gender: GenderType;
}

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

/**
 * Parses a 14-digit Egyptian national ID and extracts UTC birth date and gender.
 * Returns `null` when the format, embedded calendar date, or future-date check fails.
 */
export function parseEgyptianNationalId(
  nationalId: string,
): EgyptianNationalIdDetails | null {
  const normalized = nationalId.trim();
  if (!/^[23]\d{13}$/.test(normalized)) {
    return null;
  }

  const century = normalized[0] === '2' ? 1900 : 2000;
  const year = century + Number(normalized.slice(1, 3));
  const month = Number(normalized.slice(3, 5));
  const day = Number(normalized.slice(5, 7));

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const birthDate = new Date(Date.UTC(year, month - 1, day));
  const isExactCalendarDate =
    birthDate.getUTCFullYear() === year &&
    birthDate.getUTCMonth() === month - 1 &&
    birthDate.getUTCDate() === day;

  if (!isExactCalendarDate || birthDate.getTime() > Date.now()) {
    return null;
  }

  const genderDigit = Number(normalized[12]);
  const gender = genderDigit % 2 === 1 ? GenderType.MALE : GenderType.FEMALE;

  return { birthDate, gender };
}

/**
 * Extracts UTC birth date and gender from a 14-digit Egyptian national ID,
 * throwing `DomainError.validation` if the ID is invalid.
 */
export function extractEgyptianNationalIdDetails(
  nationalId: string,
): EgyptianNationalIdDetails {
  const details = parseEgyptianNationalId(nationalId);
  if (!details) {
    throw DomainError.validation(
      'INVALID_NATIONAL_ID',
      'National ID must be a valid 14-digit Egyptian national ID.',
    );
  }
  return details;
}
