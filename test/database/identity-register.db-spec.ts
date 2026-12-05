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
    fn: (repo: AuthenticationRepository) => Promise<void>,
  ): Promise<void> {
    try {
      await prisma.$transaction(
        async (tx) => {
          const repo = new AuthenticationRepository(
            tx as unknown as PrismaService,
          );
          await fn(repo);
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
});
