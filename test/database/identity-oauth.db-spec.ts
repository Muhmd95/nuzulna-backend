import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthenticationRepository } from '../../src/modules/identity/internal/auth/auth.repository.js';
import {
  hashPassword,
  hashSha256Hex,
} from '../../src/modules/identity/internal/auth/domain/auth-crypto.js';
import { AuthProvider } from '../../src/modules/identity/internal/auth/domain/identity.enums.js';
import type { ConfigurationService } from '../../src/platform/configuration/configuration.service.js';
import { PrismaService } from '../../src/platform/database/prisma.service.js';
import { unique, uniqueNationalId } from './support/db.js';

class RollbackTransactionSignal extends Error {
  constructor() {
    super('ROLLBACK_TEST_TRANSACTION');
  }
}

describe('AuthenticationRepository Google OAuth resolution (Neon PostgreSQL)', () => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL must be set to run database tests.');
  }

  const prisma = new PrismaService({
    databaseUrl,
    dbPoolMax: 5,
    dbPoolIdleTimeoutMs: 10_000,
    dbPoolConnectionTimeoutMs: 10_000,
  } as ConfigurationService);

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.onModuleDestroy();
  });

  async function inRolledBackTx(
    fn: (
      repo: AuthenticationRepository,
      tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
    ) => Promise<void>,
  ): Promise<void> {
    try {
      await prisma.$transaction(
        async (tx) => {
          const txProxy = new Proxy(tx, {
            get(target, prop, receiver) {
              if (prop === '$transaction') {
                return async (
                  callback: (innerTx: typeof tx) => Promise<unknown>,
                ) => callback(tx);
              }
              return Reflect.get(target, prop, receiver);
            },
          }) as unknown as PrismaService;
          const repo = new AuthenticationRepository(txProxy);
          await fn(repo, tx);
          throw new RollbackTransactionSignal();
        },
        { maxWait: 10_000, timeout: 15_000 },
      );
    } catch (error: unknown) {
      if (error instanceof RollbackTransactionSignal) {
        return;
      }
      throw error;
    }
  }

  it('Case 1 & 9: logs in returning active/incomplete OAuth user by sub, updates last_used_at & provider_email, keeps users.email unchanged', async () => {
    await inRolledBackTx(async (repo, tx) => {
      const suffix = unique('oauth_ret');
      const originalEmail = `${suffix}@example.test`;
      const changedGoogleEmail = `${suffix}_new@gmail.com`;
      const sub = `sub_${suffix}`;
      const now = new Date('2026-12-19T22:00:00.000Z');

      const user = await tx.users.create({
        data: {
          user_name: suffix,
          email: originalEmail,
          national_id: uniqueNationalId(),
          email_verified_at: new Date('2026-12-01T00:00:00.000Z'),
          account_status: 'incomplete_profile',
          oauth_accounts: {
            create: {
              provider: AuthProvider.GOOGLE,
              provider_account_id: sub,
              provider_email: originalEmail,
            },
          },
        },
        select: { user_id: true },
      });

      const resolved = await repo.resolveGoogleOAuthIdentity({
        provider: AuthProvider.GOOGLE,
        providerAccountId: sub,
        email: changedGoogleEmail,
        now,
      });

      expect(resolved).toEqual({
        outcome: 'authenticated',
        linked: false,
        user: {
          user_id: user.user_id,
          user_name: suffix,
          email: originalEmail,
          role_type: 'standard',
          account_status: 'incomplete_profile',
        },
      });

      const updatedOAuth = await tx.oauth_accounts.findUnique({
        where: {
          provider_provider_account_id: {
            provider: AuthProvider.GOOGLE,
            provider_account_id: sub,
          },
        },
        select: { provider_email: true, last_used_at: true },
      });
      expect(updatedOAuth?.provider_email).toBe(changedGoogleEmail);
      expect(updatedOAuth?.last_used_at?.toISOString()).toBe(now.toISOString());

      const reloadedUser = await tx.users.findUnique({
        where: { user_id: user.user_id },
        select: { email: true },
      });
      expect(reloadedUser?.email).toBe(originalEmail);
    });
  });

  it('Case 2: rejects returning suspended or deactivated OAuth user with ACCOUNT_UNAVAILABLE', async () => {
    await inRolledBackTx(async (repo, tx) => {
      for (const status of ['suspended', 'deactivated'] as const) {
        const suffix = unique(`oauth_${status}`);
        const sub = `sub_${suffix}`;
        await tx.users.create({
          data: {
            user_name: suffix,
            email: `${suffix}@example.test`,
            national_id: uniqueNationalId(),
            email_verified_at: new Date(),
            account_status: status,
            oauth_accounts: {
              create: {
                provider: AuthProvider.GOOGLE,
                provider_account_id: sub,
              },
            },
          },
        });

        await expect(
          repo.resolveGoogleOAuthIdentity({
            provider: AuthProvider.GOOGLE,
            providerAccountId: sub,
            email: `${suffix}@example.test`,
          }),
        ).rejects.toMatchObject({
          code: 'ACCOUNT_UNAVAILABLE',
          category: 'FORBIDDEN',
        });
      }
    });
  });

  it('Case 5: returns signup_required when sub and email are unknown', async () => {
    await inRolledBackTx(async (repo) => {
      const suffix = unique('oauth_new');
      const resolved = await repo.resolveGoogleOAuthIdentity({
        provider: AuthProvider.GOOGLE,
        providerAccountId: `sub_${suffix}`,
        email: `${suffix}@gmail.com`,
      });

      expect(resolved).toEqual({ outcome: 'signup_required' });
    });
  });

  it('Case 6: auto-links verified existing user and rejects a conflicting second Google sub with PROVIDER_ALREADY_LINKED', async () => {
    await inRolledBackTx(async (repo, tx) => {
      const suffix = unique('oauth_link');
      const email = `${suffix}@example.test`;
      const firstSub = `sub1_${suffix}`;
      const secondSub = `sub2_${suffix}`;

      const user = await tx.users.create({
        data: {
          user_name: suffix,
          email,
          national_id: uniqueNationalId(),
          email_verified_at: new Date(),
          account_status: 'active',
        },
        select: { user_id: true },
      });

      const resolved = await repo.resolveGoogleOAuthIdentity({
        provider: AuthProvider.GOOGLE,
        providerAccountId: firstSub,
        email,
      });

      expect(resolved.outcome).toBe('authenticated');
      if (resolved.outcome === 'authenticated') {
        expect(resolved.linked).toBe(true);
        expect(resolved.user.user_id).toBe(user.user_id);
      }

      const oauthRow = await tx.oauth_accounts.findUnique({
        where: {
          provider_provider_account_id: {
            provider: AuthProvider.GOOGLE,
            provider_account_id: firstSub,
          },
        },
      });
      expect(oauthRow?.user_id).toBe(user.user_id);

      await tx.$executeRawUnsafe('SAVEPOINT sp_conflict_provider');
      try {
        await expect(
          repo.resolveGoogleOAuthIdentity({
            provider: AuthProvider.GOOGLE,
            providerAccountId: secondSub,
            email,
          }),
        ).rejects.toMatchObject({
          code: 'PROVIDER_ALREADY_LINKED',
          category: 'CONFLICT',
        });
      } finally {
        await tx.$executeRawUnsafe(
          'ROLLBACK TO SAVEPOINT sp_conflict_provider',
        );
      }
    });
  });

  it('Case 7: purges pending_verification squatter account (cascading credentials & tokens) and returns signup_required', async () => {
    await inRolledBackTx(async (repo, tx) => {
      const suffix = unique('oauth_purge');
      const email = `${suffix}@gmail.com`;
      const passwordHash = await hashPassword('AttackerPassword123!');

      const squatter = await tx.users.create({
        data: {
          user_name: suffix,
          email,
          national_id: uniqueNationalId(),
          account_status: 'pending_verification',
          user_credentials: {
            create: { password_hash: passwordHash },
          },
          verification_tokens: {
            create: {
              token_id: randomUUID(),
              target_email: email,
              purpose: 'account_email',
              code_hash: hashSha256Hex('123456'),
              expires_at: new Date(Date.now() + 15 * 60 * 1000),
            },
          },
        },
        select: { user_id: true },
      });

      const resolved = await repo.resolveGoogleOAuthIdentity({
        provider: AuthProvider.GOOGLE,
        providerAccountId: `sub_${suffix}`,
        email,
      });

      expect(resolved).toEqual({
        outcome: 'signup_required',
        purgedUserId: squatter.user_id,
      });

      expect(
        await tx.users.findUnique({ where: { user_id: squatter.user_id } }),
      ).toBeNull();
      expect(
        await tx.user_credentials.findUnique({
          where: { user_id: squatter.user_id },
        }),
      ).toBeNull();
      expect(
        await tx.verification_tokens.count({
          where: { user_id: squatter.user_id },
        }),
      ).toBe(0);
    });
  });

  it('Case 8: rejects new Google sub matching a suspended or deactivated user with ACCOUNT_UNAVAILABLE', async () => {
    await inRolledBackTx(async (repo, tx) => {
      for (const status of ['suspended', 'deactivated'] as const) {
        const suffix = unique(`oauth_email_${status}`);
        await tx.users.create({
          data: {
            user_name: suffix,
            email: `${suffix}@example.test`,
            national_id: uniqueNationalId(),
            email_verified_at: new Date(),
            account_status: status,
          },
        });

        await expect(
          repo.resolveGoogleOAuthIdentity({
            provider: AuthProvider.GOOGLE,
            providerAccountId: `sub_${suffix}`,
            email: `${suffix}@example.test`,
          }),
        ).rejects.toMatchObject({
          code: 'ACCOUNT_UNAVAILABLE',
          category: 'FORBIDDEN',
        });
      }
    });
  });

  it('T5: creates active OAuth standard user with profile, picture URL (null public_id), and no password credentials', async () => {
    await inRolledBackTx(async (repo, tx) => {
      const suffix = unique('oauth_su_std');
      const email = `${suffix}@gmail.com`;
      const sub = `sub_${suffix}`;
      const pictureUrl = 'https://lh3.googleusercontent.com/avatar.png';

      const created = await repo.createOAuthUser({
        userName: suffix,
        nationalId: uniqueNationalId(),
        birthDate: new Date('1999-01-01T00:00:00.000Z'),
        gender: 'male',
        email,
        roleType: 'standard',
        provider: AuthProvider.GOOGLE,
        providerAccountId: sub,
        displayName: 'Google Standard User',
        profilePictureUrl: pictureUrl,
      });

      expect(created.account_status).toBe('active');
      expect(created.role_type).toBe('standard');
      expect(created.email).toBe(email);

      const userRow = await tx.users.findUnique({
        where: { user_id: created.user_id },
        select: {
          email_verified_at: true,
          account_status: true,
          user_credentials: { select: { user_id: true } },
          profiles: {
            select: {
              display_name: true,
              profile_picture_url: true,
              profile_picture_public_id: true,
            },
          },
          oauth_accounts: {
            select: {
              provider: true,
              provider_account_id: true,
              provider_email: true,
            },
          },
        },
      });
      expect(userRow?.email_verified_at).not.toBeNull();
      expect(userRow?.account_status).toBe('active');
      expect(userRow?.user_credentials).toBeNull();
      expect(userRow?.profiles).toEqual({
        display_name: 'Google Standard User',
        profile_picture_url: pictureUrl,
        profile_picture_public_id: null,
      });
      expect(userRow?.oauth_accounts).toEqual([
        {
          provider: AuthProvider.GOOGLE,
          provider_account_id: sub,
          provider_email: email,
        },
      ]);
    });
  });

  it('T5: creates active OAuth landlord user with landlords row and maps unique conflicts (Cases 11-13)', async () => {
    await inRolledBackTx(async (repo, tx) => {
      const suffix = unique('oauth_su_ll');
      const email = `${suffix}@gmail.com`;
      const nationalId = uniqueNationalId();
      const sub = `sub_${suffix}`;

      const created = await repo.createOAuthUser({
        userName: suffix,
        nationalId,
        birthDate: new Date('1995-05-15T00:00:00.000Z'),
        gender: 'female',
        email,
        roleType: 'landlord',
        provider: AuthProvider.GOOGLE,
        providerAccountId: sub,
        displayName: 'OAuth Landlord',
        landlord: {
          ownerType: 'agency',
          businessName: 'Nuzulna Agency',
          businessPhone: '01012345678',
        },
      });

      expect(created.role_type).toBe('landlord');
      expect(created.account_status).toBe('active');

      const landlordRow = await tx.landlords.findUnique({
        where: { landlord_id: created.user_id },
        select: { owner_type: true, business_name: true, business_phone: true },
      });
      expect(landlordRow).toEqual({
        owner_type: 'agency',
        business_name: 'Nuzulna Agency',
        business_phone: '01012345678',
      });

      // Duplicate sub (Case 11: replayed ticket)
      await tx.$executeRawUnsafe('SAVEPOINT sp_dup_sub');
      try {
        await expect(
          repo.createOAuthUser({
            userName: unique('oauth_dup1'),
            nationalId: uniqueNationalId(),
            birthDate: new Date('1995-05-15T00:00:00.000Z'),
            gender: 'female',
            email: `${unique('oauth_dup1')}@gmail.com`,
            roleType: 'standard',
            provider: AuthProvider.GOOGLE,
            providerAccountId: sub,
            displayName: 'Dup Sub',
          }),
        ).rejects.toMatchObject({
          code: 'OAUTH_IDENTITY_ALREADY_LINKED',
          category: 'CONFLICT',
        });
      } finally {
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT sp_dup_sub');
      }

      // Duplicate email (Case 12)
      await tx.$executeRawUnsafe('SAVEPOINT sp_dup_email');
      try {
        await expect(
          repo.createOAuthUser({
            userName: unique('oauth_dup2'),
            nationalId: uniqueNationalId(),
            birthDate: new Date('1995-05-15T00:00:00.000Z'),
            gender: 'female',
            email,
            roleType: 'standard',
            provider: AuthProvider.GOOGLE,
            providerAccountId: unique('sub_dup2'),
            displayName: 'Dup Email',
          }),
        ).rejects.toMatchObject({
          code: 'EMAIL_ALREADY_EXISTS',
          category: 'CONFLICT',
        });
      } finally {
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT sp_dup_email');
      }

      // Duplicate national_id (Case 13)
      await tx.$executeRawUnsafe('SAVEPOINT sp_dup_nid');
      try {
        await expect(
          repo.createOAuthUser({
            userName: unique('oauth_dup3'),
            nationalId,
            birthDate: new Date('1995-05-15T00:00:00.000Z'),
            gender: 'female',
            email: `${unique('oauth_dup3')}@gmail.com`,
            roleType: 'standard',
            provider: AuthProvider.GOOGLE,
            providerAccountId: unique('sub_dup3'),
            displayName: 'Dup NID',
          }),
        ).rejects.toMatchObject({
          code: 'NATIONAL_ID_ALREADY_EXISTS',
          category: 'CONFLICT',
        });
      } finally {
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT sp_dup_nid');
      }

      // Duplicate user_name (Case 13)
      await tx.$executeRawUnsafe('SAVEPOINT sp_dup_un');
      try {
        await expect(
          repo.createOAuthUser({
            userName: suffix,
            nationalId: uniqueNationalId(),
            birthDate: new Date('1995-05-15T00:00:00.000Z'),
            gender: 'female',
            email: `${unique('oauth_dup4')}@gmail.com`,
            roleType: 'standard',
            provider: AuthProvider.GOOGLE,
            providerAccountId: unique('sub_dup4'),
            displayName: 'Dup Username',
          }),
        ).rejects.toMatchObject({
          code: 'USERNAME_ALREADY_EXISTS',
          category: 'CONFLICT',
        });
      } finally {
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT sp_dup_un');
      }
    });
  });

  it('T6 Cases 17-18: links with different provider_email, stays idempotent for same user, rejects cross-user and second Google sub', async () => {
    await inRolledBackTx(async (repo, tx) => {
      const userASuffix = unique('oauth_lnk_a');
      const userBSuffix = unique('oauth_lnk_b');
      const subA = `sub_${userASuffix}`;
      const subB = `sub_${userBSuffix}`;

      const userA = await tx.users.create({
        data: {
          user_name: userASuffix,
          email: `${userASuffix}@company.test`,
          national_id: uniqueNationalId(),
          email_verified_at: new Date(),
          account_status: 'active',
        },
        select: { user_id: true },
      });
      const userB = await tx.users.create({
        data: {
          user_name: userBSuffix,
          email: `${userBSuffix}@company.test`,
          national_id: uniqueNationalId(),
          email_verified_at: new Date(),
          account_status: 'active',
        },
        select: { user_id: true },
      });

      // Allow different provider_email than users.email
      const linked = await repo.linkOAuthAccount({
        userId: userA.user_id,
        provider: AuthProvider.GOOGLE,
        providerAccountId: subA,
        providerEmail: 'personal_a@gmail.com',
      });
      expect(linked).toHaveLength(1);
      expect(linked[0]?.provider_email).toBe('personal_a@gmail.com');

      // Case 18: idempotent re-link for same user
      const relinked = await repo.linkOAuthAccount({
        userId: userA.user_id,
        provider: AuthProvider.GOOGLE,
        providerAccountId: subA,
        providerEmail: 'updated_a@gmail.com',
      });
      expect(relinked).toHaveLength(1);
      expect(relinked[0]?.provider_email).toBe('updated_a@gmail.com');

      // Case 17: linking subA to userB rejected
      await expect(
        repo.linkOAuthAccount({
          userId: userB.user_id,
          provider: AuthProvider.GOOGLE,
          providerAccountId: subA,
          providerEmail: 'updated_a@gmail.com',
        }),
      ).rejects.toMatchObject({
        code: 'OAUTH_IDENTITY_ALREADY_LINKED',
        category: 'CONFLICT',
      });

      // Linking a second Google sub to userA rejected
      await tx.$executeRawUnsafe('SAVEPOINT sp_second_google');
      try {
        await expect(
          repo.linkOAuthAccount({
            userId: userA.user_id,
            provider: AuthProvider.GOOGLE,
            providerAccountId: subB,
            providerEmail: 'other_a@gmail.com',
          }),
        ).rejects.toMatchObject({
          code: 'PROVIDER_ALREADY_LINKED',
          category: 'CONFLICT',
        });
      } finally {
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT sp_second_google');
      }
    });
  });

  it('T6 Case 20: allows unlink when password exists, refuses last login method, and returns 404 when not linked', async () => {
    await inRolledBackTx(async (repo, tx) => {
      const passwordHash = await hashPassword('Password123!');
      const withPwdSuffix = unique('oauth_unlk_pwd');
      const withPwdUser = await tx.users.create({
        data: {
          user_name: withPwdSuffix,
          email: `${withPwdSuffix}@example.test`,
          national_id: uniqueNationalId(),
          email_verified_at: new Date(),
          account_status: 'active',
          user_credentials: { create: { password_hash: passwordHash } },
          oauth_accounts: {
            create: {
              provider: AuthProvider.GOOGLE,
              provider_account_id: `sub_${withPwdSuffix}`,
            },
          },
        },
        select: { user_id: true },
      });

      await repo.unlinkOAuthAccount({
        userId: withPwdUser.user_id,
        provider: AuthProvider.GOOGLE,
      });
      expect(await repo.findLinkedOAuthAccounts(withPwdUser.user_id)).toEqual(
        [],
      );

      // Unlinking again when not linked -> 404
      await expect(
        repo.unlinkOAuthAccount({
          userId: withPwdUser.user_id,
          provider: AuthProvider.GOOGLE,
        }),
      ).rejects.toMatchObject({
        code: 'OAUTH_ACCOUNT_NOT_FOUND',
        category: 'NOT_FOUND',
      });

      // Passwordless user with only Google -> 409 LAST_LOGIN_METHOD
      const soloSuffix = unique('oauth_unlk_solo');
      const soloUser = await tx.users.create({
        data: {
          user_name: soloSuffix,
          email: `${soloSuffix}@example.test`,
          national_id: uniqueNationalId(),
          email_verified_at: new Date(),
          account_status: 'active',
          oauth_accounts: {
            create: {
              provider: AuthProvider.GOOGLE,
              provider_account_id: `sub_${soloSuffix}`,
            },
          },
        },
        select: { user_id: true },
      });

      await expect(
        repo.unlinkOAuthAccount({
          userId: soloUser.user_id,
          provider: AuthProvider.GOOGLE,
        }),
      ).rejects.toMatchObject({
        code: 'LAST_LOGIN_METHOD',
        category: 'CONFLICT',
      });
    });
  });

  it('T6 Case 20 (race): serializes concurrent unlinks via FOR UPDATE so one login method always remains', async () => {
    const realRepo = new AuthenticationRepository(prisma);
    const suffix = unique('oauth_race');
    const created = await prisma.users.create({
      data: {
        user_name: suffix,
        email: `${suffix}@example.test`,
        national_id: uniqueNationalId(),
        email_verified_at: new Date(),
        account_status: 'active',
        oauth_accounts: {
          create: [
            {
              provider: AuthProvider.GOOGLE,
              provider_account_id: `sub_g_${suffix}`,
            },
            {
              provider: AuthProvider.APPLE,
              provider_account_id: `sub_a_${suffix}`,
            },
          ],
        },
      },
      select: { user_id: true },
    });

    try {
      const results = await Promise.allSettled([
        realRepo.unlinkOAuthAccount({
          userId: created.user_id,
          provider: AuthProvider.GOOGLE,
        }),
        realRepo.unlinkOAuthAccount({
          userId: created.user_id,
          provider: AuthProvider.APPLE,
        }),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.reason).toMatchObject({
        code: 'LAST_LOGIN_METHOD',
        category: 'CONFLICT',
      });

      const remaining = await prisma.oauth_accounts.count({
        where: { user_id: created.user_id },
      });
      expect(remaining).toBe(1);
    } finally {
      await prisma.users.delete({ where: { user_id: created.user_id } });
    }
  });

  it('T7 Case 21: lets an OAuth-only user set a password via forgot/reset, revokes sessions, and allows unlinking Google', async () => {
    await inRolledBackTx(async (repo, tx) => {
      const suffix = unique('oauth_reset');
      const email = `${suffix}@gmail.com`;
      const rawToken = `reset_${suffix}`;
      const tokenHash = hashSha256Hex(rawToken);
      const newPasswordHash = await hashPassword('NewSetPassword123!');
      const sessionId = randomUUID();

      const user = await tx.users.create({
        data: {
          user_name: suffix,
          email,
          national_id: uniqueNationalId(),
          email_verified_at: new Date(),
          account_status: 'active',
          oauth_accounts: {
            create: {
              provider: AuthProvider.GOOGLE,
              provider_account_id: `sub_${suffix}`,
              provider_email: email,
            },
          },
          user_sessions: {
            create: {
              session_id: sessionId,
              refresh_token_hash: hashSha256Hex(`refresh_${suffix}`),
              expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000),
            },
          },
        },
        select: { user_id: true },
      });

      const issued = await repo.issuePasswordResetToken({
        email,
        tokenHash,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
      });
      expect(issued).toEqual({
        user_id: user.user_id,
        user_name: suffix,
        email,
      });

      const reset = await repo.resetPasswordWithToken({
        tokenHash,
        newPasswordHash,
      });
      expect(reset).toEqual({ user_id: user.user_id });

      const credentials = await tx.user_credentials.findUnique({
        where: { user_id: user.user_id },
        select: { password_hash: true },
      });
      expect(credentials?.password_hash).toBe(newPasswordHash);

      const session = await tx.user_sessions.findUnique({
        where: { session_id: sessionId },
        select: { revoked_at: true },
      });
      expect(session?.revoked_at).not.toBeNull();

      // Now that a password exists, Google can be unlinked safely.
      await repo.unlinkOAuthAccount({
        userId: user.user_id,
        provider: AuthProvider.GOOGLE,
      });
      expect(await repo.findLinkedOAuthAccounts(user.user_id)).toEqual([]);
    });
  });

  it('T8 & Case 22: purges stale pending_verification accounts with cascades and leaves recent/active accounts untouched', async () => {
    await inRolledBackTx(async (repo, tx) => {
      const now = Date.now();
      const tenDaysAgo = new Date(now - 10 * 24 * 60 * 60 * 1000);
      const oneDayAgo = new Date(now - 1 * 24 * 60 * 60 * 1000);
      const thirtyDaysAgo = new Date(now - 30 * 24 * 60 * 60 * 1000);
      const cutoff = new Date(now - 7 * 24 * 60 * 60 * 1000);
      const passwordHash = await hashPassword('Password123!');

      const staleSuffix = unique('purge_stale');
      const staleEmail = `${staleSuffix}@example.test`;
      const staleUser = await tx.users.create({
        data: {
          user_name: staleSuffix,
          email: staleEmail,
          national_id: uniqueNationalId(),
          role_type: 'landlord',
          account_status: 'pending_verification',
          created_at: tenDaysAgo,
          user_credentials: { create: { password_hash: passwordHash } },
          verification_tokens: {
            create: {
              token_id: randomUUID(),
              target_email: staleEmail,
              purpose: 'account_email',
              code_hash: hashSha256Hex('123456'),
              expires_at: new Date(now + 15 * 60 * 1000),
            },
          },
          landlords: {
            create: {
              owner_type: 'individual',
              business_phone: '01012345678',
            },
          },
        },
        select: { user_id: true },
      });

      const recentSuffix = unique('purge_recent');
      const recentPending = await tx.users.create({
        data: {
          user_name: recentSuffix,
          email: `${recentSuffix}@example.test`,
          national_id: uniqueNationalId(),
          account_status: 'pending_verification',
          created_at: oneDayAgo,
        },
        select: { user_id: true },
      });

      const activeSuffix = unique('purge_active');
      const oldActive = await tx.users.create({
        data: {
          user_name: activeSuffix,
          email: `${activeSuffix}@example.test`,
          national_id: uniqueNationalId(),
          email_verified_at: thirtyDaysAgo,
          account_status: 'active',
          created_at: thirtyDaysAgo,
        },
        select: { user_id: true },
      });

      const deletedCount = await repo.purgeStalePendingUsers(cutoff);
      expect(deletedCount).toBeGreaterThanOrEqual(1);

      expect(
        await tx.users.findUnique({ where: { user_id: staleUser.user_id } }),
      ).toBeNull();
      expect(
        await tx.user_credentials.findUnique({
          where: { user_id: staleUser.user_id },
        }),
      ).toBeNull();
      expect(
        await tx.verification_tokens.count({
          where: { user_id: staleUser.user_id },
        }),
      ).toBe(0);
      expect(
        await tx.landlords.findUnique({
          where: { landlord_id: staleUser.user_id },
        }),
      ).toBeNull();

      expect(
        await tx.users.findUnique({
          where: { user_id: recentPending.user_id },
        }),
      ).not.toBeNull();
      expect(
        await tx.users.findUnique({ where: { user_id: oldActive.user_id } }),
      ).not.toBeNull();

      // Case 22: verifying a purged account fails cleanly
      await expect(
        repo.verifyUserEmail({ email: staleEmail, otp: '123456' }),
      ).rejects.toMatchObject({
        category: 'UNAUTHORIZED',
      });
    });
  });
});
