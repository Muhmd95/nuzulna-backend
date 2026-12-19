import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type {
  account_status,
  Prisma,
  user_role_type,
} from '../../../../generated/prisma/client.js';
import { parsePrismaError } from '../../../../platform/database/prisma-error.mapper.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type {
  ActiveUserSessionRecord,
  CreatedRegisteredLandlordRecord,
  CreatedRegisteredUserRecord,
  CreatedUserSessionRecord,
  CreateOAuthUserInput,
  CreateRegisteredLandlordInput,
  CreateRegisteredUserInput,
  CreateUserSessionInput,
  IssuedPasswordResetTokenRecord,
  IssuePasswordResetTokenInput,
  LinkedOAuthAccountRecord,
  LinkOAuthAccountInput,
  LoginCredentialsRecord,
  OAuthUserRecord,
  PasswordCredentialsRecord,
  RecordFailedLoginAttemptInput,
  ReissuedVerificationOtpRecord,
  ReissueVerificationOtpInput,
  ResetPasswordRecord,
  ResetPasswordWithTokenInput,
  ResolvedGoogleOAuthIdentityRecord,
  ResolveGoogleOAuthIdentityInput,
  RevokedUserSessionRecord,
  RevokeUserSessionByIdInput,
  RevokeUserSessionInput,
  UnlinkOAuthAccountInput,
  UpdateUserPasswordHashInput,
  RotatedUserSessionRecord,
  RotateUserSessionInput,
  VerifiedUserRecord,
  VerifyUserEmailInput,
} from './auth.types.js';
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
          national_id: input.nationalId,
          birth_date: input.birthDate,
          gender: input.gender,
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
      mapAuthPersistenceError(error);
    }
  }

  async createRegisteredLandlord(
    input: CreateRegisteredLandlordInput,
  ): Promise<CreatedRegisteredLandlordRecord> {
    try {
      const tokenId = input.verificationTokenId ?? randomUUID();
      return await this.prisma.$transaction(async (tx) => {
        const user = await tx.users.create({
          data: {
            user_name: input.userName,
            national_id: input.nationalId,
            birth_date: input.birthDate,
            gender: input.gender,
            email: input.email,
            role_type: UserRoleType.LANDLORD,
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
        const landlord = await tx.landlords.create({
          data: {
            landlord_id: user.user_id,
            owner_type: input.ownerType,
            business_name: input.businessName ?? null,
            business_phone: input.businessPhone,
            registration_no: input.registrationNo ?? null,
            about: input.about ?? null,
          },
          select: {
            landlord_id: true,
            owner_type: true,
          },
        });
        return {
          ...user,
          ...landlord,
        };
      });
    } catch (error: unknown) {
      mapAuthPersistenceError(error);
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
      mapAuthPersistenceError(error);
    }
  }

  async createUserSession(
    input: CreateUserSessionInput,
  ): Promise<CreatedUserSessionRecord> {
    try {
      // trg_user_sessions_sync_login_credentials updates user_credentials atomically on INSERT
      return await this.prisma.user_sessions.create({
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
    } catch (error: unknown) {
      mapAuthPersistenceError(error);
    }
  }

  async rotateUserSession(
    input: RotateUserSessionInput,
  ): Promise<RotatedUserSessionRecord> {
    try {
      const rows = await this.prisma.$queryRaw<RotatedUserSessionRecord[]>`
        UPDATE user_sessions AS s
        SET
          refresh_token_hash = ${input.newRefreshTokenHash},
          expires_at = ${input.newExpiresAt}::timestamptz,
          user_agent = COALESCE(${input.userAgent ?? null}::varchar, s.user_agent),
          ip_address = COALESCE(${input.ipAddress ?? null}::inet, s.ip_address)
        FROM users AS u
        WHERE u.user_id = s.user_id
          AND s.refresh_token_hash = ${input.currentRefreshTokenHash}
          AND (${input.sessionId ?? null}::uuid IS NULL OR s.session_id = ${input.sessionId ?? null}::uuid)
          AND s.revoked_at IS NULL
          AND s.expires_at > now()
          AND u.account_status IN (
            ${AccountStatus.INCOMPLETE_PROFILE}::account_status,
            ${AccountStatus.ACTIVE}::account_status
          )
        RETURNING
          s.session_id::text AS session_id,
          u.user_id::text AS user_id,
          u.user_name::text AS user_name,
          u.email::text AS email,
          u.role_type::text AS role_type,
          u.account_status::text AS account_status,
          s.expires_at
      `;

      const rotated = rows[0];
      if (!rotated) {
        throw DomainError.unauthorized(
          'INVALID_OR_EXPIRED_SESSION',
          'Your session is invalid or has expired.',
        );
      }

      return rotated;
    } catch (error: unknown) {
      mapAuthPersistenceError(error);
    }
  }

  async revokeUserSession(
    input: RevokeUserSessionInput,
  ): Promise<RevokedUserSessionRecord> {
    try {
      const rows = await this.prisma.$queryRaw<RevokedUserSessionRecord[]>`
        UPDATE user_sessions
        SET revoked_at = now()
        WHERE refresh_token_hash = ${input.refreshTokenHash}
          AND (${input.sessionId ?? null}::uuid IS NULL OR session_id = ${input.sessionId ?? null}::uuid)
          AND revoked_at IS NULL
          AND expires_at > now()
        RETURNING
          session_id::text AS session_id,
          user_id::text AS user_id
      `;

      const revoked = rows[0];
      if (!revoked) {
        throw DomainError.unauthorized(
          'INVALID_OR_EXPIRED_SESSION',
          'Your session is invalid or has expired.',
        );
      }

      return revoked;
    } catch (error: unknown) {
      mapAuthPersistenceError(error);
    }
  }

  async findActiveUserSessions(
    userId: bigint,
  ): Promise<readonly ActiveUserSessionRecord[]> {
    return this.prisma.user_sessions.findMany({
      where: {
        user_id: userId,
        revoked_at: null,
        expires_at: { gt: new Date() },
      },
      orderBy: { created_at: 'desc' },
      select: {
        session_id: true,
        user_agent: true,
        ip_address: true,
        expires_at: true,
        created_at: true,
      },
    });
  }

  async revokeUserSessionById(
    input: RevokeUserSessionByIdInput,
  ): Promise<void> {
    try {
      const now = new Date();
      const result = await this.prisma.user_sessions.updateMany({
        where: {
          session_id: input.sessionId,
          user_id: input.userId,
          revoked_at: null,
          expires_at: { gt: now },
        },
        data: {
          revoked_at: now,
        },
      });

      if (result.count !== 1) {
        throw DomainError.notFound(
          'SESSION_NOT_FOUND',
          'Active session not found.',
        );
      }
    } catch (error: unknown) {
      mapAuthPersistenceError(error);
    }
  }

  async revokeAllUserSessions(userId: bigint): Promise<number> {
    try {
      const now = new Date();
      const result = await this.prisma.user_sessions.updateMany({
        where: {
          user_id: userId,
          revoked_at: null,
          expires_at: { gt: now },
        },
        data: {
          revoked_at: now,
        },
      });

      return result.count;
    } catch (error: unknown) {
      mapAuthPersistenceError(error);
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
      mapAuthPersistenceError(error);
    }
  }

  async createOAuthUser(input: CreateOAuthUserInput): Promise<OAuthUserRecord> {
    try {
      const now = input.now ?? new Date();
      return await this.prisma.users.create({
        data: {
          user_name: input.userName,
          national_id: input.nationalId,
          birth_date: input.birthDate,
          gender: input.gender,
          email: input.email,
          email_verified_at: now,
          role_type: input.roleType,
          account_status: AccountStatus.ACTIVE,
          oauth_accounts: {
            create: {
              provider: input.provider,
              provider_account_id: input.providerAccountId,
              provider_email: input.email,
              last_used_at: now,
            },
          },
          profiles: {
            create: {
              display_name: input.displayName,
              profile_picture_url: input.profilePictureUrl ?? null,
            },
          },
          ...(input.landlord
            ? {
                landlords: {
                  create: {
                    owner_type: input.landlord.ownerType,
                    business_name: input.landlord.businessName ?? null,
                    business_phone: input.landlord.businessPhone,
                    registration_no: input.landlord.registrationNo ?? null,
                    about: input.landlord.about ?? null,
                  },
                },
              }
            : {}),
        },
        select: {
          user_id: true,
          user_name: true,
          email: true,
          role_type: true,
          account_status: true,
        },
      });
    } catch (error: unknown) {
      mapAuthPersistenceError(error);
    }
  }

  async purgeStalePendingUsers(cutoff: Date): Promise<number> {
    const result = await this.prisma.users.deleteMany({
      where: {
        account_status: AccountStatus.PENDING_VERIFICATION,
        created_at: { lt: cutoff },
      },
    });
    return result.count;
  }

  async resolveGoogleOAuthIdentity(
    input: ResolveGoogleOAuthIdentityInput,
  ): Promise<ResolvedGoogleOAuthIdentityRecord> {
    try {
      const now = input.now ?? new Date();

      const rows = await this.prisma.$queryRaw<OAuthResolutionRow[]>`
        WITH updated_oauth AS (
          UPDATE oauth_accounts oa
          SET provider_email = ${input.email}::citext,
              last_used_at = ${now}
          FROM users u
          WHERE oa.user_id = u.user_id
            AND oa.provider = ${input.provider}::auth_provider
            AND oa.provider_account_id = ${input.providerAccountId}
            AND u.account_status IN (
              'active'::account_status,
              'incomplete_profile'::account_status
            )
          RETURNING
            'oauth_updated'::text AS match_type,
            u.user_id,
            u.user_name,
            u.email::text AS email,
            u.email_verified_at,
            u.role_type,
            u.account_status
        )
        SELECT * FROM updated_oauth
        UNION ALL
        SELECT
          'oauth_blocked'::text AS match_type,
          u.user_id,
          u.user_name,
          u.email::text AS email,
          u.email_verified_at,
          u.role_type,
          u.account_status
        FROM oauth_accounts oa
        JOIN users u ON u.user_id = oa.user_id
        WHERE oa.provider = ${input.provider}::auth_provider
          AND oa.provider_account_id = ${input.providerAccountId}
          AND NOT EXISTS (SELECT 1 FROM updated_oauth)
        UNION ALL
        SELECT
          'email'::text AS match_type,
          u.user_id,
          u.user_name,
          u.email::text AS email,
          u.email_verified_at,
          u.role_type,
          u.account_status
        FROM users u
        WHERE u.email = ${input.email}::citext
          AND NOT EXISTS (SELECT 1 FROM updated_oauth)
      `;

      const oauthUpdated = rows.find(
        (row) => row.match_type === 'oauth_updated',
      );
      if (oauthUpdated) {
        return {
          outcome: 'authenticated',
          linked: false,
          user: toOAuthUserRecord(oauthUpdated),
        };
      }

      const oauthBlocked = rows.find(
        (row) => row.match_type === 'oauth_blocked',
      );
      if (oauthBlocked) {
        if (
          oauthBlocked.account_status === AccountStatus.PENDING_VERIFICATION
        ) {
          throw DomainError.forbidden(
            'EMAIL_NOT_VERIFIED',
            'Please verify your email before logging in.',
          );
        }
        throw DomainError.forbidden(
          'ACCOUNT_UNAVAILABLE',
          'This account is not allowed to sign in.',
        );
      }

      const emailMatch = rows.find((row) => row.match_type === 'email');
      if (!emailMatch) {
        return { outcome: 'signup_required' };
      }

      if (emailMatch.account_status === AccountStatus.PENDING_VERIFICATION) {
        const deleted = await this.prisma.users.deleteMany({
          where: {
            user_id: emailMatch.user_id,
            account_status: AccountStatus.PENDING_VERIFICATION,
          },
        });
        if (deleted.count !== 1) {
          throw DomainError.conflict(
            'EMAIL_ALREADY_EXISTS',
            'An account with this email already exists.',
            { field: 'email' },
          );
        }
        return {
          outcome: 'signup_required',
          purgedUserId: emailMatch.user_id,
        };
      }

      if (
        emailMatch.account_status === AccountStatus.ACTIVE ||
        emailMatch.account_status === AccountStatus.INCOMPLETE_PROFILE
      ) {
        if (!emailMatch.email_verified_at) {
          throw DomainError.forbidden(
            'EMAIL_NOT_VERIFIED',
            'Please verify your email before logging in.',
          );
        }

        await this.prisma.oauth_accounts.create({
          data: {
            user_id: emailMatch.user_id,
            provider: input.provider,
            provider_account_id: input.providerAccountId,
            provider_email: input.email,
            last_used_at: now,
          },
        });

        return {
          outcome: 'authenticated',
          linked: true,
          user: toOAuthUserRecord(emailMatch),
        };
      }

      throw DomainError.forbidden(
        'ACCOUNT_UNAVAILABLE',
        'This account is not allowed to sign in.',
      );
    } catch (error: unknown) {
      mapAuthPersistenceError(error);
    }
  }

  async findLinkedOAuthAccounts(
    userId: bigint,
  ): Promise<LinkedOAuthAccountRecord[]> {
    return this.prisma.oauth_accounts.findMany({
      where: { user_id: userId },
      orderBy: [{ created_at: 'asc' }, { oauth_id: 'asc' }],
      select: {
        provider: true,
        provider_email: true,
        created_at: true,
        last_used_at: true,
      },
    });
  }

  async linkOAuthAccount(
    input: LinkOAuthAccountInput,
  ): Promise<LinkedOAuthAccountRecord[]> {
    try {
      const existing = await this.prisma.oauth_accounts.findUnique({
        where: {
          provider_provider_account_id: {
            provider: input.provider,
            provider_account_id: input.providerAccountId,
          },
        },
        select: {
          oauth_id: true,
          user_id: true,
        },
      });

      if (existing) {
        if (existing.user_id !== input.userId) {
          throw DomainError.conflict(
            'OAUTH_IDENTITY_ALREADY_LINKED',
            'This Google account is already linked to an account.',
          );
        }

        await this.prisma.oauth_accounts.update({
          where: { oauth_id: existing.oauth_id },
          data: { provider_email: input.providerEmail },
        });

        return this.findLinkedOAuthAccounts(input.userId);
      }

      await this.prisma.oauth_accounts.create({
        data: {
          user_id: input.userId,
          provider: input.provider,
          provider_account_id: input.providerAccountId,
          provider_email: input.providerEmail,
        },
      });

      return this.findLinkedOAuthAccounts(input.userId);
    } catch (error: unknown) {
      mapAuthPersistenceError(error);
    }
  }

  async unlinkOAuthAccount(input: UnlinkOAuthAccountInput): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<Array<{ user_id: bigint }>>`
          SELECT user_id
          FROM users
          WHERE user_id = ${input.userId}
          FOR UPDATE
        `;
        if (locked.length === 0) {
          throw DomainError.notFound(
            'USER_NOT_FOUND',
            'User account not found.',
          );
        }

        const [stats] = await tx.$queryRaw<
          Array<{
            has_password: boolean;
            oauth_count: number;
            has_target_provider: boolean;
          }>
        >`
          SELECT
            EXISTS (SELECT 1 FROM user_credentials WHERE user_id = ${input.userId}) AS has_password,
            COUNT(*)::int AS oauth_count,
            COALESCE(BOOL_OR(provider = ${input.provider}::auth_provider), false) AS has_target_provider
          FROM oauth_accounts
          WHERE user_id = ${input.userId}
        `;

        if (!stats?.has_target_provider) {
          throw DomainError.notFound(
            'OAUTH_ACCOUNT_NOT_FOUND',
            'This provider is not linked to your account.',
          );
        }

        const remainingMethods =
          (stats.has_password ? 1 : 0) + (stats.oauth_count - 1);
        if (remainingMethods < 1) {
          throw DomainError.conflict(
            'LAST_LOGIN_METHOD',
            'Cannot unlink your only sign-in method. Set a password first.',
          );
        }

        await tx.oauth_accounts.delete({
          where: {
            user_id_provider: {
              user_id: input.userId,
              provider: input.provider,
            },
          },
        });
      });
    } catch (error: unknown) {
      mapAuthPersistenceError(error);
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
          },
        });

        if (
          !user ||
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
      mapAuthPersistenceError(error);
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

        const user = await tx.users.findUnique({
          where: { user_id },
          select: { account_status: true },
        });
        if (
          !user ||
          (user.account_status !== AccountStatus.INCOMPLETE_PROFILE &&
            user.account_status !== AccountStatus.ACTIVE)
        ) {
          throw DomainError.forbidden(
            'PASSWORD_RESET_UNAVAILABLE',
            'Password reset is not available for this account.',
          );
        }

        await tx.user_credentials.upsert({
          where: { user_id },
          update: {
            password_hash: input.newPasswordHash,
            password_changed_at: now,
            failed_attempts: 0,
            last_failed_at: null,
            locked_until: null,
          },
          create: {
            user_id,
            password_hash: input.newPasswordHash,
            password_changed_at: now,
          },
        });

        // Explicit revocation covers first-time credential creation (INSERT),
        // because trg_user_credentials_revoke_sessions_on_password_change only fires on UPDATE.
        await tx.user_sessions.updateMany({
          where: { user_id, revoked_at: null },
          data: { revoked_at: now },
        });

        return { user_id };
      });
    } catch (error: unknown) {
      mapAuthPersistenceError(error);
    }
  }

  async findPasswordCredentialsByUserId(
    userId: bigint,
  ): Promise<PasswordCredentialsRecord | null> {
    return this.prisma.users.findUnique({
      where: { user_id: userId },
      select: {
        user_id: true,
        account_status: true,
        user_credentials: {
          select: {
            password_hash: true,
          },
        },
      },
    });
  }

  async updateUserPasswordHash(
    input: UpdateUserPasswordHashInput,
  ): Promise<void> {
    try {
      const updated = await this.prisma.user_credentials.updateMany({
        where: {
          user_id: input.userId,
          password_hash: input.expectedPasswordHash,
          users: {
            account_status: {
              in: [AccountStatus.ACTIVE, AccountStatus.INCOMPLETE_PROFILE],
            },
          },
        },
        data: {
          password_hash: input.newPasswordHash,
          password_changed_at: input.changedAt,
          failed_attempts: 0,
          last_failed_at: null,
          locked_until: null,
          updated_at: input.changedAt,
        },
      });

      if (updated.count !== 1) {
        throw DomainError.conflict(
          'PASSWORD_CHANGE_CONFLICT',
          'Password could not be changed because the account state or credentials changed. Please try again.',
        );
      }
    } catch (error: unknown) {
      mapAuthPersistenceError(error);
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

interface OAuthResolutionRow {
  readonly match_type: 'oauth_updated' | 'oauth_blocked' | 'email';
  readonly user_id: bigint;
  readonly user_name: string;
  readonly email: string;
  readonly email_verified_at: Date | null;
  readonly role_type: user_role_type;
  readonly account_status: account_status;
}

function toOAuthUserRecord(row: OAuthResolutionRow) {
  return {
    user_id: row.user_id,
    user_name: row.user_name,
    email: row.email,
    role_type: row.role_type,
    account_status: row.account_status,
  };
}

function mapAuthPersistenceError(error: unknown): never {
  if (error instanceof DomainError) {
    throw error;
  }

  const dbError = parsePrismaError(error);
  if (!dbError) {
    throw error;
  }

  if (dbError.kind === 'UNIQUE') {
    if (dbError.target.includes('email')) {
      throw DomainError.conflict(
        'EMAIL_ALREADY_EXISTS',
        'An account with this email already exists.',
        { field: 'email' },
      );
    }
    if (dbError.target.includes('user_name')) {
      throw DomainError.conflict(
        'USERNAME_ALREADY_EXISTS',
        'This username is already taken.',
        { field: 'user_name' },
      );
    }
    if (dbError.target.includes('national_id')) {
      throw DomainError.conflict(
        'NATIONAL_ID_ALREADY_EXISTS',
        'An account with this national ID already exists.',
        { field: 'national_id' },
      );
    }
    if (dbError.target.includes('registration_no')) {
      throw DomainError.conflict(
        'REGISTRATION_NO_ALREADY_EXISTS',
        'A landlord with this registration number already exists.',
        { field: 'registration_no' },
      );
    }
    if (
      dbError.target.includes('provider_account_id') ||
      dbError.target.includes('uq_oauth_provider_sub')
    ) {
      throw DomainError.conflict(
        'OAUTH_IDENTITY_ALREADY_LINKED',
        'This Google account is already linked to an account.',
      );
    }
    if (
      dbError.target.includes('uq_oauth_user_provider') ||
      (dbError.target.includes('user_id') &&
        dbError.target.includes('provider'))
    ) {
      throw DomainError.conflict(
        'PROVIDER_ALREADY_LINKED',
        'A different Google account is already linked to this user.',
      );
    }
    throw DomainError.conflict(
      'CONFLICT',
      'A conflicting record already exists.',
    );
  }

  if (dbError.kind === 'FOREIGN_KEY') {
    throw DomainError.notFound('USER_NOT_FOUND', 'User account not found.');
  }

  if (dbError.kind === 'CHECK') {
    throw DomainError.validation(
      'CONSTRAINT_VIOLATION',
      'Input violates database constraints.',
    );
  }

  throw error;
}
