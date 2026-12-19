import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';
import { parseEgyptianNationalId } from '../domain/auth-crypto.js';
import {
  AccountStatus,
  AuthProvider,
  LandlordOwnerType,
  UserRoleType,
} from '../domain/identity.enums.js';

// =========================================================
// Shared User Summary Shape
// =========================================================

export const AuthUserSchema = z.object({
  user_id: z.string().describe('User ID'),
  user_name: z.string().describe('Username'),
  email: z.string().email().describe('Registered email address'),
  role_type: z.enum(UserRoleType).describe('Assigned user role'),
  account_status: z.enum(AccountStatus).describe('Current account status'),
});

// =========================================================
// Registration DTOs
// =========================================================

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
  national_id: z
    .string()
    .trim()
    .regex(
      /^[23]\d{13}$/,
      'National ID must be 14 digits starting with 2 or 3.',
    )
    .refine(
      (value) => parseEgyptianNationalId(value) !== null,
      'National ID contains an invalid or future birth date.',
    )
    .describe('14-digit Egyptian national ID'),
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
  landlord_id: z.string().describe('Landlord ID (matches user_id)'),
  owner_type: z.enum(LandlordOwnerType).describe('Landlord ownership type'),
});

export class RegisterLandlordResponseDto extends createZodDto(
  RegisterLandlordResponseSchema,
) {}

// =========================================================
// Email Verification & OTP DTOs
// =========================================================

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

export const VerifiedUserSchema = AuthUserSchema;

export const VerifyEmailResponseSchema = z.object({
  access_token: z
    .string()
    .describe('JWT access token containing user_id, session_id, and roles'),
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

// =========================================================
// Login & Session Refresh / Logout DTOs
// =========================================================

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

export const LoginUserSchema = AuthUserSchema;

export const LoginResponseSchema = z.object({
  access_token: z
    .string()
    .describe('JWT access token containing user_id, session_id, and roles'),
  user: LoginUserSchema.describe('Authenticated user details'),
  logged_in_at: z.string().datetime().describe('UTC login timestamp'),
});

export class LoginResponseDto extends createZodDto(LoginResponseSchema) {}

// =========================================================
// Google OAuth DTOs
// =========================================================

export const OAuthNonceResponseSchema = z.object({
  nonce: z
    .string()
    .describe('Short-lived signed nonce JWT to pass to Google Sign-In'),
  expires_at: z.string().datetime().describe('UTC nonce expiration timestamp'),
});

export class OAuthNonceResponseDto extends createZodDto(
  OAuthNonceResponseSchema,
) {}

export const GoogleOAuthSignInSchema = z.object({
  id_token: z
    .string()
    .trim()
    .min(1, 'Google ID token is required.')
    .max(8192, 'Invalid Google ID token.')
    .describe('ID token issued by Google Identity Services'),
  nonce: z
    .string()
    .trim()
    .min(1, 'OAuth nonce is required.')
    .max(2048, 'Invalid OAuth nonce.')
    .describe('Nonce JWT returned by GET /auth/oauth/nonce'),
});

export class GoogleOAuthSignInDto extends createZodDto(
  GoogleOAuthSignInSchema,
) {}

export const OAuthPrefillSchema = z.object({
  email: z.string().email().describe('Verified email returned by Google'),
  name: z
    .string()
    .nullable()
    .describe('Display name returned by Google, if available'),
  picture: z
    .string()
    .url()
    .nullable()
    .describe('Profile picture URL returned by Google, if available'),
});

export const GoogleOAuthAuthenticatedResponseSchema = z.object({
  status: z.literal('authenticated').describe('User is authenticated'),
  access_token: z
    .string()
    .describe('JWT access token containing user_id, session_id, and roles'),
  user: LoginUserSchema.describe('Authenticated user details'),
  logged_in_at: z.string().datetime().describe('UTC login timestamp'),
});

export const GoogleOAuthSignupRequiredResponseSchema = z.object({
  status: z
    .literal('signup_required')
    .describe('Additional registration details required to finish signup'),
  signup_ticket: z
    .string()
    .describe('Short-lived signed ticket to submit to complete-signup'),
  expires_at: z.string().datetime().describe('UTC ticket expiration timestamp'),
  prefill: OAuthPrefillSchema.describe('Verified profile hints from Google'),
});

export const GoogleOAuthSignInResponseSchema = z.discriminatedUnion('status', [
  GoogleOAuthAuthenticatedResponseSchema,
  GoogleOAuthSignupRequiredResponseSchema,
]);

export class GoogleOAuthAuthenticatedResponseDto extends createZodDto(
  GoogleOAuthAuthenticatedResponseSchema,
) {}

export class GoogleOAuthSignupRequiredResponseDto extends createZodDto(
  GoogleOAuthSignupRequiredResponseSchema,
) {}

export type GoogleOAuthSignInResponse =
  | GoogleOAuthAuthenticatedResponseDto
  | GoogleOAuthSignupRequiredResponseDto;

export const CompleteOAuthSignupSchema = z
  .object({
    signup_ticket: z
      .string()
      .trim()
      .min(1, 'Signup ticket is required.')
      .max(4096, 'Invalid signup ticket.')
      .describe('Short-lived signed ticket from POST /auth/oauth/google'),
    user_name: RegisterSchema.shape.user_name,
    national_id: RegisterSchema.shape.national_id,
    role: z
      .enum([UserRoleType.STANDARD, UserRoleType.LANDLORD])
      .default(UserRoleType.STANDARD)
      .describe('Account role to create (standard or landlord)'),
    owner_type: z
      .enum(LandlordOwnerType)
      .optional()
      .describe('Landlord ownership type (required when role is landlord)'),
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
      .optional()
      .describe('Contact phone number (required when role is landlord)'),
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
  })
  .superRefine((data, ctx) => {
    if (data.role === UserRoleType.LANDLORD) {
      if (!data.owner_type) {
        ctx.addIssue({
          code: 'custom',
          path: ['owner_type'],
          message: 'Owner type is required for landlord accounts.',
        });
      }
      if (!data.business_phone) {
        ctx.addIssue({
          code: 'custom',
          path: ['business_phone'],
          message: 'Business phone is required for landlord accounts.',
        });
      }
      if (data.owner_type === LandlordOwnerType.AGENCY && !data.business_name) {
        ctx.addIssue({
          code: 'custom',
          path: ['business_name'],
          message: 'Business name is required for agency landlords.',
        });
      }
    }
  });

export class CompleteOAuthSignupDto extends createZodDto(
  CompleteOAuthSignupSchema,
) {}

export const LinkedOAuthAccountItemSchema = z.object({
  provider: z.enum(AuthProvider).describe('Linked OAuth provider'),
  provider_email: z
    .string()
    .nullable()
    .describe('Snapshot of the email address reported by the provider'),
  linked_at: z
    .string()
    .datetime()
    .describe('UTC timestamp when the provider account was linked'),
  last_used_at: z
    .string()
    .datetime()
    .nullable()
    .describe('UTC timestamp of the last sign-in via this provider'),
});

export const ListOAuthAccountsResponseSchema = z.object({
  accounts: z
    .array(LinkedOAuthAccountItemSchema)
    .describe('OAuth accounts linked to the authenticated user'),
});

export class ListOAuthAccountsResponseDto extends createZodDto(
  ListOAuthAccountsResponseSchema,
) {}

export const PurgePendingUsersResponseSchema = z.object({
  deleted_count: z
    .number()
    .int()
    .nonnegative()
    .describe('Number of stale pending_verification accounts purged'),
});

export class PurgePendingUsersResponseDto extends createZodDto(
  PurgePendingUsersResponseSchema,
) {}

export const SessionCredentialsSchema = z.object({
  refresh_token: z
    .string()
    .trim()
    .min(1, 'Refresh token is required.')
    .max(512, 'Invalid refresh token.')
    .describe('Opaque refresh token (normally sent via HttpOnly cookie)'),
  session_id: z
    .string()
    .trim()
    .uuid('Invalid session ID.')
    .optional()
    .describe('Session UUID (normally sent via HttpOnly cookie)'),
});

export class SessionCredentialsDto extends createZodDto(
  SessionCredentialsSchema,
) {}

export const OptionalSessionBodySchema = SessionCredentialsSchema.partial();

export const RefreshResponseSchema = z.object({
  access_token: z
    .string()
    .describe(
      'Fresh JWT access token containing user_id, session_id, and roles',
    ),
  user: LoginUserSchema.describe('Authenticated user details'),
  refreshed_at: z.string().datetime().describe('UTC session refresh timestamp'),
});

export class RefreshResponseDto extends createZodDto(RefreshResponseSchema) {}

// =========================================================
// Password Recovery DTOs
// =========================================================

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

export const ChangePasswordSchema = z
  .object({
    current_password: z
      .string()
      .min(1, 'Current password is required.')
      .max(128, 'Password must be at most 128 characters.')
      .describe('Current account password'),
    new_password: z
      .string()
      .min(8, 'Password must be at least 8 characters.')
      .max(128, 'Password must be at most 128 characters.')
      .describe('New account password'),
  })
  .refine((data) => data.current_password !== data.new_password, {
    message: 'New password must be different from the current password.',
    path: ['new_password'],
  });

export class ChangePasswordDto extends createZodDto(ChangePasswordSchema) {}

// =========================================================
// Active Session Management DTOs
// =========================================================

export const SessionIdParamSchema = z.object({
  sessionId: z
    .string()
    .trim()
    .uuid('Invalid session ID.')
    .describe('Target session UUID'),
});

export class SessionIdParamDto extends createZodDto(SessionIdParamSchema) {}

export const ActiveSessionItemSchema = z.object({
  session_id: z.string().uuid().describe('Session UUID'),
  user_agent: z
    .string()
    .nullable()
    .describe(
      'Client User-Agent captured when the session was created or refreshed',
    ),
  ip_address: z
    .string()
    .nullable()
    .describe(
      'Client IP address captured when the session was created or refreshed',
    ),
  is_current: z
    .boolean()
    .describe("Whether this session matches the caller's current access token"),
  expires_at: z
    .string()
    .datetime()
    .describe('UTC session expiration timestamp'),
  created_at: z.string().datetime().describe('UTC session creation timestamp'),
});

export const ListSessionsResponseSchema = z.object({
  sessions: z
    .array(ActiveSessionItemSchema)
    .describe('Active non-revoked sessions for the authenticated user'),
});

export class ListSessionsResponseDto extends createZodDto(
  ListSessionsResponseSchema,
) {}
