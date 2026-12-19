import type {
  account_status,
  auth_provider,
  landlord_owner_type,
  user_role_type,
} from '../../../../generated/prisma/enums.js';
import type {
  ClearSessionCookieOptions,
  RefreshTokenCookieOptions,
} from './domain/auth-crypto.js';
import type {
  AuthProvider,
  GenderType,
  LandlordOwnerType,
  UserRoleType,
} from './domain/identity.enums.js';
import type {
  GoogleOAuthAuthenticatedResponseDto,
  GoogleOAuthSignInResponse,
  LoginResponseDto,
  RefreshResponseDto,
  VerifyEmailResponseDto,
} from './dto/auth.dto.js';

// =========================================================
// Repository Inputs & Records
// =========================================================

export interface CreateRegisteredUserInput {
  readonly userName: string;
  readonly nationalId: string;
  readonly birthDate: Date;
  readonly gender: GenderType;
  readonly email: string;
  readonly passwordHash: string;
  readonly verificationTokenId?: string | undefined;
  readonly verificationCodeHash: string;
  readonly verificationExpiresAt: Date;
}

export interface CreatedRegisteredUserRecord {
  readonly user_id: bigint;
  readonly user_name: string;
  readonly email: string;
  readonly role_type: user_role_type;
  readonly account_status: account_status;
  readonly created_at: Date;
}

export interface CreateRegisteredLandlordInput extends CreateRegisteredUserInput {
  readonly ownerType: LandlordOwnerType;
  readonly businessName?: string | undefined;
  readonly businessPhone: string;
  readonly registrationNo?: string | undefined;
  readonly about?: string | undefined;
}

export interface CreatedRegisteredLandlordRecord extends CreatedRegisteredUserRecord {
  readonly landlord_id: bigint;
  readonly owner_type: landlord_owner_type;
}

export interface VerifyUserEmailInput {
  readonly email: string;
  readonly otp: string;
}

export interface VerifiedUserRecord {
  readonly user_id: bigint;
  readonly user_name: string;
  readonly email: string;
  readonly role_type: user_role_type;
  readonly account_status: account_status;
  readonly verified_at: Date;
}

export interface ReissueVerificationOtpInput {
  readonly email: string;
  readonly verificationTokenId?: string | undefined;
  readonly verificationCodeHash: string;
  readonly verificationExpiresAt: Date;
}

export interface ReissuedVerificationOtpRecord {
  readonly user_id: bigint;
  readonly user_name: string;
  readonly email: string;
}

export interface IssuePasswordResetTokenInput {
  readonly email: string;
  readonly tokenId?: string | undefined;
  readonly tokenHash: string;
  readonly expiresAt: Date;
}

export interface IssuedPasswordResetTokenRecord {
  readonly user_id: bigint;
  readonly user_name: string;
  readonly email: string;
}

export interface ResetPasswordWithTokenInput {
  readonly tokenHash: string;
  readonly newPasswordHash: string;
}

export interface ResetPasswordRecord {
  readonly user_id: bigint;
}

export interface PasswordCredentialsRecord {
  readonly user_id: bigint;
  readonly account_status: account_status;
  readonly user_credentials: {
    readonly password_hash: string;
  } | null;
}

export interface UpdateUserPasswordHashInput {
  readonly userId: bigint;
  readonly expectedPasswordHash: string;
  readonly newPasswordHash: string;
  readonly changedAt: Date;
}

export interface LoginCredentialsRecord {
  readonly user_id: bigint;
  readonly user_name: string;
  readonly email: string;
  readonly role_type: user_role_type;
  readonly account_status: account_status;
  readonly user_credentials: {
    readonly password_hash: string;
    readonly failed_attempts: number;
    readonly locked_until: Date | null;
  } | null;
}

export interface RecordFailedLoginAttemptInput {
  readonly userId: bigint;
  readonly maxFailedAttempts: number;
  readonly lockMinutes: number;
}

export interface CreateUserSessionInput {
  readonly sessionId: string;
  readonly userId: bigint;
  readonly refreshTokenHash: string;
  readonly expiresAt: Date;
  readonly userAgent?: string | undefined;
  readonly ipAddress?: string | undefined;
}

export interface CreatedUserSessionRecord {
  readonly session_id: string;
  readonly user_id: bigint;
  readonly expires_at: Date;
  readonly created_at: Date;
}

export interface RotateUserSessionInput {
  readonly currentRefreshTokenHash: string;
  readonly sessionId?: string | undefined;
  readonly newRefreshTokenHash: string;
  readonly newExpiresAt: Date;
  readonly userAgent?: string | undefined;
  readonly ipAddress?: string | undefined;
}

export interface RotatedUserSessionRecord {
  readonly session_id: string;
  readonly user_id: string;
  readonly user_name: string;
  readonly email: string;
  readonly role_type: user_role_type;
  readonly account_status: account_status;
  readonly expires_at: Date;
}

export interface RevokeUserSessionInput {
  readonly refreshTokenHash: string;
  readonly sessionId?: string | undefined;
}

export interface RevokedUserSessionRecord {
  readonly session_id: string;
  readonly user_id: string;
}

export interface ActiveUserSessionRecord {
  readonly session_id: string;
  readonly user_agent: string | null;
  readonly ip_address: string | null;
  readonly expires_at: Date;
  readonly created_at: Date;
}

export interface RevokeUserSessionByIdInput {
  readonly userId: bigint;
  readonly sessionId: string;
}

export interface OAuthUserRecord {
  readonly user_id: bigint;
  readonly user_name: string;
  readonly email: string;
  readonly role_type: user_role_type;
  readonly account_status: account_status;
}

export interface ResolveGoogleOAuthIdentityInput {
  readonly provider: AuthProvider;
  readonly providerAccountId: string;
  readonly email: string;
  readonly now?: Date | undefined;
}

export type ResolvedGoogleOAuthIdentityRecord =
  | {
      readonly outcome: 'authenticated';
      readonly linked: boolean;
      readonly user: OAuthUserRecord;
    }
  | {
      readonly outcome: 'signup_required';
      readonly purgedUserId?: bigint | undefined;
    };

export interface GoogleOAuthSignInResult {
  readonly response: GoogleOAuthSignInResponse;
  readonly session?: IssuedLoginSession | undefined;
}

export interface CreateOAuthUserLandlordInput {
  readonly ownerType: LandlordOwnerType;
  readonly businessName?: string | undefined;
  readonly businessPhone: string;
  readonly registrationNo?: string | undefined;
  readonly about?: string | undefined;
}

export interface CreateOAuthUserInput {
  readonly userName: string;
  readonly nationalId: string;
  readonly birthDate: Date;
  readonly gender: GenderType;
  readonly email: string;
  readonly roleType:
    typeof UserRoleType.STANDARD | typeof UserRoleType.LANDLORD;
  readonly provider: AuthProvider;
  readonly providerAccountId: string;
  readonly displayName: string;
  readonly profilePictureUrl?: string | undefined;
  readonly landlord?: CreateOAuthUserLandlordInput | undefined;
  readonly now?: Date | undefined;
}

export interface CompleteOAuthSignupResult {
  readonly response: GoogleOAuthAuthenticatedResponseDto;
  readonly session: IssuedLoginSession;
}

export interface LinkedOAuthAccountRecord {
  readonly provider: auth_provider;
  readonly provider_email: string | null;
  readonly created_at: Date;
  readonly last_used_at: Date | null;
}

export interface LinkOAuthAccountInput {
  readonly userId: bigint;
  readonly provider: AuthProvider;
  readonly providerAccountId: string;
  readonly providerEmail: string;
}

export interface UnlinkOAuthAccountInput {
  readonly userId: bigint;
  readonly provider: AuthProvider;
}

// =========================================================
// Service Workflow & Session Contracts
// =========================================================

export interface RequestSessionContext {
  readonly userAgent?: string | undefined;
  readonly ipAddress?: string | undefined;
}

export interface RefreshSessionInput extends RequestSessionContext {
  readonly refreshToken?: string | undefined;
  readonly sessionId?: string | undefined;
}

export interface LogoutSessionInput {
  readonly refreshToken?: string | undefined;
  readonly sessionId?: string | undefined;
}

export interface RevokeMySessionInput {
  readonly userId: string;
  readonly currentSessionId: string;
  readonly targetSessionId: string;
}

export interface RevokeMySessionResult {
  readonly revokedCurrentSession: boolean;
  readonly clearCookieOptions?: ClearSessionCookieOptions | undefined;
}

export interface IssueLoginSessionInput {
  readonly userId: bigint;
  readonly roleType: UserRoleType;
  readonly userAgent?: string | undefined;
  readonly ipAddress?: string | undefined;
}

export interface IssuedLoginSession {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly sessionId: string;
  readonly sessionExpiresAt: Date;
  readonly cookieOptions: RefreshTokenCookieOptions;
}

/** Claims encoded inside each signed JWT access token (`session_id` enables current-session tracking). */
export interface JwtAccessClaims {
  readonly sub: string;
  readonly user_id: string;
  readonly session_id: string;
  readonly roles: readonly UserRoleType[];
  readonly auth_time?: number | undefined;
}

export interface AuthSessionResponse<TResponse> {
  readonly response: TResponse;
  readonly session: IssuedLoginSession;
}

export type VerifyEmailResult = AuthSessionResponse<VerifyEmailResponseDto>;
export type LoginResult = AuthSessionResponse<LoginResponseDto>;
export type RefreshResult = AuthSessionResponse<RefreshResponseDto>;
export type { ClearSessionCookieOptions };
