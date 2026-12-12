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

describe('UsersRepository profiles & housemates (PostgreSQL)', () => {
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

  it('upserts boolean living preferences, sets housemate visibility, and discovers housemates excluding self', async () => {
    try {
      await prisma.$transaction(
        async (tx) => {
          const callerSuffix = unique('housemate_caller');
          const peerSuffix = unique('housemate_peer');

          const caller = await tx.users.create({
            data: {
              user_name: callerSuffix,
              email: `${callerSuffix}@example.test`,
              national_id: uniqueNationalId(),
              account_status: 'incomplete_profile',
            },
            select: { user_id: true },
          });

          const peer = await tx.users.create({
            data: {
              user_name: peerSuffix,
              email: `${peerSuffix}@example.test`,
              national_id: uniqueNationalId(),
              account_status: 'incomplete_profile',
            },
            select: { user_id: true },
          });

          const repository = new UsersRepository(
            tx as unknown as PrismaService,
          );

          await repository.upsertProfile({
            userId: caller.user_id,
            displayName: 'Caller',
            firstName: null,
            secondName: null,
            about: null,
            location: 'Maadi',
            workplace: null,
            isPublic: true,
            okWithSmoking: false,
            okWithPets: true,
            okWithGuests: null,
            okWithLateHours: false,
            languages: ['arabic'],
          });

          await repository.upsertProfile({
            userId: peer.user_id,
            displayName: 'Peer',
            firstName: null,
            secondName: null,
            about: null,
            location: 'Maadi',
            workplace: null,
            isPublic: true,
            okWithSmoking: false,
            okWithPets: true,
            okWithGuests: true,
            okWithLateHours: false,
            languages: ['arabic'],
          });

          await repository.updateHousemateStatus({
            userId: caller.user_id,
            openToHousemates: true,
          });
          await repository.updateHousemateStatus({
            userId: peer.user_id,
            openToHousemates: true,
          });

          const activated = await tx.users.findUniqueOrThrow({
            where: { user_id: caller.user_id },
            select: { account_status: true },
          });
          expect(activated.account_status).toBe('active');

          const discovered = await repository.findPublicPeopleKeyset({
            excludeUserId: caller.user_id,
            openToHousemates: true,
            okWithPets: true,
            location: 'maadi',
            limit: 20,
          });
          const ids = discovered.items.map((item) => item.user_id);
          expect(ids).toContain(peer.user_id);
          expect(ids).not.toContain(caller.user_id);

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
            okWithSmoking: null,
            okWithPets: null,
            okWithGuests: null,
            okWithLateHours: null,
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
