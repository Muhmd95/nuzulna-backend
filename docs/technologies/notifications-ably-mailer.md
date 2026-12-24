# Technology Guide: Notifications, Ably, Mailer & Scheduling

## 1. Overview

Asynchronous communication and background jobs use four libraries wired through `src/platform/` and `src/app.module.ts`:

| Package | Role | Location |
| --- | --- | --- |
| **`@nestjs/event-emitter`** | Decoupled in-process domain event bus (`EventEmitterModule.forRoot()`) | `src/platform/notifications/` |
| **`ably`** | Stateless `Ably.Rest` publishing and HMAC-signed subscribe-only `TokenRequest` minting | `src/platform/notifications/notifications-realtime.service.ts` |
| **`nodemailer`** | SMTP email delivery (OTP verification, password reset) with non-production no-op fallback | `src/platform/mailer/mailer.service.ts` |
| **`@nestjs/schedule`** | Declarative cron/interval scheduling (`ScheduleModule.forRoot()`) | `src/app.module.ts` |

---

## 2. In-App & Realtime Notifications (`src/platform/notifications/`)

1. Business modules emit typed domain events via `NotificationEventPublisher` (`NOTIFICATION_EVENTS` in `notification-events.types.ts`) — zero circular imports to `NotificationsService`.
2. `NotificationsListener` persists rows into the `notifications` PostgreSQL table (`20261219211500_notifications`).
3. `NotificationsRealtimeService` publishes via **`Ably.Rest`** (never persistent WebSocket `Ably.Realtime`, keeping it serverless-safe on Vercel) to `{ABLY_CHANNEL_PREFIX}:notifications:user:{userId}`.
4. Clients call `POST /api/v1/notifications/realtime-token` to receive a subscribe-only `TokenRequest` (`ABLY_TOKEN_TTL_SECONDS`, default `3600`).

Events emitted: `notification.created`, `notification.read`, `notifications.read_all`. See [Notifications_Endpoints.md](../endpoints/Notifications_Endpoints.md) for the full REST and event catalog.

If `ABLY_API_KEY` is unset, publishing degrades gracefully while REST endpoints and DB persistence stay active (`POST /notifications/realtime-token` returns `503 REALTIME_NOT_CONFIGURED`).

---

## 3. SMTP Mailer (`src/platform/mailer/`)

- Configured via `MAIL_HOST`, `MAIL_PORT` (default `587`), `MAIL_SECURE`, `MAIL_USER`, `MAIL_PASS`, and `MAIL_FROM`.
- Connection/greeting/socket timeouts are capped (`10s` / `10s` / `15s`).
- `env.schema.ts` requires `MAIL_HOST` in production and rejects partial `MAIL_USER`/`MAIL_PASS` pairs.
- In non-production environments without `MAIL_HOST`, `MailerService.sendMail(...)` logs at `debug` and skips delivery cleanly.
- Failures raise `DomainError.internal('EMAIL_DELIVERY_FAILED', ...)`.
