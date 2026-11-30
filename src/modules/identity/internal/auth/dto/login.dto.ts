import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { AccountStatus, UserRoleType } from '../domain/identity.enums.js';

export const LoginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Please enter a valid email address.')
    .max(255, 'Email must be at most 255 characters.')
    .describe('User email address'),
  password: z
    .string()
    .min(1, 'Password is required.')
    .max(128, 'Password must be at most 128 characters.')
    .describe('Account password'),
});

export class LoginDto extends createZodDto(LoginSchema) {}

export const LoginUserSchema = z.object({
  user_id: z.string().describe('Authenticated user ID'),
  user_name: z.string().describe('Authenticated username'),
  email: z.string().email().describe('Registered email address'),
  role_type: z.enum(UserRoleType).describe('Assigned user role'),
  account_status: z.enum(AccountStatus).describe('Current account status'),
});

export const LoginResponseSchema = z.object({
  access_token: z
    .string()
    .describe('JWT access token containing user_id and roles'),
  user: LoginUserSchema.describe('Authenticated user details'),
  logged_in_at: z.string().datetime().describe('UTC login timestamp'),
});

export class LoginResponseDto extends createZodDto(LoginResponseSchema) {}
