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
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT sp_conflict_provider');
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
            select: { provider: true, provider_account_id: true, provider_email: true },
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
});
