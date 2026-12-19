import { describe, expect, it, vi } from 'vitest';
import { NotificationsController } from './notifications.controller.js';
import type { NotificationsService } from './notifications.service.js';

const actor = {
  userId: '7',
  sessionId: 'sess-1',
  roleType: 'standard',
  roles: ['standard'],
};

describe('NotificationsController', () => {
  function createController() {
    const service = {
      listNotifications: vi.fn().mockResolvedValue({
        items: [],
        next_cursor: null,
        has_more: false,
      }),
      getUnreadCount: vi.fn().mockResolvedValue({ unread_count: 3 }),
      createRealtimeToken: vi.fn().mockResolvedValue({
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
      }),
      markAllRead: vi.fn().mockResolvedValue({
        updated_count: 3,
        read_at: '2026-12-19T12:00:00.000Z',
      }),
      markRead: vi.fn().mockResolvedValue({ notification_id: '10' }),
    };

    return {
      service,
      controller: new NotificationsController(
        service as unknown as NotificationsService,
      ),
    };
  }

  it('delegates all 5 endpoints to NotificationsService', async () => {
    const { controller, service } = createController();

    await controller.listNotifications(actor, { limit: 20 });
    expect(service.listNotifications).toHaveBeenCalledWith(actor, {
      limit: 20,
    });

    await controller.getUnreadCount(actor);
    expect(service.getUnreadCount).toHaveBeenCalledWith(actor);

    await controller.createRealtimeToken(actor);
    expect(service.createRealtimeToken).toHaveBeenCalledWith(actor);

    await controller.markAllRead(actor);
    expect(service.markAllRead).toHaveBeenCalledWith(actor);

    await controller.markRead(actor, { id: '10' });
    expect(service.markRead).toHaveBeenCalledWith(actor, '10');
  });
});
