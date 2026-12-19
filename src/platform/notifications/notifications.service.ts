import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { DomainError } from '../../shared/errors/index.js';
import {
  ListNotificationsResponseDto,
  MarkAllReadResponseDto,
  NotificationItemResponseDto,
  UnreadCountResponseDto,
  type ListNotificationsQueryDto,
  type RealtimeTokenResponseDto,
} from './dto/notifications.dto.js';
import type { NotificationActorUser } from './notifications.decorators.js';
import { NotificationsRealtimeService } from './notifications-realtime.service.js';
import { NotificationsRepository } from './notifications.repository.js';
import type {
  CreateNotificationInput,
  NotificationRecord,
} from './notifications.types.js';

/** In-app notifications persistence, read receipts, and realtime dispatch. */
@Injectable()
export class NotificationsService {
  constructor(
    @Inject(NotificationsRepository)
    private readonly repository: NotificationsRepository,
    @Inject(NotificationsRealtimeService)
    private readonly realtime: NotificationsRealtimeService,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  async listNotifications(
    actor: NotificationActorUser,
    query: ListNotificationsQueryDto,
  ): Promise<ListNotificationsResponseDto> {
    const userId = BigInt(actor.userId);
    const cursor =
      query.after_created_at !== undefined && query.after_id !== undefined
        ? {
            afterCreatedAt: new Date(query.after_created_at),
            afterId: BigInt(query.after_id),
          }
        : undefined;

    const page = await this.repository.findNotificationsKeyset({
      userId,
      limit: query.limit,
      cursor,
      ...(query.unread_only !== undefined
        ? { unreadOnly: query.unread_only }
        : {}),
      ...(query.notification_type !== undefined
        ? { notificationType: query.notification_type }
        : {}),
      ...(query.related_type !== undefined
        ? { relatedType: query.related_type }
        : {}),
    });

    return ListNotificationsResponseDto.create({
      items: page.items.map(toNotificationItemResponse),
      next_cursor: page.nextCursor
        ? {
            after_created_at: page.nextCursor.afterCreatedAt.toISOString(),
            after_id: page.nextCursor.afterId.toString(),
          }
        : null,
      has_more: page.nextCursor !== null,
    } satisfies ListNotificationsResponseDto);
  }

  async getUnreadCount(
    actor: NotificationActorUser,
  ): Promise<UnreadCountResponseDto> {
    const unreadCount = await this.repository.countUnread(BigInt(actor.userId));
    return UnreadCountResponseDto.create({
      unread_count: unreadCount,
    } satisfies UnreadCountResponseDto);
  }

  async markRead(
    actor: NotificationActorUser,
    notificationIdRaw: string,
  ): Promise<NotificationItemResponseDto> {
    const userId = BigInt(actor.userId);
    const notificationId = BigInt(notificationIdRaw);
    const readAt = new Date();

    const result = await this.repository.markRead(
      userId,
      notificationId,
      readAt,
    );
    if (!result) {
      throw DomainError.notFound(
        'NOTIFICATION_NOT_FOUND',
        'Notification not found.',
      );
    }

    if (result.wasUpdated && result.record.read_at) {
      await this.realtime.publishNotificationRead(actor.userId, {
        notification_id: result.record.notification_id.toString(),
        read_at: result.record.read_at.toISOString(),
      });
    }

    return toNotificationItemResponse(result.record);
  }

  async markAllRead(
    actor: NotificationActorUser,
  ): Promise<MarkAllReadResponseDto> {
    const userId = BigInt(actor.userId);
    const readAt = new Date();
    const updatedCount = await this.repository.markAllRead(userId, readAt);
    const readAtIso = readAt.toISOString();

    if (updatedCount > 0) {
      await this.realtime.publishNotificationsReadAll(actor.userId, {
        read_at: readAtIso,
        updated_count: updatedCount,
      });
    }

    return MarkAllReadResponseDto.create({
      updated_count: updatedCount,
      read_at: readAtIso,
    } satisfies MarkAllReadResponseDto);
  }

  async createRealtimeToken(
    actor: NotificationActorUser,
  ): Promise<RealtimeTokenResponseDto> {
    return this.realtime.createTokenRequest(actor.userId);
  }

  async createNotifications(
    inputs: readonly CreateNotificationInput[],
  ): Promise<readonly NotificationRecord[]> {
    const deduped = deduplicateNotifications(inputs);
    if (deduped.length === 0) {
      return [];
    }

    const created = await this.repository.createNotifications(deduped);

    this.logger.log(
      { count: created.length },
      'Created in-app notification records',
    );

    await Promise.all(
      created.map((record) =>
        this.realtime.publishNotificationCreated(
          record.user_id.toString(),
          toNotificationItemResponse(record),
        ),
      ),
    );

    return created;
  }
}

function deduplicateNotifications(
  inputs: readonly CreateNotificationInput[],
): CreateNotificationInput[] {
  const seen = new Set<string>();
  const unique: CreateNotificationInput[] = [];

  for (const input of inputs) {
    const key = [
      input.userId.toString(),
      input.notificationType,
      input.relatedType ?? '',
      input.relatedId?.toString() ?? '',
    ].join('|');

    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    unique.push(input);
  }

  return unique;
}

export function toNotificationItemResponse(
  record: NotificationRecord,
): NotificationItemResponseDto {
  return NotificationItemResponseDto.create({
    notification_id: record.notification_id.toString(),
    notification_type: record.notification_type,
    title: record.title,
    body: record.body,
    related_type: record.related_type,
    related_id:
      record.related_id !== null ? record.related_id.toString() : null,
    created_at: record.created_at.toISOString(),
    read_at: record.read_at ? record.read_at.toISOString() : null,
  } satisfies NotificationItemResponseDto);
}
