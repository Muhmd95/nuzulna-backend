import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { configureHttp } from '../src/platform/http/configure-http.js';
import { NOTIFICATION_EVENTS } from '../src/platform/notifications/notification-events.types.js';
import { NotificationEventPublisher } from '../src/platform/notifications/notification-event.publisher.js';
import { NotificationsRealtimeService } from '../src/platform/notifications/notifications-realtime.service.js';
import { NotificationsRepository } from '../src/platform/notifications/notifications.repository.js';
import type { NotificationRecord } from '../src/platform/notifications/notifications.types.js';
import { DomainError } from '../src/shared/errors/index.js';

describe('Notifications (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;
  let publisher: NotificationEventPublisher;

  let nextId = 1n;
  let store: NotificationRecord[] = [];

  const repositoryStub = {
    createNotifications: vi.fn(async (inputs) => {
      const now = new Date('2026-12-19T12:00:00.000Z');
      const created: NotificationRecord[] = inputs.map(
        (input: {
          userId: bigint;
          notificationType: NotificationRecord['notification_type'];
          title: string;
          body: string;
          relatedType?: NotificationRecord['related_type'];
          relatedId?: bigint;
        }) => ({
          notification_id: nextId++,
          user_id: input.userId,
          notification_type: input.notificationType,
          title: input.title,
          body: input.body,
          related_type: input.relatedType ?? null,
          related_id: input.relatedId ?? null,
          created_at: now,
          read_at: null,
        }),
      );
      store.push(...created);
      return created;
    }),
    findNotificationsKeyset: vi.fn(async (input) => {
      let rows = store.filter((r) => r.user_id === input.userId);
      if (input.unreadOnly) rows = rows.filter((r) => r.read_at === null);
      if (input.notificationType) {
        rows = rows.filter(
          (r) => r.notification_type === input.notificationType,
        );
      }
      if (input.relatedType) {
        rows = rows.filter((r) => r.related_type === input.relatedType);
      }
      rows = [...rows].sort((a, b) =>
        a.created_at.getTime() !== b.created_at.getTime()
          ? b.created_at.getTime() - a.created_at.getTime()
          : Number(b.notification_id - a.notification_id),
      );
      const hasMore = rows.length > input.limit;
      const items = hasMore ? rows.slice(0, input.limit) : rows;
      const last = items[items.length - 1];
      return {
        items,
        nextCursor:
          hasMore && last
            ? { afterCreatedAt: last.created_at, afterId: last.notification_id }
            : null,
      };
    }),
    countUnread: vi.fn(
      async (userId: bigint) =>
        store.filter((r) => r.user_id === userId && r.read_at === null).length,
    ),
    markRead: vi.fn(
      async (userId: bigint, notificationId: bigint, readAt: Date) => {
        const idx = store.findIndex(
          (r) => r.user_id === userId && r.notification_id === notificationId,
        );
        if (idx === -1) return null;
        const current = store[idx]!;
        if (current.read_at !== null) {
          return { record: current, wasUpdated: false };
        }
        const updated: NotificationRecord = { ...current, read_at: readAt };
        store[idx] = updated;
        return { record: updated, wasUpdated: true };
      },
    ),
    markAllRead: vi.fn(async (userId: bigint, readAt: Date) => {
      let count = 0;
      store = store.map((r) => {
        if (r.user_id === userId && r.read_at === null) {
          count += 1;
          return { ...r, read_at: readAt };
        }
        return r;
      });
      return count;
    }),
  };

  const realtimeStub = {
    createTokenRequest: vi.fn(),
    publishNotificationCreated: vi.fn().mockResolvedValue(undefined),
    publishNotificationRead: vi.fn().mockResolvedValue(undefined),
    publishNotificationsReadAll: vi.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    nextId = 1n;
    store = [];

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(NotificationsRepository)
      .useValue(repositoryStub)
      .overrideProvider(NotificationsRealtimeService)
      .useValue(realtimeStub)
      .compile();

    app = moduleFixture.createNestApplication();
    configureHttp(app);
    await app.init();
    jwtService = app.get(JwtService);
    publisher = app.get(NotificationEventPublisher);
  });

  afterEach(async () => {
    await app.close();
  });

  async function signToken(userId: string, role = 'standard'): Promise<string> {
    return jwtService.signAsync({
      sub: userId,
      user_id: userId,
      session_id: '11111111-1111-4111-8111-111111111111',
      roles: [role],
    });
  }

  it('enforces auth across all 5 endpoints', async () => {
    await request(app.getHttpServer()).get('/api/v1/notifications').expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/notifications/unread-count')
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/notifications/realtime-token')
      .expect(401);
    await request(app.getHttpServer())
      .patch('/api/v1/notifications/read-all')
      .expect(401);
    await request(app.getHttpServer())
      .patch('/api/v1/notifications/1/read')
      .expect(401);
  });

  it('handles event-to-notification flow, list, unread count, mark-one-read (idempotent & 404), and mark-all-read', async () => {
    const landlordToken = await signToken('20', 'landlord');
    const otherToken = await signToken('99', 'standard');

    await publisher.publish(NOTIFICATION_EVENTS.APPLICATION_SUBMITTED, {
      applicationId: '10',
      landlordId: '20',
      listingTitle: 'Zamalek Loft',
    });
    await publisher.publish(NOTIFICATION_EVENTS.VIEWING_REQUESTED, {
      viewingId: '11',
      landlordId: '20',
    });

    const listRes = await request(app.getHttpServer())
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${landlordToken}`)
      .expect(200);
    expect(listRes.body.items).toHaveLength(2);
    expect(realtimeStub.publishNotificationCreated).toHaveBeenCalledTimes(2);

    const unreadRes = await request(app.getHttpServer())
      .get('/api/v1/notifications/unread-count')
      .set('Authorization', `Bearer ${landlordToken}`)
      .expect(200);
    expect(unreadRes.body).toEqual({ unread_count: 2 });

    // Other user cannot mark landlord's notification read
    await request(app.getHttpServer())
      .patch('/api/v1/notifications/1/read')
      .set('Authorization', `Bearer ${otherToken}`)
      .expect(404);

    // Mark one read (idempotent)
    const firstMark = await request(app.getHttpServer())
      .patch('/api/v1/notifications/1/read')
      .set('Authorization', `Bearer ${landlordToken}`)
      .expect(200);
    expect(firstMark.body.read_at).not.toBeNull();
    expect(realtimeStub.publishNotificationRead).toHaveBeenCalledTimes(1);

    const secondMark = await request(app.getHttpServer())
      .patch('/api/v1/notifications/1/read')
      .set('Authorization', `Bearer ${landlordToken}`)
      .expect(200);
    expect(secondMark.body.read_at).toBe(firstMark.body.read_at);
    expect(realtimeStub.publishNotificationRead).toHaveBeenCalledTimes(1);

    // Mark all read clears the remaining unread notification
    const markAllRes = await request(app.getHttpServer())
      .patch('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${landlordToken}`)
      .expect(200);
    expect(markAllRes.body.updated_count).toBe(1);
    expect(realtimeStub.publishNotificationsReadAll).toHaveBeenCalledTimes(1);
  });

  it('returns 503 when Ably is unconfigured and 200 with TokenRequest when configured', async () => {
    const token = await signToken('7');

    realtimeStub.createTokenRequest.mockRejectedValueOnce(
      DomainError.serviceUnavailable(
        'REALTIME_NOT_CONFIGURED',
        'Realtime notifications broker is not configured.',
      ),
    );
    await request(app.getHttpServer())
      .post('/api/v1/notifications/realtime-token')
      .set('Authorization', `Bearer ${token}`)
      .expect(503);

    realtimeStub.createTokenRequest.mockResolvedValueOnce({
      token_request: {
        keyName: 'app.key',
        ttl: 3_600_000,
        timestamp: 1_766_145_600_000,
        capability: '{"nuzulna:notifications:user:7":["subscribe"]}',
        clientId: '7',
        nonce: 'nonce',
        mac: 'mac',
      },
      channel: 'nuzulna:notifications:user:7',
      expires_at: '2026-12-19T13:00:00.000Z',
    });
    const okRes = await request(app.getHttpServer())
      .post('/api/v1/notifications/realtime-token')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(okRes.body.channel).toBe('nuzulna:notifications:user:7');
    expect(okRes.body.token_request.mac).toBe('mac');
  });
});
