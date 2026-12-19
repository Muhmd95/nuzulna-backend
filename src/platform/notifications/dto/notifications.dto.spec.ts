import { describe, expect, it } from 'vitest';
import {
  ListNotificationsQuerySchema,
  NotificationIdParamSchema,
} from './notifications.dto.js';

describe('notifications DTO schemas', () => {
  it('validates positive numeric notification IDs', () => {
    expect(NotificationIdParamSchema.parse({ id: '42' })).toEqual({
      id: '42',
    });
    expect(() => NotificationIdParamSchema.parse({ id: '0' })).toThrow();
    expect(() => NotificationIdParamSchema.parse({ id: 'abc' })).toThrow();
  });

  it('parses query defaults, boolean transforms, and enum filters', () => {
    const defaults = ListNotificationsQuerySchema.parse({});
    expect(defaults.limit).toBe(20);
    expect(defaults.unread_only).toBeUndefined();

    const filtered = ListNotificationsQuerySchema.parse({
      limit: '10',
      unread_only: 'true',
      notification_type: 'contract_confirmed',
      related_type: 'contract',
      after_created_at: '2026-12-01T12:00:00.000Z',
      after_id: '15',
    });
    expect(filtered).toEqual({
      limit: 10,
      unread_only: true,
      notification_type: 'contract_confirmed',
      related_type: 'contract',
      after_created_at: '2026-12-01T12:00:00.000Z',
      after_id: '15',
    });
  });

  it('rejects incomplete cursor pairs and invalid enums', () => {
    expect(() =>
      ListNotificationsQuerySchema.parse({
        after_created_at: '2026-12-01T12:00:00.000Z',
      }),
    ).toThrow(/after_id/);

    expect(() =>
      ListNotificationsQuerySchema.parse({
        notification_type: 'unknown_event',
      }),
    ).toThrow();
  });
});
