import type { Logger } from 'nestjs-pino';
import { describe, expect, it, vi } from 'vitest';
import { DomainError } from '../../shared/errors/index.js';
import type { NotificationsRealtimeService } from './notifications-realtime.service.js';
import type { NotificationsRepository } from './notifications.repository.js';
import { NotificationsService } from './notifications.service.js';
import type { NotificationRecord } from './notifications.types.js';

const actor = {
  userId: '7',
  sessionId: 'sess-1',
  roleType: 'standard',
  roles: ['standard'],
};

function makeRecord(
  overrides: Partial<NotificationRecord> = {},
): NotificationRecord {
  return {
    notification_id: 10n,
    user_id: 7n,
    notification_type: 'contract_confirmed',
    title: 'Contract confirmed',
    body: 'Contract #5 is now active.',
    related_type: 'contract',
    related_id: 5n,
    created_at: new Date('2026-12-19T12:00:00.000Z'),
    read_at: null,
    ...overrides,
  };
}

function createDeps() {
  const repository = {
    createNotifications: vi.fn(),
    findNotificationsKeyset: vi.fn(),
    countUnread: vi.fn(),
    markRead: vi.fn(),
    markAllRead: vi.fn(),
  };
  const realtime = {
    createTokenRequest: vi.fn(),
    publishNotificationCreated: vi.fn().mockResolvedValue(undefined),
    publishNotificationRead: vi.fn().mockResolvedValue(undefined),
    publishNotificationsReadAll: vi.fn().mockResolvedValue(undefined),
  };
  const logger = {
    log: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };

  return {
    repository,
    realtime,
    logger,
    service: new NotificationsService(
      repository as unknown as NotificationsRepository,
      realtime as unknown as NotificationsRealtimeService,
      logger as unknown as Logger,
    ),
  };
}

describe('NotificationsService', () => {
  it('lists notifications with mapped keyset pagination cursor', async () => {
    const { service, repository } = createDeps();
    const record = makeRecord();
    repository.findNotificationsKeyset.mockResolvedValueOnce({
      items: [record],
      nextCursor: {
        afterCreatedAt: record.created_at,
        afterId: record.notification_id,
      },
    });

    const result = await service.listNotifications(actor, {
      limit: 1,
      unread_only: true,
    });

    expect(result.has_more).toBe(true);
    expect(result.next_cursor).toEqual({
      after_created_at: '2026-12-19T12:00:00.000Z',
      after_id: '10',
    });
    expect(result.items[0]?.notification_id).toBe('10');
  });

  it('publishes notification.read only when newly marked read and throws 404 when missing', async () => {
    const { service, repository, realtime } = createDeps();
    const readAt = new Date('2026-12-19T12:15:00.000Z');

    repository.markRead.mockResolvedValueOnce({
      record: makeRecord({ read_at: readAt }),
      wasUpdated: true,
    });
    const first = await service.markRead(actor, '10');
    expect(first.read_at).toBe('2026-12-19T12:15:00.000Z');
    expect(realtime.publishNotificationRead).toHaveBeenCalledWith('7', {
      notification_id: '10',
      read_at: '2026-12-19T12:15:00.000Z',
    });

    realtime.publishNotificationRead.mockClear();
    repository.markRead.mockResolvedValueOnce({
      record: makeRecord({ read_at: readAt }),
      wasUpdated: false,
    });
    await service.markRead(actor, '10');
    expect(realtime.publishNotificationRead).not.toHaveBeenCalled();

    repository.markRead.mockResolvedValueOnce(null);
    await expect(service.markRead(actor, '999')).rejects.toBeInstanceOf(
      DomainError,
    );
  });

  it('publishes notifications.read_all only when updated_count > 0', async () => {
    const { service, repository, realtime } = createDeps();

    repository.markAllRead.mockResolvedValueOnce(0);
    const none = await service.markAllRead(actor);
    expect(none.updated_count).toBe(0);
    expect(realtime.publishNotificationsReadAll).not.toHaveBeenCalled();

    repository.markAllRead.mockResolvedValueOnce(3);
    const updated = await service.markAllRead(actor);
    expect(updated.updated_count).toBe(3);
    expect(realtime.publishNotificationsReadAll).toHaveBeenCalledWith('7', {
      read_at: updated.read_at,
      updated_count: 3,
    });
  });

  it('deduplicates recipients before persisting and publishing notification.created', async () => {
    const { service, repository, realtime } = createDeps();
    const record = makeRecord();
    repository.createNotifications.mockResolvedValueOnce([record]);

    await service.createNotifications([
      {
        userId: 7n,
        notificationType: 'contract_confirmed',
        title: 'Contract confirmed',
        body: 'Contract #5 is now active.',
        relatedType: 'contract',
        relatedId: 5n,
      },
      {
        userId: 7n,
        notificationType: 'contract_confirmed',
        title: 'Duplicate',
        body: 'Duplicate.',
        relatedType: 'contract',
        relatedId: 5n,
      },
    ]);

    expect(repository.createNotifications).toHaveBeenCalledWith([
      expect.objectContaining({ userId: 7n, title: 'Contract confirmed' }),
    ]);
    expect(realtime.publishNotificationCreated).toHaveBeenCalledWith(
      '7',
      expect.objectContaining({ notification_id: '10' }),
    );
  });

  it('delegates unread count and realtime token generation', async () => {
    const { service, repository, realtime } = createDeps();
    repository.countUnread.mockResolvedValueOnce(2);
    expect(await service.getUnreadCount(actor)).toEqual({ unread_count: 2 });

    const tokenPayload = {
      token_request: {
        keyName: 'k',
        ttl: 3_600_000,
        timestamp: 1,
        capability: '{}',
        clientId: '7',
        nonce: 'n',
        mac: 'm',
      },
      channel: 'nuzulna:notifications:user:7',
      expires_at: '2026-12-19T13:00:00.000Z',
    };
    realtime.createTokenRequest.mockResolvedValueOnce(tokenPayload);
    expect(await service.createRealtimeToken(actor)).toEqual(tokenPayload);
  });
});
