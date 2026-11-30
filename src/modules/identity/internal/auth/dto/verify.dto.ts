import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { AccountStatus, UserRoleType } from '../domain/identity.enums.js';

export const VerifyEmailSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Please enter a valid email address.')
    .max(255, 'Email must be at most 255 characters.')
    .describe('User email address'),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'OTP must be a 6-digit numeric code.')
    .describe("6-digit One-Time Password sent to the user's email"),
});

export class VerifyEmailDto extends createZodDto(VerifyEmailSchema) {}

export const VerifiedUserSchema = z.object({
  user_id: z.string().describe('Verified user ID'),
  user_name: z.string().describe('Verified username'),
  email: z.string().email().describe('Registered email address'),
  role_type: z.enum(UserRoleType).describe('Assigned user role'),
  account_status: z
    .enum(AccountStatus)
    .describe('Account status after email verification'),
});

export const VerifyEmailResponseSchema = z.object({
  access_token: z
    .string()
    .describe('JWT access token containing user_id and roles'),
  user: VerifiedUserSchema.describe('Verified user details'),
  verified_at: z.string().datetime().describe('UTC verification timestamp'),
});

export class VerifyEmailResponseDto extends createZodDto(
  VerifyEmailResponseSchema,
) {}

export const ResendOtpSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Please enter a valid email address.')
    .max(255, 'Email must be at most 255 characters.')
    .describe('Registered email awaiting verification'),
});

export class ResendOtpDto extends createZodDto(ResendOtpSchema) {}
