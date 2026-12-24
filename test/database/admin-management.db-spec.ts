import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigurationService } from '../../src/platform/configuration/configuration.service.js';
import { PrismaService } from '../../src/platform/database/prisma.service.js';
import { ManagementRepository } from '../../src/modules/admin/internal/management/management.repository.js';
import { unique, uniqueNationalId } from './support/db.js';

class RollbackTransactionSignal extends Error {
  constructor() {
    super('ROLLBACK_TEST_TRANSACTION');
  }
}

describe('ManagementRepository.findUsers search (PostgreSQL)', () => {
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

  it('filters users by free-text fields and case-insensitive gender values without enum errors', async () => {
    try {
      await prisma.$transaction(
        async (tx) => {
          const userAName = unique('adm_usr_m');
          const userAEmail = `${userAName}@example.test`;
          const userANationalId = uniqueNationalId();

          const userBName = unique('adm_usr_f');
          const userBEmail = `${userBName}@example.test`;
          const userBNationalId = uniqueNationalId();

          const userA = await tx.users.create({
            data: {
              user_name: userAName,
              email: userAEmail,
              national_id: userANationalId,
              gender: 'male',
            },
            select: { user_id: true },
          });

          const userB = await tx.users.create({
            data: {
              user_name: userBName,
              email: userBEmail,
              national_id: userBNationalId,
              gender: 'female',
            },
            select: { user_id: true },
          });

          const repository = new ManagementRepository(
            tx as unknown as PrismaService,
          );

          const byUserName = await repository.findUsers({
            limit: 20,
            search: userAName.toUpperCase(),
          });
          const byUserNameIds = byUserName.items.map((item) => item.user_id);
          expect(byUserNameIds).toContain(userA.user_id);
          expect(byUserNameIds).not.toContain(userB.user_id);

          const byEmail = await repository.findUsers({
            limit: 20,
            search: userBEmail,
          });
          const byEmailIds = byEmail.items.map((item) => item.user_id);
          expect(byEmailIds).toContain(userB.user_id);
          expect(byEmailIds).not.toContain(userA.user_id);

          const byNationalId = await repository.findUsers({
            limit: 20,
            search: userANationalId,
          });
          const byNationalIdIds = byNationalId.items.map(
            (item) => item.user_id,
          );
          expect(byNationalIdIds).toContain(userA.user_id);
          expect(byNationalIdIds).not.toContain(userB.user_id);

          const byCapitalizedGender = await repository.findUsers({
            limit: 20,
            search: 'Male',
          });
          const byCapitalizedGenderIds = byCapitalizedGender.items.map(
            (item) => item.user_id,
          );
          expect(byCapitalizedGenderIds).toContain(userA.user_id);
          expect(byCapitalizedGenderIds).not.toContain(userB.user_id);

          const byLowercaseGender = await repository.findUsers({
            limit: 20,
            search: 'female',
          });
          const byLowercaseGenderIds = byLowercaseGender.items.map(
            (item) => item.user_id,
          );
          expect(byLowercaseGenderIds).toContain(userB.user_id);
          expect(byLowercaseGenderIds).not.toContain(userA.user_id);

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
