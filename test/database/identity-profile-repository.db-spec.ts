import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigurationService } from '../../src/platform/configuration/configuration.service.js';
import { PrismaService } from '../../src/platform/database/prisma.service.js';
import { UsersRepository } from '../../src/modules/identity/internal/users/users.repository.js';
import { unique, uniqueNationalId } from './support/db.js';

class RollbackTransactionSignal extends Error {
  constructor() {
    super('ROLLBACK_TEST_TRANSACTION');
  }
}

describe('UsersRepository profile preferences (PostgreSQL)', () => {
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

  it('merges preferences with a row lock and activates the account', async () => {
    try {
      await prisma.$transaction(
        async (tx) => {
          const suffix = unique('profile_repo');
          const user = await tx.users.create({
            data: {
              user_name: suffix,
              email: `${suffix}@example.test`,
              national_id: uniqueNationalId(),
              account_status: 'incomplete_profile',
            },
            select: { user_id: true },
          });

          await tx.profiles.create({
            data: {
              user_id: user.user_id,
              display_name: 'Nour',
              preferences: { budget: 5000, location: { city: 'Cairo' } },
            },
          });

          const activated = await tx.users.findUniqueOrThrow({
            where: { user_id: user.user_id },
            select: { account_status: true },
          });
          expect(activated.account_status).toBe('active');

          const repository = new UsersRepository({
            $transaction: (fn: (client: typeof tx) => Promise<unknown>) =>
              fn(tx),
          } as unknown as PrismaService);

          const merged = await repository.mergeProfilePreferences({
            userId: user.user_id,
            patch: { budget: 6000, location: { area: 'Maadi' } },
          });

          expect(merged.preferences).toEqual({
            budget: 6000,
            location: { city: 'Cairo', area: 'Maadi' },
          });

          throw new RollbackTransactionSignal();
        },
        { maxWait: 10_000, timeout: 20_000 },
      );
    } catch (error: unknown) {
      if (error instanceof RollbackTransactionSignal) return;
      throw error;
    }
  });

  it('upserts and partially updates languages without unique conflicts', async () => {
    try {
      await prisma.$transaction(
        async (tx) => {
          const suffix = unique('profile_languages');
          const user = await tx.users.create({
            data: {
              user_name: suffix,
              email: `${suffix}@example.test`,
              national_id: uniqueNationalId(),
            },
            select: { user_id: true },
          });

          const repository = new UsersRepository(
            tx as unknown as PrismaService,
          );

          const created = await repository.upsertProfile({
            userId: user.user_id,
            displayName: 'Nour',
            firstName: null,
            secondName: null,
            about: null,
            location: null,
            workplace: null,
            isPublic: true,
            languages: ['english', 'arabic'],
          });
          expect(
            created.profile_languages.map((item) => item.language).sort(),
          ).toEqual(['arabic', 'english']);

          const replaced = await repository.updateProfile({
            userId: user.user_id,
            languages: ['english'],
          });
          expect(replaced.profile_languages).toEqual([{ language: 'english' }]);

          const coreOnly = await repository.updateProfile({
            userId: user.user_id,
            displayName: 'Nour Updated',
          });
          expect(coreOnly.display_name).toBe('Nour Updated');
          expect(coreOnly.profile_languages).toEqual([{ language: 'english' }]);

          throw new RollbackTransactionSignal();
        },
        { maxWait: 10_000, timeout: 20_000 },
      );
    } catch (error: unknown) {
      if (error instanceof RollbackTransactionSignal) return;
      throw error;
    }
  });
});
