import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigurationService } from '../../src/platform/configuration/configuration.service.js';
import { PrismaService } from '../../src/platform/database/prisma.service.js';
import { NotificationsRepository } from '../../src/platform/notifications/notifications.repository.js';
import {
  expectSqlError,
  inRollbackTransaction,
  unique,
  uniqueNationalId,
} from './support/db.js';

class RollbackTransactionSignal extends Error {
  constructor() {
    super('ROLLBACK_TEST_TRANSACTION');
  }
}

describe('Notifications (PostgreSQL)', () => {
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

  it('enforces check constraints and ON DELETE CASCADE on user deletion', async () => {
    await inRollbackTransaction(async (db) => {
      const suffix = unique('notif_chk');
      const userRes = await db.query<{ user_id: string }>(
        `INSERT INTO users (user_name, email, national_id, role_type, account_status)
         VALUES ($1, $2, $3, 'standard', 'active')
         RETURNING user_id`,
        [suffix, `${suffix}@example.test`, uniqueNationalId()],
      );
      const userId = userRes.rows[0]!.user_id;

      // Blank title rejected
      await expectSqlError(
        db,
        '23514',
        `INSERT INTO notifications (user_id, notification_type, title, body)
         VALUES ($1, 'application_submitted', '   ', 'Valid body')`,
        [userId],
      );

      // Blank body rejected
      await expectSqlError(
        db,
        '23514',
        `INSERT INTO notifications (user_id, notification_type, title, body)
         VALUES ($1, 'application_submitted', 'Valid title', '   ')`,
        [userId],
      );

      // Unpaired related_type / related_id rejected
      await expectSqlError(
        db,
        '23514',
        `INSERT INTO notifications (user_id, notification_type, title, body, related_type)
         VALUES ($1, 'application_submitted', 'Valid title', 'Valid body', 'rental_application')`,
        [userId],
      );

      // Non-positive related_id rejected
      await expectSqlError(
        db,
        '23514',
        `INSERT INTO notifications (user_id, notification_type, title, body, related_type, related_id)
         VALUES ($1, 'application_submitted', 'Valid title', 'Valid body', 'rental_application', 0)`,
        [userId],
      );

      // Valid insert + cascade delete on user removal
      await db.query(
        `INSERT INTO notifications (user_id, notification_type, title, body, related_type, related_id)
         VALUES ($1, 'application_submitted', 'New application', 'Check your inbox', 'rental_application', 12)`,
        [userId],
      );
      await db.query(`DELETE FROM users WHERE user_id = $1`, [userId]);

      const remaining = await db.query<{ count: string }>(
        `SELECT count(*)::text AS count FROM notifications WHERE user_id = $1`,
        [userId],
      );
      expect(remaining.rows[0]!.count).toBe('0');
    });
  });

  it('persists, paginates with keyset, filters, counts unread, and marks read idempotently', async () => {
    try {
      await prisma.$transaction(async (tx) => {
        const suffixA = unique('notif_user_a');
        const userA = await tx.users.create({
          data: {
            user_name: suffixA,
            email: `${suffixA}@example.test`,
            national_id: uniqueNationalId(),
            role_type: 'standard',
            account_status: 'active',
          },
          select: { user_id: true },
        });
        const suffixB = unique('notif_user_b');
        const userB = await tx.users.create({
          data: {
            user_name: suffixB,
            email: `${suffixB}@example.test`,
            national_id: uniqueNationalId(),
            role_type: 'landlord',
            account_status: 'active',
          },
          select: { user_id: true },
        });

        const repo = new NotificationsRepository(
          tx as unknown as PrismaService,
        );
        const created = await repo.createNotifications([
          {
            userId: userA.user_id,
            notificationType: 'application_landlord_approved',
            title: 'Approved',
            body: 'First notification',
            relatedType: 'rental_application',
            relatedId: 1n,
          },
          {
            userId: userA.user_id,
            notificationType: 'contract_confirmed',
            title: 'Confirmed',
            body: 'Second notification',
            relatedType: 'contract',
            relatedId: 2n,
          },
          {
            userId: userA.user_id,
            notificationType: 'review_unlocked',
            title: 'Review unlocked',
            body: 'Third notification',
            relatedType: 'contract',
            relatedId: 2n,
          },
          {
            userId: userB.user_id,
            notificationType: 'application_submitted',
            title: 'Other user notification',
            body: 'Belongs to user B',
            relatedType: 'rental_application',
            relatedId: 1n,
          },
        ]);

        expect(created).toHaveLength(4);
        expect(await repo.countUnread(userA.user_id)).toBe(3);
        expect(await repo.countUnread(userB.user_id)).toBe(1);

        // Keyset pagination across user A's 3 items
        const page1 = await repo.findNotificationsKeyset({
          userId: userA.user_id,
          limit: 2,
        });
        expect(page1.items).toHaveLength(2);
        expect(page1.nextCursor).not.toBeNull();

        const page2 = await repo.findNotificationsKeyset({
          userId: userA.user_id,
          limit: 2,
          cursor: page1.nextCursor ?? undefined,
        });
        expect(page2.items).toHaveLength(1);
        expect(page2.nextCursor).toBeNull();

        // Filter by relatedType and notificationType
        const contractOnly = await repo.findNotificationsKeyset({
          userId: userA.user_id,
          limit: 10,
          relatedType: 'contract',
        });
        expect(contractOnly.items).toHaveLength(2);

        const reviewOnly = await repo.findNotificationsKeyset({
          userId: userA.user_id,
          limit: 10,
          notificationType: 'review_unlocked',
        });
        expect(reviewOnly.items).toHaveLength(1);

        // markRead scoped strictly to owner
        const targetId = page1.items[0]!.notification_id;
        expect(
          await repo.markRead(userB.user_id, targetId, new Date()),
        ).toBeNull();

        const firstReadAt = new Date('2026-12-19T12:00:00.000Z');
        const firstMark = await repo.markRead(
          userA.user_id,
          targetId,
          firstReadAt,
        );
        expect(firstMark?.wasUpdated).toBe(true);
        expect(firstMark?.record.read_at).toEqual(firstReadAt);

        // Idempotent second call preserves original read_at
        const secondMark = await repo.markRead(
          userA.user_id,
          targetId,
          new Date('2026-12-19T15:00:00.000Z'),
        );
        expect(secondMark?.wasUpdated).toBe(false);
        expect(secondMark?.record.read_at).toEqual(firstReadAt);

        expect(await repo.countUnread(userA.user_id)).toBe(2);

        // unreadOnly filter
        const unreadPage = await repo.findNotificationsKeyset({
          userId: userA.user_id,
          limit: 10,
          unreadOnly: true,
        });
        expect(unreadPage.items).toHaveLength(2);

        // markAllRead clears remaining unread rows for user A only
        const allReadCount = await repo.markAllRead(
          userA.user_id,
          new Date('2026-12-19T16:00:00.000Z'),
        );
        expect(allReadCount).toBe(2);
        expect(await repo.countUnread(userA.user_id)).toBe(0);
        expect(await repo.countUnread(userB.user_id)).toBe(1);

        throw new RollbackTransactionSignal();
      });
    } catch (error) {
      if (!(error instanceof RollbackTransactionSignal)) {
        throw error;
      }
    }
  });
});
