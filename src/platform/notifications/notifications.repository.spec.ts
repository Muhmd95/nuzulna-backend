import { describe, expect, it, vi } from 'vitest';
import { DomainError } from '../../shared/errors/index.js';
import type { PrismaService } from '../database/prisma.service.js';
import { NotificationsRepository } from './notifications.repository.js';
import type { NotificationRecord } from './notifications.types.js';

function makeRecord(
  overrides: Partial<NotificationRecord> = {},
): NotificationRecord {
  return {
    notification_id: 10n,
    user_id: 7n,
    notification_type: 'application_submitted',
    title: 'New rental application',
    body: 'You received a new rental application.',
    related_type: 'rental_application',
    related_id: 99n,
    created_at: new Date('2026-12-19T12:00:00.000Z'),
    read_at: null,
    ...overrides,
  };
}

describe('NotificationsRepository', () => {
  const createMockPrisma = () => ({
    notifications: {
      createManyAndReturn: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      updateMany: vi.fn(),
      findFirst: vi.fn(),
    },
  });

  it('returns empty array without hitting DB when createNotifications input is empty', async () => {
    const prisma = createMockPrisma();
    const repo = new NotificationsRepository(
      prisma as unknown as PrismaService,
    );

    const result = await repo.createNotifications([]);
    expect(result).toEqual([]);
    expect(prisma.notifications.createManyAndReturn).not.toHaveBeenCalled();
  });

  it('maps foreign key and check errors on createNotifications', async () => {
    const prisma = createMockPrisma();
    const repo = new NotificationsRepository(
      prisma as unknown as PrismaService,
    );

    prisma.notifications.createManyAndReturn.mockRejectedValueOnce({
      code: 'P2003',
    });
    await expect(
      repo.createNotifications([
        {
          userId: 999n,
          notificationType: 'proposal_created',
          title: 'Proposal',
          body: 'New proposal.',
        },
      ]),
    ).rejects.toMatchObject({
      code: 'NOTIFICATION_RECIPIENT_NOT_FOUND',
      category: 'NOT_FOUND',
    });

    prisma.notifications.createManyAndReturn.mockRejectedValueOnce({
      meta: {
        driverAdapterError: {
          cause: {
            code: '23514',
            constraint: 'chk_notifications_title_non_empty',
          },
        },
      },
    });
    await expect(
      repo.createNotifications([
        {
          userId: 7n,
          notificationType: 'proposal_created',
          title: ' ',
          body: 'Invalid',
        },
      ]),
    ).rejects.toBeInstanceOf(DomainError);
  });

  it('supports keyset pagination and filters in findNotificationsKeyset', async () => {
    const prisma = createMockPrisma();
    const repo = new NotificationsRepository(
      prisma as unknown as PrismaService,
    );
    const first = makeRecord({ notification_id: 2n });
    const second = makeRecord({
      notification_id: 1n,
      created_at: new Date('2026-12-19T11:00:00.000Z'),
    });
    prisma.notifications.findMany.mockResolvedValueOnce([first, second]);

    const cursorDate = new Date('2026-12-19T13:00:00.000Z');
    const page = await repo.findNotificationsKeyset({
      userId: 7n,
      limit: 1,
      unreadOnly: true,
      notificationType: 'application_submitted',
      relatedType: 'rental_application',
      cursor: { afterCreatedAt: cursorDate, afterId: 5n },
    });

    expect(page.items).toEqual([first]);
    expect(page.nextCursor).toEqual({
      afterCreatedAt: first.created_at,
      afterId: 2n,
    });
    expect(prisma.notifications.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 2,
        orderBy: [{ created_at: 'desc' }, { notification_id: 'desc' }],
      }),
    );
  });

  it('marks unread notification as read idempotently and returns null when missing/unowned', async () => {
    const prisma = createMockPrisma();
    const repo = new NotificationsRepository(
      prisma as unknown as PrismaService,
    );
    const readAt = new Date('2026-12-19T12:30:00.000Z');

    prisma.notifications.updateMany.mockResolvedValueOnce({ count: 1 });
    prisma.notifications.findFirst.mockResolvedValueOnce(
      makeRecord({ read_at: readAt }),
    );
    const newlyRead = await repo.markRead(7n, 10n, readAt);
    expect(newlyRead?.wasUpdated).toBe(true);
    expect(newlyRead?.record.read_at).toEqual(readAt);

    prisma.notifications.updateMany.mockResolvedValueOnce({ count: 0 });
    prisma.notifications.findFirst.mockResolvedValueOnce(
      makeRecord({ read_at: readAt }),
    );
    const alreadyRead = await repo.markRead(7n, 10n, new Date());
    expect(alreadyRead?.wasUpdated).toBe(false);
    expect(alreadyRead?.record.read_at).toEqual(readAt);

    prisma.notifications.updateMany.mockResolvedValueOnce({ count: 0 });
    prisma.notifications.findFirst.mockResolvedValueOnce(null);
    expect(await repo.markRead(8n, 10n, readAt)).toBeNull();
  });

  it('counts unread and marks all unread notifications read', async () => {
    const prisma = createMockPrisma();
    const repo = new NotificationsRepository(
      prisma as unknown as PrismaService,
    );
    prisma.notifications.count.mockResolvedValueOnce(4);
    expect(await repo.countUnread(7n)).toBe(4);

    const readAt = new Date('2026-12-19T12:30:00.000Z');
    prisma.notifications.updateMany.mockResolvedValueOnce({ count: 4 });
    expect(await repo.markAllRead(7n, readAt)).toBe(4);
  });
});
