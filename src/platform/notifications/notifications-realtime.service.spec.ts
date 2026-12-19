import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import { DomainError } from '../../shared/errors/index.js';
import type { ConfigurationService } from '../configuration/configuration.service.js';
import type { NotificationItemResponseDto } from './dto/notifications.dto.js';
import {
  ABLY_NOTIFICATION_EVENTS,
  NotificationsRealtimeService,
} from './notifications-realtime.service.js';

const { publishMock, createTokenRequestMock, channelsGetMock, RestMock } =
  vi.hoisted(() => {
    const publish = vi.fn().mockResolvedValue(undefined);
    const channelsGet = vi.fn(() => ({ publish }));
    const createTokenRequest = vi.fn().mockResolvedValue({
      keyName: 'appId.keyId',
      ttl: 3_600_000,
      timestamp: 1_766_145_600_000,
      capability: '{"nuzulna:notifications:user:7":["subscribe"]}',
      clientId: '7',
      nonce: 'nonce-123',
      mac: 'mac-abc',
    });
    const Rest = vi.fn(function () {
      return {
        channels: { get: channelsGet },
        auth: { createTokenRequest },
      };
    });
    return {
      publishMock: publish,
      createTokenRequestMock: createTokenRequest,
      channelsGetMock: channelsGet,
      RestMock: Rest,
    };
  });

vi.mock('ably', () => ({
  Rest: RestMock,
}));

function makeConfig(overrides: Partial<ConfigurationService> = {}) {
  return {
    isAblyConfigured: true,
    ablyApiKey: 'appId.keyId:keySecret',
    ablyChannelPrefix: 'nuzulna',
    ablyTokenTtlMs: 3_600_000,
    isProduction: false,
    ...overrides,
  } as unknown as ConfigurationService;
}

function makeLogger() {
  const log = vi.fn();
  const debug = vi.fn();
  const warn = vi.fn();
  const error = vi.fn();
  return {
    log,
    debug,
    warn,
    error,
    logger: { log, debug, warn, error } as unknown as Logger,
  };
}

const sampleNotification: NotificationItemResponseDto = {
  notification_id: '10',
  notification_type: 'application_submitted',
  title: 'New application',
  body: 'A tenant submitted an application.',
  related_type: 'rental_application',
  related_id: '99',
  created_at: '2026-12-19T12:00:00.000Z',
  read_at: null,
};

describe('NotificationsRealtimeService', () => {
  it('builds private per-user channel names using configured prefix', () => {
    const service = new NotificationsRealtimeService(
      makeConfig({ ablyChannelPrefix: 'nuzulna-dev' }),
      makeLogger().logger,
    );
    expect(service.buildUserChannel('42')).toBe(
      'nuzulna-dev:notifications:user:42',
    );
  });

  it('throws 503 DomainError when minting a token without ABLY_API_KEY', async () => {
    const service = new NotificationsRealtimeService(
      makeConfig({ isAblyConfigured: false, ablyApiKey: undefined }),
      makeLogger().logger,
    );

    await expect(service.createTokenRequest('7')).rejects.toMatchObject({
      category: 'SERVICE_UNAVAILABLE',
      code: 'REALTIME_NOT_CONFIGURED',
    });
    expect(DomainError.serviceUnavailable('x', 'y').category).toBe(
      'SERVICE_UNAVAILABLE',
    );
  });

  it('mints a subscribe-only Ably TokenRequest scoped to the caller channel', async () => {
    createTokenRequestMock.mockClear();
    const service = new NotificationsRealtimeService(
      makeConfig(),
      makeLogger().logger,
    );

    const response = await service.createTokenRequest('7');

    expect(createTokenRequestMock).toHaveBeenCalledWith({
      clientId: '7',
      ttl: 3_600_000,
      capability: JSON.stringify({
        'nuzulna:notifications:user:7': ['subscribe'],
      }),
    });
    expect(response.channel).toBe('nuzulna:notifications:user:7');
    expect(response.expires_at).toBe(
      new Date(1_766_145_600_000 + 3_600_000).toISOString(),
    );
    expect(response.token_request.mac).toBe('mac-abc');
  });

  it('skips publishing gracefully when ABLY_API_KEY is unset and warns in production', async () => {
    publishMock.mockClear();
    const { logger, warn } = makeLogger();
    const service = new NotificationsRealtimeService(
      makeConfig({
        isAblyConfigured: false,
        ablyApiKey: undefined,
        isProduction: true,
      }),
      logger,
    );

    await service.publishNotificationCreated('7', sampleNotification);
    await service.publishNotificationRead('7', {
      notification_id: '10',
      read_at: '2026-12-19T12:05:00.000Z',
    });

    expect(publishMock).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('publishes all 3 realtime event types and isolates Ably errors', async () => {
    publishMock.mockClear();
    channelsGetMock.mockClear();
    const { logger, error } = makeLogger();
    const service = new NotificationsRealtimeService(makeConfig(), logger);

    await service.publishNotificationCreated('7', sampleNotification);
    await service.publishNotificationRead('7', {
      notification_id: '10',
      read_at: '2026-12-19T12:05:00.000Z',
    });
    await service.publishNotificationsReadAll('7', {
      read_at: '2026-12-19T12:06:00.000Z',
      updated_count: 3,
    });

    expect(publishMock).toHaveBeenNthCalledWith(
      1,
      ABLY_NOTIFICATION_EVENTS.CREATED,
      sampleNotification,
    );
    expect(publishMock).toHaveBeenNthCalledWith(
      2,
      ABLY_NOTIFICATION_EVENTS.READ,
      { notification_id: '10', read_at: '2026-12-19T12:05:00.000Z' },
    );
    expect(publishMock).toHaveBeenNthCalledWith(
      3,
      ABLY_NOTIFICATION_EVENTS.READ_ALL,
      { read_at: '2026-12-19T12:06:00.000Z', updated_count: 3 },
    );

    publishMock.mockRejectedValueOnce(new Error('Ably 502'));
    await expect(
      service.publishNotificationCreated('7', sampleNotification),
    ).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
  });
});
