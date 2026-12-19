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
});
