import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigurationService } from '../../src/platform/configuration/configuration.service.js';
import { PrismaService } from '../../src/platform/database/prisma.service.js';
import { PostsRepository } from '../../src/modules/discovery/internal/posts/posts.repository.js';
import { unique, uniqueNationalId } from './support/db.js';

class RollbackTransactionSignal extends Error {
  constructor() {
    super('ROLLBACK_TEST_TRANSACTION');
  }
}

describe('PostsRepository (PostgreSQL)', () => {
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

  it('persists housing_wanted_posts, enforces check constraints, and runs keyset feeds inside a rolled-back transaction', async () => {
    try {
      await prisma.$transaction(
        async (tx) => {
          const suffix = unique('post_user');
          const author = await tx.users.create({
            data: {
              user_name: suffix,
              email: `${suffix}@example.test`,
              national_id: uniqueNationalId(),
              role_type: 'standard',
              account_status: 'active',
            },
            select: { user_id: true },
          });

          const postsRepo = new PostsRepository(tx as unknown as PrismaService);
          const start = new Date('2027-01-10T00:00:00.000Z');
          const end = new Date('2027-06-10T00:00:00.000Z');

          const first = await postsRepo.createPost({
            authorUserId: author.user_id,
            title: 'Quiet private room in Dokki',
            city: 'Giza',
            neighborhood: 'Dokki',
            desiredRentalMode: 'rooms',
            budgetMin: 3000,
            budgetMax: 5000,
            desiredStart: start,
            desiredEnd: end,
            body: 'Close to metro station.',
          });

          const second = await postsRepo.createPost({
            authorUserId: author.user_id,
            title: 'Entire flat in Maadi',
            city: 'Cairo',
            desiredRentalMode: 'whole',
            budgetMax: 12000,
            desiredStart: start,
          });

          await postsRepo.updatePostStatus({
            postId: second.id,
            status: 'fulfilled',
          });

          const openPage = await postsRepo.findOpenPostsKeyset({
            city: 'Giza',
            desiredRentalMode: 'rooms',
            query: 'Dokki',
            limit: 10,
          });
          expect(openPage.items.map((item) => item.id)).toContain(first.id);
          expect(openPage.items.map((item) => item.id)).not.toContain(
            second.id,
          );

          const myFulfilled = await postsRepo.findMyPostsKeyset({
            authorUserId: author.user_id,
            status: 'fulfilled',
            limit: 10,
          });
          expect(myFulfilled.items.map((item) => item.id)).toEqual([second.id]);

          // Check constraint rejection via SAVEPOINT so the outer transaction remains usable
          await tx.$executeRawUnsafe('SAVEPOINT sp_budget_check');
          await expect(
            postsRepo.createPost({
              authorUserId: author.user_id,
              title: 'Invalid budget',
              city: 'Cairo',
              desiredRentalMode: 'whole',
              budgetMin: 9000,
              budgetMax: 5000,
              desiredStart: start,
            }),
          ).rejects.toMatchObject({
            code: 'INVALID_BUDGET_RANGE',
            category: 'VALIDATION',
          });
          await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT sp_budget_check');

          await tx.$executeRawUnsafe('SAVEPOINT sp_dates_check');
          await expect(
            postsRepo.createPost({
              authorUserId: author.user_id,
              title: 'Invalid dates',
              city: 'Cairo',
              desiredRentalMode: 'whole',
              budgetMax: 5000,
              desiredStart: start,
              desiredEnd: start,
            }),
          ).rejects.toMatchObject({
            code: 'INVALID_DATE_WINDOW',
            category: 'VALIDATION',
          });
          await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT sp_dates_check');

          throw new RollbackTransactionSignal();
        },
        { maxWait: 5000, timeout: 15000 },
      );
    } catch (error: unknown) {
      if (!(error instanceof RollbackTransactionSignal)) {
        throw error;
      }
    }
  });
});
