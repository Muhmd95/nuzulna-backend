# Technology Guide: Zod & nestjs-zod

## 1. What is Zod?

[Zod](https://zod.dev/) is the repository's single validation and schema library. Combined with `nestjs-zod` (`createZodDto`), every schema serves as both runtime validator and TypeScript static type (`z.infer<typeof schema>`) without relying on `class-validator` or `reflect-metadata`.

---

## 2. Three Layers in Nuzulna

### Layer A: Environment Configuration (`src/platform/configuration/env.schema.ts`)
Validates all startup environment variables via `validateEnv()` and fails fast before opening any port. Groups include:
- **Runtime & HTTP:** `NODE_ENV`, `PORT`, `HOST`, `FRONTEND_URL`, `TRUST_PROXY`, `LOG_LEVEL`
- **Database & Pool:** `DATABASE_URL`, `DB_POOL_MAX`, `DB_POOL_IDLE_TIMEOUT_MS`, `DB_POOL_CONNECTION_TIMEOUT_MS`
- **Auth, OAuth & Cron:** `JWT_SECRET`, `JWT_ACCESS_TTL_MINUTES`, `SESSION_TTL_DAYS`, `VERIFICATION_OTP_TTL_MINUTES`, `LOGIN_MAX_FAILED_ATTEMPTS`, `LOGIN_LOCK_MINUTES`, `GOOGLE_CLIENT_IDS`, `OAUTH_TICKET_SECRET`, `OAUTH_TICKET_TTL_MINUTES`, `PENDING_ACCOUNT_TTL_DAYS`, `CRON_SECRET`
- **Cloudinary & Uploads:** `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_BASE_FOLDER`, `UPLOAD_MAX_FILE_SIZE_MB`
- **SMTP Mailer:** `MAIL_HOST`, `MAIL_PORT`, `MAIL_SECURE`, `MAIL_USER`, `MAIL_PASS`, `MAIL_FROM`
- **Ably Realtime:** `ABLY_API_KEY`, `ABLY_CHANNEL_PREFIX`, `ABLY_TOKEN_TTL_SECONDS`
- **Rate Limiting:** `RATE_LIMIT_ENABLED`, `RATE_LIMIT_TTL_SECONDS`, `RATE_LIMIT_LIMIT`, `RATE_LIMIT_SHORT_TTL_SECONDS`, `RATE_LIMIT_SHORT_LIMIT`
- **Telemetry:** `OTEL_SERVICE_NAME`, `OTEL_EXPORTER_OTLP_ENDPOINT`

`superRefine` enforces production-only guards (non-default `JWT_SECRET` / `OAUTH_TICKET_SECRET`, distinct secrets, required `MAIL_HOST`) and rejects partially configured Cloudinary or SMTP credentials.

### Layer B: Global Validation Pipe (`src/platform/http/pipes/zod-validation.pipe.ts`)
Registered globally via `APP_PIPE` in `PlatformHttpModule`. All incoming bodies, query params, and path params typed with `createZodDto(...)` are automatically validated, transformed, and rejected with `400 Bad Request` on failure.

### Layer C: Shared Primitives (`src/shared/schemas/common.schemas.ts`)
All list endpoints use **keyset pagination** — never `LIMIT/OFFSET`:
- `PositiveNumericIdSchema` — Validates positive BigInt ID strings (`/^[1-9]\d*$/`).
- `UuidSchema` — RFC 4122 UUID validator (e.g. for `session_id`).
- `KeysetLimitSchema` — Coerced integer limit (`1`–`50`, default `20`).
- `KeysetPaginationFields` / `KeysetPaginationQuerySchema` — Paired `after_created_at` + `after_id` + `limit` (enforced via `hasCompleteKeysetCursor` / `KEYSET_CURSOR_PAIR_ERROR`).
- `createKeysetTimestampField(fieldName)` & `hasCompleteCursorPair` — Custom cursor timestamp helpers (e.g. `after_published_at`, `after_event_time`).
- `KeysetCursorSchema`, `createKeysetPageResponseSchema(...)`, `KeysetPageResponseSchema(...)` — Standard `{ items, next_cursor, has_more }` response envelopes.
- `toKeysetPage(rows, limit, extractCursor)` — Slices `limit + 1` rows into `{ items, nextCursor, hasMore }`.

---

## 3. Writing DTOs (Wire Convention: `snake_case`)

```typescript
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { PositiveNumericIdSchema } from '../../../../shared/schemas/common.schemas.js';

export const CreateItemSchema = z.object({
  apartment_id: PositiveNumericIdSchema,
  title: z.string().trim().min(5).max(120),
  monthly_rent: z.coerce.number().nonnegative(),
});

export class CreateItemDto extends createZodDto(CreateItemSchema) {}
```
