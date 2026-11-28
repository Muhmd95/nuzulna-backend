import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { AccountStatus, UserRoleType } from '../domain/identity.enums.js';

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
