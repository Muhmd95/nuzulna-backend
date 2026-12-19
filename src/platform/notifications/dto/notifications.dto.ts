import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  notification_related_type,
  notification_type,
} from '../../../generated/prisma/enums.js';
import {
  hasCompleteKeysetCursor,
  KEYSET_CURSOR_PAIR_ERROR,
  KeysetPageResponseSchema,
  KeysetPaginationFields,
  PositiveNumericIdSchema,
} from '../../../shared/schemas/common.schemas.js';

export const NotificationIdParamSchema = z.object({
  id: PositiveNumericIdSchema.describe('Notification ID'),
});

export class NotificationIdParamDto extends createZodDto(
  NotificationIdParamSchema,
) {}

export const ListNotificationsQuerySchema = z
  .object({
    ...KeysetPaginationFields,
    unread_only: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional()
      .describe('When true, return only unread notifications'),
    notification_type: z
      .nativeEnum(notification_type)
      .optional()
      .describe('Filter by notification event type'),
    related_type: z
      .nativeEnum(notification_related_type)
      .optional()
      .describe('Filter by related entity type'),
  })
  .refine(hasCompleteKeysetCursor, KEYSET_CURSOR_PAIR_ERROR);

export class ListNotificationsQueryDto extends createZodDto(
  ListNotificationsQuerySchema,
) {}

export const NotificationItemResponseSchema = z.object({
  notification_id: z.string().describe('Notification ID'),
  notification_type: z
    .nativeEnum(notification_type)
    .describe('Type of notification event'),
  title: z.string().describe('Short notification headline'),
  body: z.string().describe('Detailed notification message'),
  related_type: z
    .nativeEnum(notification_related_type)
    .nullable()
    .describe('Type of the related entity, or null'),
  related_id: z
    .string()
    .nullable()
    .describe('ID of the related entity as a string, or null'),
  created_at: z
    .string()
    .datetime()
    .describe('UTC timestamp when the notification was created'),
  read_at: z
    .string()
    .datetime()
    .nullable()
    .describe('UTC timestamp when the notification was read, or null'),
});

export class NotificationItemResponseDto extends createZodDto(
  NotificationItemResponseSchema,
) {}

export const ListNotificationsResponseSchema = KeysetPageResponseSchema(
  NotificationItemResponseSchema,
);

export class ListNotificationsResponseDto extends createZodDto(
  ListNotificationsResponseSchema,
) {}

export const UnreadCountResponseSchema = z.object({
  unread_count: z
    .number()
    .int()
    .nonnegative()
    .describe('Number of unread notifications for the authenticated user'),
});

export class UnreadCountResponseDto extends createZodDto(
  UnreadCountResponseSchema,
) {}

export const MarkAllReadResponseSchema = z.object({
  updated_count: z
    .number()
    .int()
    .nonnegative()
    .describe('Number of notifications newly marked as read'),
  read_at: z
    .string()
    .datetime()
    .describe('UTC timestamp applied to the newly read notifications'),
});

export class MarkAllReadResponseDto extends createZodDto(
  MarkAllReadResponseSchema,
) {}

export const RealtimeTokenRequestSchema = z.object({
  keyName: z.string().describe('Ably API key name used to sign the request'),
  ttl: z.number().int().positive().describe('Token lifetime in milliseconds'),
  timestamp: z
    .number()
    .int()
    .positive()
    .describe('Unix timestamp in milliseconds when the request was signed'),
  capability: z
    .string()
    .describe('JSON-encoded Ably channel capability grant'),
  clientId: z.string().describe('Authenticated user client identifier'),
  nonce: z.string().describe('Unique request nonce'),
  mac: z.string().describe('HMAC signature validating the token request'),
});

export const RealtimeTokenResponseSchema = z.object({
  token_request: RealtimeTokenRequestSchema.describe(
    'Signed Ably TokenRequest payload for Ably.Realtime authCallback',
  ),
  channel: z
    .string()
    .describe('Private Ably channel name scoped to the authenticated user'),
  expires_at: z
    .string()
    .datetime()
    .describe('UTC timestamp when the issued token expires'),
});

export class RealtimeTokenResponseDto extends createZodDto(
  RealtimeTokenResponseSchema,
) {}
