import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';

export const ForgotPasswordSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Please enter a valid email address.')
    .max(255, 'Email must be at most 255 characters.')
    .describe('Registered user email address'),
});

export class ForgotPasswordDto extends createZodDto(ForgotPasswordSchema) {}

export const ResetPasswordSchema = z.object({
  token: z
    .string()
    .trim()
    .min(1, 'Reset token is required.')
    .max(512, 'Invalid reset token.')
    .describe('Password reset token from the email link'),
  new_password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(128, 'Password must be at most 128 characters.')
    .describe('New account password'),
});

export class ResetPasswordDto extends createZodDto(ResetPasswordSchema) {}
