import type {
  notification_related_type,
  notification_type,
} from '../../generated/prisma/enums.js';

export interface NotificationKeysetCursorInput {
  readonly afterCreatedAt: Date;
  readonly afterId: bigint;
}

export interface NotificationKeysetPageResult<TRecord> {
  readonly items: readonly TRecord[];
  readonly nextCursor: NotificationKeysetCursorInput | null;
}

export interface ListNotificationsInput {
  readonly userId: bigint;
  readonly limit: number;
  readonly cursor?: NotificationKeysetCursorInput | undefined;
  readonly unreadOnly?: boolean | undefined;
  readonly notificationType?: notification_type | undefined;
  readonly relatedType?: notification_related_type | undefined;
}

export interface CreateNotificationInput {
  readonly userId: bigint;
  readonly notificationType: notification_type;
  readonly title: string;
  readonly body: string;
  readonly relatedType?: notification_related_type | undefined;
  readonly relatedId?: bigint | undefined;
}

export interface NotificationRecord {
  readonly notification_id: bigint;
  readonly user_id: bigint;
  readonly notification_type: notification_type;
  readonly title: string;
  readonly body: string;
  readonly related_type: notification_related_type | null;
  readonly related_id: bigint | null;
  readonly created_at: Date;
  readonly read_at: Date | null;
}

export interface MarkReadResult {
  readonly record: NotificationRecord;
  readonly wasUpdated: boolean;
}
