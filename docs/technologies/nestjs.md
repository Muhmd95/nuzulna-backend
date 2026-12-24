# Technology Guide: NestJS

## 1. What is NestJS?

[NestJS](https://nestjs.com/) is a progressive Node.js framework for building structured, testable server-side applications with TypeScript and Dependency Injection (DI). In Nuzulna Backend, NestJS provides the runtime foundation of the **Modular Monolith**.

---

## 2. Module Layout in Nuzulna

`src/modules/` contains **9 business modules** (7 live, 2 empty scaffolds) plus `src/platform/notifications/`:

- **Live:** `identity`, `admin`, `operations`, `properties`, `discovery`, `rentals` (includes `viewings`), `reviews`, and `platform/notifications`.
- **Empty scaffolds:** `communication`, `maintenance`.

Module boundaries and DAG acyclicity are enforced by `npm run test:architecture` (`test/support/module-boundaries.ts`).

---

## 3. Vertical-Slice Architecture

Every business operation lives in `src/modules/<module>/internal/<feature>/` using the **Controller -> Service -> Repository** pattern:

```text
HTTP Request
     │
     ▼
[Controller]   (@Controller)  -> HTTP routing, Zod DTOs, status codes, Swagger decorators
     │
     ▼
[Service]      (@Injectable)  -> Business rules, authorization, facade calls, domain events
     │
     ▼
[Repository]   (@Injectable)  -> PrismaService / raw SQL / PostgreSQL functions & transactions
```

Cross-module communication goes strictly through `<module>.facade.ts`, `<module>.module.ts`, or `public/*` — never another module's `internal/*`.

---

## 4. Key Building Blocks Registered in `AppModule`

### Global Modules (`@Global()` / root imports)
- `ScheduleModule.forRoot()` — Cron/interval support (`@nestjs/schedule`).
- `EventEmitterModule.forRoot()` — Decoupled in-process domain events (`@nestjs/event-emitter`).
- `ConfigurationModule` — Exposes typed `ConfigurationService`.
- `DatabaseModule` — Exposes `PrismaService` (`PrismaClient` + `@prisma/adapter-pg`).
- `PlatformHttpModule` — Registers global `ZodValidationPipe` (`APP_PIPE`) and `GlobalExceptionFilter` (`APP_FILTER`).
- `RateLimitModule` — Provides `AppThrottlerGuard`.
- `TelemetryModule` — Exposes `TracingService`.
- `AppLoggerModule` — Exposes `Logger` (`nestjs-pino`).
- `NotificationsModule` — Owns `notifications` table, REST endpoints, event listener, and `Ably.Rest` publisher.
- `CloudinaryModule` — Exposes `CloudinaryService`.
- `MailerModule` — Exposes `MailerService`.

### Global Guards (`APP_GUARD` in `src/app.module.ts`)
Registered explicitly in execution order:
1. **`JwtAuthGuard`** — Stateless Bearer JWT verification (skips `@Public()`).
2. **`AppThrottlerGuard`** — Rate limiting keyed by `user:<id>` or `ip:<addr>` before any DB role lookup.
3. **`RolesGuard`** — Live PostgreSQL role/active verification for `@Roles(...)`.

### Explicit `@Inject(ClassName)` Pattern
Because the repository runs pure ESM (`NodeNext`) and Vitest, every constructor parameter uses explicit `@Inject(...)` metadata:

```typescript
@Injectable()
export class ListingsService {
  constructor(
    @Inject(ListingsRepository) private readonly repository: ListingsRepository,
    @Inject(Logger) private readonly logger: Logger,
  ) {}
}
```

### Graceful Shutdown (`src/main.ts`)
`app.enableShutdownHooks()` triggers `OnModuleDestroy` hooks (closing `PrismaService` / `pg.Pool`, clearing `AppThrottlerGuard` sweep timers, flushing logs, and shutting down OpenTelemetry).
