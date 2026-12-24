# Technologies & Core Stack Documentation

This directory provides guides for each technology and platform component used in **Nuzulna Backend** — explaining **what** it is, **why** it was chosen, **how** it is configured in this repository, and **where** it lives.

---

## Technology Index

| Technology / Tool | Category | Repository Location | Documentation Link |
|---|---|---|---|
| **NestJS** | Framework & Modular Monolith Runtime | `src/app.module.ts`, `src/modules/`, `src/platform/` | [NestJS Architecture Guide](./nestjs.md) |
| **TypeScript & NodeNext ESM** | Language & Module System | `tsconfig.json`, `package.json` | [TypeScript & Pure ESM Guide](./typescript-esm.md) |
| **Prisma 7 & PostgreSQL (`pg`)** | Database, SQL Migrations, Triggers & Functions | `src/platform/database/`, `prisma/migrations/`, `prisma/schema.prisma` | [Prisma & PostgreSQL Guide](./prisma-and-postgresql.md) |
| **Zod & nestjs-zod** | Schema & Validation | `src/platform/configuration/`, `src/shared/schemas/`, `src/platform/http/pipes/` | [Zod Guide](./zod.md) |
| **JWT, Argon2 & Google OAuth** | Authentication, Sessions & RBAC | `src/modules/identity/internal/auth/`, `src/app.module.ts` | [Auth & OAuth Guide](./auth-and-oauth.md) |
| **Rate Limiting (`AppThrottlerGuard`)** | Request Protection | `src/platform/rate-limit/` | [Rate Limiting Guide](./rate-limiting.md) |
| **Notifications, Ably, Mailer & Scheduling** | Events, Realtime, Email & Cron | `src/platform/notifications/`, `src/platform/mailer/`, `src/app.module.ts` | [Notifications, Ably & Mailer Guide](./notifications-ably-mailer.md) |
| **Cloudinary & Multer** | Image & 360° Panorama Upload (WebP) | `src/platform/cloudinary/`, `src/platform/configuration/` | [Cloudinary Guide](./cloudinary.md) |
| **OpenAPI & Swagger UI** | API Explorer & Contract Export | `src/platform/http/openapi/`, `src/generate-openapi.ts` | [Swagger & OpenAPI Guide](./swagger-openapi.md) |
| **OpenTelemetry (OTel)** | Observability & Tracing | `src/platform/telemetry/`, `src/main.ts` | [OpenTelemetry Guide](./open-telemetry.md) |
| **Pino & nestjs-pino** | Structured Logging | `src/platform/logger/`, `src/main.ts` | [Pino Logging Guide](./pino-logging.md) |
| **Vitest & Oxlint** | Testing & Quality Tooling | `vitest.config*.ts`, `.oxlintrc.json`, `test/` | [Vitest & Oxlint Guide](./vitest-and-oxlint.md) |

---

## Request Pipeline: How They Work Together

```text
HTTP Request
     │
     ▼
[OpenTelemetry NodeSDK] (src/main.ts — skipped on test/Vercel without endpoint)
  │  Generates W3C traceId & spanId
  │
  ▼
[Pino Logger (pino-http)] (AppLoggerModule)
  │  Assigns/propagates x-request-id, attaches traceId/spanId/userId/role
  │  Sanitizes and redacts sensitive fields (sanitizeLogPayload + redact.paths)
  │
  ▼
[1. JwtAuthGuard] (APP_GUARD — stateless Bearer JWT verify, skips @Public())
  │
  ▼
[2. AppThrottlerGuard] (APP_GUARD — in-memory short/default windows by user:<id> or ip:<addr>)
  │
  ▼
[3. RolesGuard] (APP_GUARD — live DB role/active checks for @Roles(...))
  │
  ▼
[ZodValidationPipe] (APP_PIPE — validates DTOs, coerces params/query, fails with 400)
  │
  ▼
[Multer Interceptor] (Optional on upload routes — memory buffer, size/MIME limits)
  │
  ▼
[Controller -> Service -> Repository] (src/modules/* & src/platform/notifications/)
  │  PrismaService (PrismaClient + @prisma/adapter-pg + pg.Pool)
  │  Atomic PostgreSQL functions & triggers
  │  CloudinaryService / MailerService / NotificationEventPublisher (EventEmitter2 -> Ably.Rest)
  │
  ▼
[GlobalExceptionFilter] (APP_FILTER — DomainError / Zod / Prisma -> structured HTTP response)
  │
  ▼
HTTP Response (with x-request-id & X-RateLimit-* headers)
```
