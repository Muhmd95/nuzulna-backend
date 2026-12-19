import { Inject, Injectable } from '@nestjs/common';
import * as Ably from 'ably';
import { Logger } from 'nestjs-pino';
import { DomainError } from '../../shared/errors/index.js';
import { ConfigurationService } from '../configuration/configuration.service.js';
import {
  RealtimeTokenResponseDto,
  type NotificationItemResponseDto,
} from './dto/notifications.dto.js';

export const ABLY_NOTIFICATION_EVENTS = {
  CREATED: 'notification.created',
  READ: 'notification.read',
  READ_ALL: 'notifications.read_all',
} as const;

export interface NotificationReadRealtimePayload {
  readonly notification_id: string;
  readonly read_at: string;
}

export interface NotificationsReadAllRealtimePayload {
  readonly read_at: string;
  readonly updated_count: number;
}

/**
 * Stateless Ably REST adapter for Vercel serverless deployments.
 * Uses `Ably.Rest` (never persistent `Ably.Realtime`) and locally signed
 * HMAC `TokenRequest`s scoped strictly to `subscribe` on the caller's channel.
 */
@Injectable()
export class NotificationsRealtimeService {
  private client: Ably.Rest | null = null;
  private warnedUnconfigured = false;

  constructor(
    @Inject(ConfigurationService)
    private readonly config: ConfigurationService,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  buildUserChannel(userId: string): string {
    return `${this.config.ablyChannelPrefix}:notifications:user:${userId}`;
  }

  async createTokenRequest(userId: string): Promise<RealtimeTokenResponseDto> {
    if (!this.config.isAblyConfigured) {
      throw DomainError.serviceUnavailable(
        'REALTIME_NOT_CONFIGURED',
        'Realtime notifications broker is not configured.',
      );
    }

    const client = this.getOrCreateClient();
    const channel = this.buildUserChannel(userId);
    const tokenRequest = await client.auth.createTokenRequest({
      clientId: userId,
      ttl: this.config.ablyTokenTtlMs,
      capability: JSON.stringify({ [channel]: ['subscribe'] }),
    });

    const ttl = tokenRequest.ttl ?? this.config.ablyTokenTtlMs;
    const timestamp = tokenRequest.timestamp ?? Date.now();
    const expiresAt = new Date(timestamp + ttl).toISOString();

    return RealtimeTokenResponseDto.create({
      token_request: {
        keyName: tokenRequest.keyName,
        ttl,
        timestamp,
        capability: tokenRequest.capability ?? '{}',
        clientId: tokenRequest.clientId ?? userId,
        nonce: tokenRequest.nonce,
        mac: tokenRequest.mac,
      },
      channel,
      expires_at: expiresAt,
    } satisfies RealtimeTokenResponseDto);
  }

  async publishNotificationCreated(
    userId: string,
    notification: NotificationItemResponseDto,
  ): Promise<void> {
    await this.publishEvent(
      userId,
      ABLY_NOTIFICATION_EVENTS.CREATED,
      notification,
    );
  }

  async publishNotificationRead(
    userId: string,
    payload: NotificationReadRealtimePayload,
  ): Promise<void> {
    await this.publishEvent(userId, ABLY_NOTIFICATION_EVENTS.READ, payload);
  }

  async publishNotificationsReadAll(
    userId: string,
    payload: NotificationsReadAllRealtimePayload,
  ): Promise<void> {
    await this.publishEvent(userId, ABLY_NOTIFICATION_EVENTS.READ_ALL, payload);
  }

  private async publishEvent(
    userId: string,
    eventName: string,
    data: unknown,
  ): Promise<void> {
    if (!this.config.isAblyConfigured) {
      if (!this.warnedUnconfigured) {
        this.warnedUnconfigured = true;
        if (this.config.isProduction) {
          this.logger.warn(
            { eventName },
            'Ably realtime notifications skipped: ABLY_API_KEY is not configured',
          );
        } else {
          this.logger.debug(
            { eventName },
            'Ably realtime notifications skipped: ABLY_API_KEY is not configured',
          );
        }
      }
      return;
    }

    const channelName = this.buildUserChannel(userId);
    try {
      const channel = this.getOrCreateClient().channels.get(channelName);
      await channel.publish(eventName, data);
    } catch (error: unknown) {
      this.logger.error(
        { err: error, userId, channel: channelName, eventName },
        'Failed to publish realtime notification',
      );
    }
  }

  private getOrCreateClient(): Ably.Rest {
    if (this.client) {
      return this.client;
    }

    this.client = new Ably.Rest({
      key: this.config.ablyApiKey ?? '',
    });
    return this.client;
  }
}
