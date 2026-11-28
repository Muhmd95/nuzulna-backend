import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type {
  CreatedRegisteredUserRecord,
  CreatedUserSessionRecord,
  CreateRegisteredUserInput,
  CreateUserSessionInput,
  IssuedPasswordResetTokenRecord,
  IssuePasswordResetTokenInput,
  LoginCredentialsRecord,
  RecordFailedLoginAttemptInput,
  ReissuedVerificationOtpRecord,
  ReissueVerificationOtpInput,
  ResetPasswordRecord,
  ResetPasswordWithTokenInput,
  VerifiedUserRecord,
  VerifyUserEmailInput,
} from './authentication.types.js';
import { verifyOtp } from './domain/auth-crypto.js';
import {
  AccountStatus,
  UserRoleType,
  VerificationPurpose,
} from './domain/identity.enums.js';

@Injectable()
export class AuthenticationRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  async createRegisteredUser(
    input: CreateRegisteredUserInput,
  ): Promise<CreatedRegisteredUserRecord> {
    try {
      const tokenId = input.verificationTokenId ?? randomUUID();
      return await this.prisma.users.create({
        data: {
          user_name: input.userName,
          email: input.email,
          role_type: UserRoleType.STANDARD,
          account_status: AccountStatus.PENDING_VERIFICATION,
          user_credentials: {
            create: {
              password_hash: input.passwordHash,
            },
          },
          verification_tokens: {
            create: {
              token_id: tokenId,
              target_email: input.email,
              purpose: VerificationPurpose.ACCOUNT_EMAIL,
              code_hash: input.verificationCodeHash,
              expires_at: input.verificationExpiresAt,
            },
          },
        },
        select: {
          user_id: true,
          user_name: true,
          email: true,
          role_type: true,
          account_status: true,
          created_at: true,
        },
      });
    } catch (error: unknown) {
      mapCreateUserPersistenceError(error);
    }
  }

  async verifyUserEmail(
    input: VerifyUserEmailInput,
  ): Promise<VerifiedUserRecord> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const now = new Date();
        const { user_id } = await this.consumeVerificationTokenInTx(tx, {
          purpose: VerificationPurpose.ACCOUNT_EMAIL,
          targetEmail: input.email,
          otp: input.otp,
          now,
        });

        const existingUser = await tx.users.findUnique({
          where: { user_id },
          select: { account_status: true },
        });
        if (!existingUser) {
          throw DomainError.notFound(
            'USER_NOT_FOUND',
            'User account not found.',
          );
        }
        if (
          existingUser.account_status !== AccountStatus.PENDING_VERIFICATION
        ) {
          throw DomainError.conflict(
            'ACCOUNT_ALREADY_VERIFIED',
            'This account has already been verified.',
          );
        }

        const updatedUser = await tx.users.update({
          where: { user_id },
          data: {
            account_status: AccountStatus.INCOMPLETE_PROFILE,
            email_verified_at: now,
          },
          select: {
            user_id: true,
            user_name: true,
            email: true,
            role_type: true,
            account_status: true,
          },
        });

        return {
          ...updatedUser,
          verified_at: now,
        };
      });
    } catch (error: unknown) {
      if (error instanceof DomainError) {
        throw error;
      }
      mapVerifyEmailPersistenceError(error);
    }
  }

  async createUserSession(
    input: CreateUserSessionInput,
  ): Promise<CreatedUserSessionRecord> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const session = await tx.user_sessions.create({
          data: {
            session_id: input.sessionId,
            user_id: input.userId,
            refresh_token_hash: input.refreshTokenHash,
            expires_at: input.expiresAt,
            user_agent: input.userAgent ?? null,
            ip_address: input.ipAddress ?? null,
          },
          select: {
            session_id: true,
            user_id: true,
            expires_at: true,
            created_at: true,
          },
        });

        await tx.user_credentials.updateMany({
          where: { user_id: input.userId },
          data: {
            last_login_at: new Date(),
            failed_attempts: 0,
            locked_until: null,
          },
        });

        return session;
      });
    } catch (error: unknown) {
      mapSessionPersistenceError(error);
    }
  }

  async reissueVerificationOtp(
    input: ReissueVerificationOtpInput,
  ): Promise<ReissuedVerificationOtpRecord> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const now = new Date();
        const user = await tx.users.findUnique({
          where: { email: input.email },
          select: {
            user_id: true,
            user_name: true,
            email: true,
            account_status: true,
          },
        });

        if (!user) {
          throw DomainError.notFound(
            'USER_NOT_FOUND',
            'No account found with this email.',
          );
        }

        if (user.account_status !== AccountStatus.PENDING_VERIFICATION) {
          throw DomainError.conflict(
            'ACCOUNT_ALREADY_VERIFIED',
            'This account is not awaiting email verification.',
          );
        }

        await this.replacePendingVerificationTokenInTx(tx, {
          userId: user.user_id,
          targetEmail: user.email,
          purpose: VerificationPurpose.ACCOUNT_EMAIL,
          tokenId: input.verificationTokenId,
          codeHash: input.verificationCodeHash,
          expiresAt: input.verificationExpiresAt,
          now,
        });

        return {
          user_id: user.user_id,
          user_name: user.user_name,
          email: user.email,
        };
      });
    } catch (error: unknown) {
      if (error instanceof DomainError) {
        throw error;
      }
      mapResendOtpPersistenceError(error);
    }
  }

  async findLoginCredentialsByEmail(
    email: string,
  ): Promise<LoginCredentialsRecord | null> {
    return this.prisma.users.findUnique({
      where: { email },
      select: {
        user_id: true,
        user_name: true,
        email: true,
        role_type: true,
        account_status: true,
        user_credentials: {
          select: {
            password_hash: true,
            failed_attempts: true,
            locked_until: true,
          },
        },
      },
    });
  }

  async recordFailedLoginAttempt(
    input: RecordFailedLoginAttemptInput,
  ): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE user_credentials
      SET
        failed_attempts = CASE
          WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1
          ELSE failed_attempts + 1
        END,
        last_failed_at = now(),
        locked_until = CASE
          WHEN (
            CASE
              WHEN locked_until IS NOT NULL AND locked_until <= now() THEN 1
              ELSE failed_attempts + 1
            END
          ) >= ${input.maxFailedAttempts}::int
            THEN now() + make_interval(mins => ${input.lockMinutes}::int)
          WHEN locked_until IS NOT NULL AND locked_until <= now()
            THEN NULL
          ELSE locked_until
        END
      WHERE user_id = ${input.userId}::bigint
    `;
  }

  async issuePasswordResetToken(
    input: IssuePasswordResetTokenInput,
  ): Promise<IssuedPasswordResetTokenRecord | null> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const now = new Date();
        const user = await tx.users.findUnique({
          where: { email: input.email },
          select: {
            user_id: true,
            user_name: true,
            email: true,
            account_status: true,
            user_credentials: {
              select: { user_id: true },
            },
          },
        });

        if (
          !user ||
          !user.user_credentials ||
          (user.account_status !== AccountStatus.INCOMPLETE_PROFILE &&
            user.account_status !== AccountStatus.ACTIVE)
        ) {
          return null;
        }

        await this.replacePendingVerificationTokenInTx(tx, {
          userId: user.user_id,
          targetEmail: user.email,
          purpose: VerificationPurpose.PASSWORD_RESET,
          tokenId: input.tokenId,
          codeHash: input.tokenHash,
          expiresAt: input.expiresAt,
          now,
        });

        return {
          user_id: user.user_id,
          user_name: user.user_name,
          email: user.email,
        };
      });
    } catch (error: unknown) {
      if (error instanceof DomainError) {
        throw error;
      }
      mapResendOtpPersistenceError(error);
    }
  }

  async resetPasswordWithToken(
    input: ResetPasswordWithTokenInput,
  ): Promise<ResetPasswordRecord> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const now = new Date();
        const { user_id } = await this.consumeVerificationTokenInTx(tx, {
          purpose: VerificationPurpose.PASSWORD_RESET,
          tokenHash: input.tokenHash,
          now,
        });

        const updatedCredentials = await tx.user_credentials.updateMany({
          where: { user_id },
          data: {
            password_hash: input.newPasswordHash,
            password_changed_at: now,
            failed_attempts: 0,
            last_failed_at: null,
            locked_until: null,
          },
        });
        if (updatedCredentials.count !== 1) {
          throw DomainError.forbidden(
            'PASSWORD_RESET_UNAVAILABLE',
            'Password reset is not available for this account.',
          );
        }

        await tx.user_sessions.updateMany({
          where: {
            user_id,
            revoked_at: null,
          },
          data: {
            revoked_at: now,
          },
        });

        return { user_id };
      });
    } catch (error: unknown) {
      if (error instanceof DomainError) {
        throw error;
      }
      mapVerifyEmailPersistenceError(error);
    }
  }

  private async consumeVerificationTokenInTx(
    tx: Prisma.TransactionClient,
    input: {
      readonly purpose: VerificationPurpose;
      readonly now: Date;
      readonly targetEmail?: string;
      readonly otp?: string;
      readonly tokenHash?: string;
    },
  ): Promise<{ readonly user_id: bigint }> {
    const tokenRecord = await tx.verification_tokens.findFirst({
      where: {
        ...(input.targetEmail !== undefined
          ? { target_email: input.targetEmail }
          : {}),
        ...(input.tokenHash !== undefined
          ? { code_hash: input.tokenHash }
          : {}),
        purpose: input.purpose,
        expires_at: { gt: input.now },
        consumed_at: null,
      },
      orderBy: { created_at: 'desc' },
      select: {
        token_id: true,
        user_id: true,
        code_hash: true,
      },
    });

    const isInvalid =
      !tokenRecord ||
      (input.otp !== undefined && !verifyOtp(input.otp, tokenRecord.code_hash));

    if (isInvalid) {
      throw DomainError.unauthorized(
        input.otp !== undefined
          ? 'INVALID_OR_EXPIRED_OTP'
          : 'INVALID_OR_EXPIRED_RESET_TOKEN',
        input.otp !== undefined
          ? 'The provided OTP is invalid or has expired.'
          : 'The password reset token is invalid or has expired.',
      );
    }

    const consumedResult = await tx.verification_tokens.updateMany({
      where: {
        token_id: tokenRecord.token_id,
        consumed_at: null,
      },
      data: { consumed_at: input.now },
    });
    if (consumedResult.count !== 1) {
      throw DomainError.unauthorized(
        input.otp !== undefined
          ? 'INVALID_OR_EXPIRED_OTP'
          : 'INVALID_OR_EXPIRED_RESET_TOKEN',
        input.otp !== undefined
          ? 'The provided OTP is invalid or has expired.'
          : 'The password reset token is invalid or has expired.',
      );
    }

    return { user_id: tokenRecord.user_id };
  }

  private async replacePendingVerificationTokenInTx(
    tx: Prisma.TransactionClient,
    input: {
      readonly userId: bigint;
      readonly targetEmail: string;
      readonly purpose: VerificationPurpose;
      readonly tokenId?: string | undefined;
      readonly codeHash: string;
      readonly expiresAt: Date;
      readonly now: Date;
    },
  ): Promise<void> {
    await tx.verification_tokens.updateMany({
      where: {
        user_id: input.userId,
        purpose: input.purpose,
        consumed_at: null,
      },
      data: {
        consumed_at: input.now,
      },
    });

    await tx.verification_tokens.create({
      data: {
        token_id: input.tokenId ?? randomUUID(),
        user_id: input.userId,
        target_email: input.targetEmail,
        purpose: input.purpose,
        code_hash: input.codeHash,
        expires_at: input.expiresAt,
      },
    });
  }
}

interface DriverAdapterCause {
  readonly code?: string;
  readonly constraint?: string;
  readonly detail?: string;
  readonly originalCode?: string;
  readonly originalMessage?: string;
}

interface PersistenceErrorShape {
  readonly code?: string;
  readonly message?: string;
  readonly meta?: {
    readonly target?: unknown;
    readonly code?: string;
    readonly driverAdapterError?: {
      readonly cause?: DriverAdapterCause;
    };
  };
}

function extractPersistenceContext(error: unknown): {
  prismaCode: string | undefined;
  pgCode: string | undefined;
  contextText: string;
} | null {
  if (typeof error !== 'object' || error === null) {
    return null;
  }

  const err = error as PersistenceErrorShape;
  const driverCause = err.meta?.driverAdapterError?.cause;
  const pgCode =
    driverCause?.originalCode ?? driverCause?.code ?? err.meta?.code;
  const contextText = [
    stringifyUnknown(err.meta?.target),
    driverCause?.constraint ?? '',
    driverCause?.detail ?? '',
    driverCause?.originalMessage ?? '',
    err.message ?? '',
  ]
    .join(' ')
    .toLowerCase();

  return { prismaCode: err.code, pgCode, contextText };
}

function mapCreateUserPersistenceError(error: unknown): never {
  const ctx = extractPersistenceContext(error);
  if (!ctx) throw error;

  if (ctx.prismaCode === 'P2002' || ctx.pgCode === '23505') {
    if (
      ctx.contextText.includes('uq_users_email') ||
      ctx.contextText.includes('email')
    ) {
      throw DomainError.conflict(
        'EMAIL_ALREADY_EXISTS',
        'An account with this email already exists.',
        { field: 'email' },
      );
    }

    if (
      ctx.contextText.includes('uq_users_user_name') ||
      ctx.contextText.includes('user_name')
    ) {
      throw DomainError.conflict(
        'USERNAME_ALREADY_EXISTS',
        'This username is already taken.',
        { field: 'user_name' },
      );
    }

    throw DomainError.conflict(
      'ACCOUNT_ALREADY_EXISTS',
      'An account with these details already exists.',
    );
  }

  if (ctx.pgCode === '23514') {
    throw DomainError.validation(
      'USER_CONSTRAINT_VIOLATION',
      'User registration data violates database constraints.',
    );
  }

  throw error;
}

function mapVerifyEmailPersistenceError(error: unknown): never {
  const ctx = extractPersistenceContext(error);
  if (!ctx) throw error;

  if (ctx.prismaCode === 'P2025') {
    throw DomainError.unauthorized(
      'INVALID_OR_EXPIRED_OTP',
      'The provided OTP is invalid or has expired.',
    );
  }

  if (ctx.pgCode === '23514') {
    throw DomainError.validation(
      'VERIFICATION_CONSTRAINT_VIOLATION',
      'Email verification violates database constraints.',
    );
  }

  throw error;
}

function mapSessionPersistenceError(error: unknown): never {
  const ctx = extractPersistenceContext(error);
  if (!ctx) throw error;

  if (ctx.prismaCode === 'P2002' || ctx.pgCode === '23505') {
    throw DomainError.conflict(
      'SESSION_CONFLICT',
      'Session token already exists.',
    );
  }

  if (ctx.prismaCode === 'P2003' || ctx.pgCode === '23503') {
    throw DomainError.notFound('USER_NOT_FOUND', 'User account not found.');
  }

  if (ctx.pgCode === '23514') {
    throw DomainError.validation(
      'SESSION_CONSTRAINT_VIOLATION',
      'Session data violates database constraints.',
    );
  }

  throw error;
}

function mapResendOtpPersistenceError(error: unknown): never {
  const ctx = extractPersistenceContext(error);
  if (!ctx) throw error;

  if (ctx.prismaCode === 'P2003' || ctx.pgCode === '23503') {
    throw DomainError.notFound('USER_NOT_FOUND', 'User account not found.');
  }

  if (ctx.pgCode === '23514') {
    throw DomainError.validation(
      'VERIFICATION_CONSTRAINT_VIOLATION',
      'Verification token violates database constraints.',
    );
  }

  throw error;
}

function stringifyUnknown(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(String).join(',');
  return '';
}
