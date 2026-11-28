import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import {
  AccountStatus,
  LandlordOwnerType,
  UserRoleType,
} from '../domain/identity.enums.js';

export const RegisterSchema = z.object({
  user_name: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters.')
    .max(50, 'Username must be at most 50 characters.')
    .regex(/^\S+$/, 'Username cannot contain spaces.')
    .describe('Unique case-insensitive username'),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Please enter a valid email address.')
    .max(255, 'Email must be at most 255 characters.')
    .describe('User email address'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(128, 'Password must be at most 128 characters.')
    .describe('Account password'),
});

export class RegisterDto extends createZodDto(RegisterSchema) {}

export const RegisterResponseSchema = z.object({
  user_id: z.string().describe('Newly created user ID'),
  user_name: z.string().describe('Registered username'),
  email: z.string().email().describe('Registered email address'),
  role_type: z.enum(UserRoleType).describe('Assigned user role'),
  account_status: z
    .enum(AccountStatus)
    .describe('Initial account status awaiting email verification'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
});

export class RegisterResponseDto extends createZodDto(RegisterResponseSchema) {}

export const RegisterLandlordSchema = RegisterSchema.extend({
  owner_type: z
    .enum(LandlordOwnerType)
    .describe('Landlord ownership type (individual or agency)'),
  business_name: z
    .string()
    .trim()
    .min(2, 'Business name must be at least 2 characters.')
    .max(150, 'Business name must be at most 150 characters.')
    .optional()
    .describe('Business or agency name (required when owner_type is agency)'),
  business_phone: z
    .string()
    .trim()
    .min(7, 'Business phone must be at least 7 characters.')
    .max(20, 'Business phone must be at most 20 characters.')
    .describe('Contact phone number for the landlord'),
  registration_no: z
    .string()
    .trim()
    .min(2, 'Registration number must be at least 2 characters.')
    .max(64, 'Registration number must be at most 64 characters.')
    .optional()
    .describe('Optional commercial registration number'),
  about: z
    .string()
    .trim()
    .max(2000, 'About must be at most 2000 characters.')
    .optional()
    .describe('Optional landlord bio or description'),
}).superRefine((data, ctx) => {
  if (data.owner_type === LandlordOwnerType.AGENCY && !data.business_name) {
    ctx.addIssue({
      code: 'custom',
      path: ['business_name'],
      message: 'Business name is required for agency landlords.',
    });
  }
});

export class RegisterLandlordDto extends createZodDto(RegisterLandlordSchema) {}

export const RegisterLandlordResponseSchema = RegisterResponseSchema.extend({
  landlord_id: z.string().uuid().describe('Generated landlord public UUID'),
  owner_type: z.enum(LandlordOwnerType).describe('Landlord ownership type'),
});

export class RegisterLandlordResponseDto extends createZodDto(
  RegisterLandlordResponseSchema,
) {}
