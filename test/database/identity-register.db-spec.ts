import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthenticationRepository } from '../../src/modules/identity/internal/auth/auth.repository.js';
import {
  hashPassword,
  hashSha256Hex,
} from '../../src/modules/identity/internal/auth/domain/auth-crypto.js';
import type { ConfigurationService } from '../../src/platform/configuration/configuration.service.js';
import { PrismaService } from '../../src/platform/database/prisma.service.js';
import { uniqueNationalId } from './support/db.js';

class RollbackTransactionSignal extends Error {
  constructor() {
    super('ROLLBACK_TEST_TRANSACTION');
  }
}

describe('AuthenticationRepository (Neon PostgreSQL)', () => {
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

  async function inRolledBackPrismaTx(
    fn: (repo: AuthenticationRepository, tx: PrismaService) => Promise<void>,
  ): Promise<void> {
    try {
      await prisma.$transaction(
        async (tx) => {
          const txPrisma = tx as unknown as PrismaService;
          const repo = new AuthenticationRepository(txPrisma);
          await fn(repo, txPrisma);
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

  it('inserts users, user_credentials, and verification_tokens atomically and maps citext duplicates', async () => {
    const suffix = `reg_${Date.now()}`;
    const passwordHash = await hashPassword('Password123!');
    const codeHash = hashSha256Hex('123456');

    await inRolledBackPrismaTx(async (repo) => {
      const created = await repo.createRegisteredUser({
        userName: suffix,
        nationalId: uniqueNationalId(),
        birthDate: new Date('1999-01-01T00:00:00.000Z'),
        gender: 'female',
        email: `${suffix}@example.test`,
        passwordHash,
        verificationTokenId: randomUUID(),
        verificationCodeHash: codeHash,
        verificationExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
      });

      expect(created.user_name).toBe(suffix);
      expect(created.email).toBe(`${suffix}@example.test`);
      expect(created.role_type).toBe('standard');
      expect(created.account_status).toBe('pending_verification');

      // Note: inside the same tx, duplicate check via PostgreSQL triggers an aborted tx
      // unless wrapped in a SAVEPOINT, so we test duplicate mapping via SAVEPOINT below.
    });
  });

  it('maps real PostgreSQL unique_violation (citext email, username & national_id) to DomainError.conflict', async () => {
    const suffix = `dup_${Date.now()}`;
    const nationalId = uniqueNationalId();
    const birthDate = new Date('1999-01-01T00:00:00.000Z');
    const passwordHash = await hashPassword('Password123!');
    const codeHash = hashSha256Hex('654321');

    await prisma
      .$transaction(
        async (tx) => {
          try {
            const repo = new AuthenticationRepository(
              tx as unknown as PrismaService,
            );
            await repo.createRegisteredUser({
              userName: suffix,
              nationalId,
              birthDate,
              gender: 'female',
              email: `${suffix}@Example.test`,
              passwordHash,
              verificationTokenId: randomUUID(),
              verificationCodeHash: codeHash,
              verificationExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
            });

            await tx.$executeRawUnsafe('SAVEPOINT dup_email_sp');
            await expect(
              repo.createRegisteredUser({
                userName: `${suffix}_other`,
                nationalId: uniqueNationalId(),
                birthDate,
                gender: 'female',
                email: `${suffix}@example.TEST`,
                passwordHash,
                verificationTokenId: randomUUID(),
                verificationCodeHash: codeHash,
                verificationExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
              }),
            ).rejects.toMatchObject({
              code: 'EMAIL_ALREADY_EXISTS',
              category: 'CONFLICT',
              metadata: { field: 'email' },
            });
            await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT dup_email_sp');

            await tx.$executeRawUnsafe('SAVEPOINT dup_user_sp');
            await expect(
              repo.createRegisteredUser({
                userName: suffix.toUpperCase(),
                nationalId: uniqueNationalId(),
                birthDate,
                gender: 'female',
                email: `${suffix}_other@example.test`,
                passwordHash,
                verificationTokenId: randomUUID(),
                verificationCodeHash: codeHash,
                verificationExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
              }),
            ).rejects.toMatchObject({
              code: 'USERNAME_ALREADY_EXISTS',
              category: 'CONFLICT',
              metadata: { field: 'user_name' },
            });
            await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT dup_user_sp');

            await tx.$executeRawUnsafe('SAVEPOINT dup_national_id_sp');
            await expect(
              repo.createRegisteredUser({
                userName: `${suffix}_nid_other`,
                nationalId,
                birthDate,
                gender: 'female',
                email: `${suffix}_nid_other@example.test`,
                passwordHash,
                verificationTokenId: randomUUID(),
                verificationCodeHash: codeHash,
                verificationExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
              }),
            ).rejects.toMatchObject({
              code: 'NATIONAL_ID_ALREADY_EXISTS',
              category: 'CONFLICT',
              metadata: { field: 'national_id' },
            });
            await tx.$executeRawUnsafe(
              'ROLLBACK TO SAVEPOINT dup_national_id_sp',
            );

            throw new RollbackTransactionSignal();
          } catch (error: unknown) {
            if (error instanceof RollbackTransactionSignal) {
              throw error;
            }
            throw error;
          }
        },
        { maxWait: 10_000, timeout: 15_000 },
      )
      .catch((error: unknown) => {
        if (!(error instanceof RollbackTransactionSignal)) {
          throw error;
        }
      });
  });

  it('syncs user_credentials on session insert and revokes active sessions on password_hash update via triggers', async () => {
    const suffix = `trg_${Date.now()}`;
    const passwordHash = await hashPassword('Password123!');
    const newPasswordHash = await hashPassword('NewPassword123!');
    const codeHash = hashSha256Hex('123456');

    await inRolledBackPrismaTx(async (repo, tx) => {
      const user = await repo.createRegisteredUser({
        userName: suffix,
        nationalId: uniqueNationalId(),
        birthDate: new Date('1999-01-01T00:00:00.000Z'),
        gender: 'female',
        email: `${suffix}@example.test`,
        passwordHash,
        verificationTokenId: randomUUID(),
        verificationCodeHash: codeHash,
        verificationExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
      });

      await tx.user_credentials.update({
        where: { user_id: user.user_id },
        data: {
          failed_attempts: 4,
          locked_until: new Date(Date.now() + 10 * 60 * 1000),
        },
      });

      const session1 = await repo.createUserSession({
        sessionId: randomUUID(),
        userId: user.user_id,
        refreshTokenHash: hashSha256Hex('refresh-token-1'),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        userAgent: 'vitest',
        ipAddress: '127.0.0.1',
      });

      const syncedCreds = await tx.user_credentials.findUniqueOrThrow({
        where: { user_id: user.user_id },
        select: {
          last_login_at: true,
          failed_attempts: true,
          locked_until: true,
        },
      });
      expect(syncedCreds.last_login_at?.getTime()).toBe(
        session1.created_at.getTime(),
      );
      expect(syncedCreds.failed_attempts).toBe(0);
      expect(syncedCreds.locked_until).toBeNull();

      const session2 = await repo.createUserSession({
        sessionId: randomUUID(),
        userId: user.user_id,
        refreshTokenHash: hashSha256Hex('refresh-token-2'),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      });

      const changedAt = new Date('2026-12-16T23:10:00.000Z');
      await tx.user_credentials.update({
        where: { user_id: user.user_id },
        data: {
          password_hash: newPasswordHash,
          password_changed_at: changedAt,
        },
      });

      const sessions = await tx.user_sessions.findMany({
        where: {
          session_id: { in: [session1.session_id, session2.session_id] },
        },
        select: { session_id: true, revoked_at: true },
      });
      expect(sessions).toHaveLength(2);
      for (const s of sessions) {
        expect(s.revoked_at?.getTime()).toBe(changedAt.getTime());
      }
    });
  });

  it('updates password with optimistic lock, revokes sessions via trigger, and rejects stale expectedPasswordHash', async () => {
    const suffix = `chg_pwd_${Date.now()}`;
    const passwordHash = await hashPassword('OldPassword123!');
    const newPasswordHash = await hashPassword('NewPassword456!');
    const codeHash = hashSha256Hex('123456');

    await inRolledBackPrismaTx(async (repo, tx) => {
      const user = await repo.createRegisteredUser({
        userName: suffix,
        nationalId: uniqueNationalId(),
        birthDate: new Date('1999-01-01T00:00:00.000Z'),
        gender: 'female',
        email: `${suffix}@example.test`,
        passwordHash,
        verificationTokenId: randomUUID(),
        verificationCodeHash: codeHash,
        verificationExpiresAt: new Date(Date.now() + 15 * 60 * 1000),
      });

      await tx.users.update({
        where: { user_id: user.user_id },
        data: { account_status: 'active' },
      });

      await tx.user_credentials.update({
        where: { user_id: user.user_id },
        data: {
          failed_attempts: 3,
          last_failed_at: new Date(),
          locked_until: new Date(Date.now() + 10 * 60 * 1000),
        },
      });

      const session = await repo.createUserSession({
        sessionId: randomUUID(),
        userId: user.user_id,
        refreshTokenHash: hashSha256Hex('refresh-token-chg'),
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      });

      const loaded = await repo.findPasswordCredentialsByUserId(user.user_id);
      expect(loaded).toEqual({
        user_id: user.user_id,
        account_status: 'active',
        user_credentials: { password_hash: passwordHash },
      });

      const changedAt = new Date('2026-12-17T18:30:00.000Z');
      await repo.updateUserPasswordHash({
        userId: user.user_id,
        expectedPasswordHash: passwordHash,
        newPasswordHash,
        changedAt,
      });

      const updatedCreds = await tx.user_credentials.findUniqueOrThrow({
        where: { user_id: user.user_id },
        select: {
          password_hash: true,
          failed_attempts: true,
          last_failed_at: true,
          locked_until: true,
        },
      });
      expect(updatedCreds).toEqual({
        password_hash: newPasswordHash,
        failed_attempts: 0,
        last_failed_at: null,
        locked_until: null,
      });

      const updatedSession = await tx.user_sessions.findUniqueOrThrow({
        where: { session_id: session.session_id },
        select: { revoked_at: true },
      });
      expect(updatedSession.revoked_at?.getTime()).toBe(changedAt.getTime());

      await expect(
        repo.updateUserPasswordHash({
          userId: user.user_id,
          expectedPasswordHash: passwordHash,
          newPasswordHash: await hashPassword('AnotherPass789!'),
          changedAt: new Date(),
        }),
      ).rejects.toMatchObject({
        code: 'PASSWORD_CHANGE_CONFLICT',
        category: 'CONFLICT',
      });
    });
  });
});
