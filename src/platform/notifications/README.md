# Platform Notifications

Technical infrastructure module responsible for in-app PostgreSQL notifications, read receipts, decoupled domain event consumption, and Vercel-safe real-time delivery via **Ably**.

## REST Endpoints

All endpoints require a valid Bearer JWT and are scoped strictly to the authenticated caller:

- `GET /api/v1/notifications` — List notifications with keyset pagination (`after_created_at`, `after_id`, `limit` 1–50) and optional filters (`unread_only`, `notification_type`, `related_type`).
- `GET /api/v1/notifications/unread-count` — Return `{ unread_count }`.
- `POST /api/v1/notifications/realtime-token` — Mint a locally signed, subscribe-only Ably `TokenRequest` (`{ token_request, channel, expires_at }`). Returns `503` when `ABLY_API_KEY` is not configured.
- `PATCH /api/v1/notifications/read-all` — Mark all unread notifications as read (`{ updated_count, read_at }`).
- `PATCH /api/v1/notifications/:id/read` — Mark one notification as read (idempotent; preserves the original `read_at`).

## Database Table

Migrated in `20261219211500_notifications` (strict ER columns, no `metadata` JSONB):

- `notifications`: `notification_id`, `user_id` (`ON DELETE CASCADE`), `notification_type` (enum), `title`, `body`, `related_type` (nullable enum), `related_id` (nullable `BIGINT`), `created_at`, `read_at`.
- Constraints: non-empty `title`/`body`, paired `(related_type, related_id)`, positive `related_id`.
- Indexes: `idx_notifications_user_created`, partial `idx_notifications_user_unread`, `idx_notifications_user_type_created`.

## Event Bus & Publishing

- Business modules inject the globally exported `NotificationEventPublisher` and call `await this.notificationEvents.publish(NOTIFICATION_EVENTS.<EVENT>, payload)` after database writes commit.
- Publishing is awaited and fault-isolated (`try/catch` + `nestjs-pino` error log) so business mutations never fail because of notification persistence or broker delivery.
- `NotificationsListener` consumes all events via `@OnEvent(...)` with zero imports from `src/modules/`.

## Ably Realtime Integration (Vercel Serverless)

- Uses stateless `Ably.Rest` (never persistent `Ably.Realtime` sockets on the backend).
- Channel naming: `<ABLY_CHANNEL_PREFIX>:notifications:user:<userId>` (default prefix: `nuzulna`).
- Events published on user channels:
  - `notification.created` — persisted notification item payload.
  - `notification.read` — `{ notification_id, read_at }` for multi-tab read sync.
  - `notifications.read_all` — `{ read_at, updated_count }` for multi-tab badge clear.
- Token Auth: `POST /api/v1/notifications/realtime-token` signs an HMAC `TokenRequest` with `clientId: userId` and `capability: { [channel]: ['subscribe'] }`.
- Graceful fallback: `ABLY_API_KEY` is optional even in production. If unset, notifications persist normally in PostgreSQL and are served via REST while realtime publishing is skipped.
