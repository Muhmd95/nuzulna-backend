# Nuzulna — Notifications API Reference

> **Status:** Live — matches `src/platform/notifications/notifications.controller.ts` (5 routes) and migration `20261219211500_notifications`.

## Base URL & Architecture

- Base prefix: `/api/v1/notifications`
- **Owned table:** `notifications` (in `Platform/notifications`, so business modules never import `NotificationsService` directly).
- **Auth:** All endpoints require a valid Bearer JWT (`@ApiBearerAuth('JWT-auth')`); every operation is scoped to the authenticated caller.
- **Event flow:** Business modules emit decoupled `EventEmitter2` events via `NotificationEventPublisher` -> `NotificationsListener` persists rows in PostgreSQL -> `NotificationsRealtimeService` publishes via stateless `Ably.Rest` (never persistent `Ably.Realtime`, safe on Vercel serverless).

---

## 1. Endpoints

| Method | Path | Status | Description |
| --- | --- | :---: | --- |
| `GET` | `/notifications` | 200 | List notifications for the caller. Keyset pagination on `(created_at DESC, notification_id DESC)`; optional filters: `unread_only` (`'true' \| 'false'`), `notification_type`, `related_type` |
| `GET` | `/notifications/unread-count` | 200 | Returns `{ unread_count }` for the caller |
| `POST` | `/notifications/realtime-token` | 200 | Mints a locally signed, **subscribe-only** Ably `TokenRequest` scoped to `{ABLY_CHANNEL_PREFIX}:notifications:user:{userId}`. Returns `503 REALTIME_NOT_CONFIGURED` if `ABLY_API_KEY` is unset |
| `PATCH` | `/notifications/read-all` | 200 | Marks all unread notifications for the caller as read (`{ updated_count, read_at }`) and publishes `notifications.read_all` |
| `PATCH` | `/notifications/:id/read` | 200 | Marks a single notification as read (idempotent, `404` if missing or owned by another user) and publishes `notification.read` |

---

## 2. Ably Realtime Channel & Events

- **Channel naming:** `${ABLY_CHANNEL_PREFIX}:notifications:user:${userId}` (capability grant: `['subscribe']` only).
- **Token TTL:** Configured via `ABLY_TOKEN_TTL_SECONDS` (default `3600` seconds).
- **Event names:**
  - `notification.created` — Full `NotificationItemResponseDto` payload
  - `notification.read` — `{ notification_id, read_at }`
  - `notifications.read_all` — `{ read_at, updated_count }`

If `ABLY_API_KEY` is not configured, publishing is skipped gracefully (logged once at `warn` in production or `debug` otherwise), while persistence and REST endpoints continue working normally.

---

## 3. Domain Events (`NOTIFICATION_EVENTS`)

Defined in `src/platform/notifications/notification-events.types.ts`:
- **Rentals — Applications:** `submitted`, `withdrawn`, `landlord_approved`, `refused`, `assigned`
- **Rentals — Viewings:** `requested`, `cancelled`, `landlord_approved`, `refused`, `assigned`, `scheduled`, `outcome_recorded`
- **Rentals — Contracts:** `confirmed`, `completed`, `cancelled`
- **Rentals — Extensions:** `submitted`, `withdrawn`, `landlord_approved`, `approved`, `refused`, `assigned`
- **Discovery — Proposals:** `created`, `withdrawn`
- **Properties — Verification:** `assigned`, `approved`, `rejected`
- **Reviews:** `property_received`, `person_received`
- **Operations — Assignments:** `updated`, `cancelled`, `declined`, `no_show`
