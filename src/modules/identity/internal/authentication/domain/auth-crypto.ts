import { createHash, randomInt } from 'node:crypto';
import * as argon2 from 'argon2';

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
