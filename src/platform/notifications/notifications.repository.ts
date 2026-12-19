import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { DomainError } from '../../shared/errors/index.js';
import { parsePrismaError } from '../database/prisma-error.mapper.js';
import { PrismaService } from '../database/prisma.service.js';
import type {
  CreateNotificationInput,
  ListNotificationsInput,
  MarkReadResult,
  NotificationKeysetCursorInput,
  NotificationKeysetPageResult,
  NotificationRecord,
} from './notifications.types.js';

const NOTIFICATION_SELECT = {
  notification_id: true,
  user_id: true,
  notification_type: true,
  title: true,
  body: true,
  related_type: true,
  related_id: true,
  created_at: true,
  read_at: true,
} as const satisfies Prisma.notificationsSelect;

/** Persistence repository for strict ER `notifications` records. */
@Injectable()
export class NotificationsRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  async createNotifications(
    inputs: readonly CreateNotificationInput[],
  ): Promise<readonly NotificationRecord[]> {
    if (inputs.length === 0) {
      return [];
    }

    try {
      return await this.prisma.notifications.createManyAndReturn({
        data: inputs.map((input) => ({
          user_id: input.userId,
          notification_type: input.notificationType,
          title: input.title,
          body: input.body,
          related_type: input.relatedType ?? null,
          related_id: input.relatedId ?? null,
        })),
        select: NOTIFICATION_SELECT,
      });
    } catch (error) {
      mapNotificationsPersistenceError(error);
    }
  }

  async findNotificationsKeyset(
    input: ListNotificationsInput,
  ): Promise<NotificationKeysetPageResult<NotificationRecord>> {
    const filters: Prisma.notificationsWhereInput[] = [
      { user_id: input.userId },
    ];

    if (input.unreadOnly === true) {
      filters.push({ read_at: null });
    }
    if (input.notificationType !== undefined) {
      filters.push({ notification_type: input.notificationType });
    }
    if (input.relatedType !== undefined) {
      filters.push({ related_type: input.relatedType });
    }
    if (input.cursor !== undefined) {
      filters.push({
        OR: [
          { created_at: { lt: input.cursor.afterCreatedAt } },
          {
            AND: [
              { created_at: { equals: input.cursor.afterCreatedAt } },
              { notification_id: { lt: input.cursor.afterId } },
            ],
          },
        ],
      });
    }

    const rows = await this.prisma.notifications.findMany({
      where: { AND: filters },
      orderBy: [{ created_at: 'desc' }, { notification_id: 'desc' }],
      take: input.limit + 1,
      select: NOTIFICATION_SELECT,
    });

    const hasMore = rows.length > input.limit;
    const items = hasMore ? rows.slice(0, input.limit) : rows;
    const lastItem = items[items.length - 1];
    const nextCursor: NotificationKeysetCursorInput | null =
      hasMore && lastItem !== undefined
        ? {
            afterCreatedAt: lastItem.created_at,
            afterId: lastItem.notification_id,
          }
        : null;

    return { items, nextCursor };
  }

  async countUnread(userId: bigint): Promise<number> {
    return this.prisma.notifications.count({
      where: {
        user_id: userId,
        read_at: null,
      },
    });
  }

  async markRead(
    userId: bigint,
    notificationId: bigint,
    readAt: Date,
  ): Promise<MarkReadResult | null> {
    const updated = await this.prisma.notifications.updateMany({
      where: {
        notification_id: notificationId,
        user_id: userId,
        read_at: null,
      },
      data: {
        read_at: readAt,
      },
    });

    const record = await this.prisma.notifications.findFirst({
      where: {
        notification_id: notificationId,
        user_id: userId,
      },
      select: NOTIFICATION_SELECT,
    });

    if (!record) {
      return null;
    }

    return {
      record,
      wasUpdated: updated.count > 0,
    };
  }

  async markAllRead(userId: bigint, readAt: Date): Promise<number> {
    const result = await this.prisma.notifications.updateMany({
      where: {
        user_id: userId,
        read_at: null,
      },
      data: {
        read_at: readAt,
      },
    });

    return result.count;
  }
}

function mapNotificationsPersistenceError(error: unknown): never {
  const dbError = parsePrismaError(error);
  if (!dbError) {
    throw error;
  }

  if (dbError.kind === 'FOREIGN_KEY') {
    throw DomainError.notFound(
      'NOTIFICATION_RECIPIENT_NOT_FOUND',
      'Notification recipient user was not found.',
    );
  }
  if (dbError.kind === 'CHECK') {
    throw DomainError.validation(
      'INVALID_NOTIFICATION_DATA',
      'Notification fields violated database constraints.',
    );
  }
  if (dbError.kind === 'NOT_FOUND') {
    throw DomainError.notFound(
      'NOTIFICATION_NOT_FOUND',
      'Notification not found.',
    );
  }

  throw error;
}
