# Architecture Overview

## Shape

One NestJS modular monolith and deployment unit, nine business modules under `src/modules/`, a shared technical platform under `src/platform/`, and one PostgreSQL database (37 SQL migrations, 34 tables, 2 Prisma-mapped views, 2 admin KPI/signup SQL views, and 29 enums).

Internal cross-module calls use Nest providers and facades (`*.facade.ts`) or `public/*` contracts — never HTTP between modules and never imports from another module's `internal/*`. Repositories use `PrismaService` (`PrismaClient` backed by `@prisma/adapter-pg` and a `pg.Pool`) alongside PostgreSQL SQL functions and triggers for atomic multi-table workflows.

```text
HTTP client
  -> JwtAuthGuard (stateless Bearer JWT verify, skips @Public())
  -> AppThrottlerGuard (in-memory rate limit by user:<id> or ip:<addr>)
  -> RolesGuard (live DB role/account checks for @Roles(...))
  -> feature controller (Zod DTO validation via nestjs-zod)
  -> feature service
  -> feature repository (PrismaService / raw SQL / DB functions)
  -> PostgreSQL
  -> GlobalExceptionFilter (DomainError / Zod / Prisma -> HTTP)
```

## Module Status

| Module | Internal Slices | Route Handlers | Status |
| --- | --- | :---: | --- |
| `Platform/notifications` | `notifications` (REST + Ably realtime + event listener) | 5 | Live |
| `Identity` | `auth`, `users` | 28 | Live |
| `Admin` | `management`, `dashboard` | 24 | Live |
| `Operations` | `assignments`, `schedules` | 17 | Live |
| `Properties` | `inventory`, `listings`, `verification`, `tours` | 48 | Live |
| `Discovery` | `search`, `matching`, `posts`, `proposals` | 15 | Live |
| `Rentals` | `applications`, `contracts`, `extensions`, `viewings` | 45 | Live |
| `Reviews` | `property-reviews`, `people-reviews` | 16 | Live |
| `Communication` | `conversations`, `messages` | 0 | Scaffold |
| `Maintenance` | `requests` | 0 | Scaffold |

Plus `GET /api/v1/health` in `AppController` (**199 route handlers total**).

## Boundaries & Facades

Each business module assembles its internal Nest vertical slices (`dto/`, `*.controller.ts`, `*.service.ts`, `*.repository.ts`, `*.module.ts`, `*.types.ts`, `specs/`).

- Active facades with live methods: `IdentityFacade`, `OperationsFacade`, `PropertiesFacade`, `RentalsFacade`, `ReviewsFacade`.
- Empty scaffold facades: `CommunicationFacade`, `MaintenanceFacade`.
- No exported facade: `Discovery` (leaf consumer of `Properties`, `Rentals`, `Identity`) and `Admin` (top-level composition root).
- Technical code in `src/platform/` and `src/shared/` never imports `src/modules/`. Boundaries and DAG acyclicity are enforced by `test/architecture/module-boundaries.spec.ts` and `test/support/module-boundaries.ts`.

## Ownership

- **Platform (`src/platform/`)**:
  - `configuration` (`ConfigurationService` + Zod env schema), `database` (`PrismaService` + `@prisma/adapter-pg`), `http` (`GlobalExceptionFilter` + Swagger/OpenAPI setup), `logger` (`nestjs-pino` + trace correlation + payload sanitization), `telemetry` (OpenTelemetry `NodeSDK` + `TracingService`), `rate-limit` (`AppThrottlerGuard`), `cloudinary` (image/panorama upload & deletion), `mailer` (`nodemailer` SMTP), and `notifications` (owns `notifications` table, consumes decoupled `EventEmitter2` events, publishes via stateless `Ably.Rest`).
- **Identity** (11 tables): `users`, `profiles`, `profile_languages`, `user_credentials`, `oauth_accounts`, `user_sessions`, `verification_tokens`, `landlords`, `staff`, `moderators`, `admins`. *(`students` dropped in `0010`; `universities`, `campuses`, and `admin_permission` enum dropped in `20261220001500`.)*
- **Operations** (2 tables + view): `staff_assignments`, `assignment_events`, and `v_moderator_staff_directory`. Decoupled via `concern_code`; referenced via `assignment_id` FKs on domain request tables.
- **Properties** (10 tables): `apartments`, `apartment_photos`, `apartment_tours`, `apartment_tour_assets`, `rooms`, `amenities`, `apartment_amenities`, `verification_requests`, `apartment_verifications`, `listings`.
- **Rentals** (6 tables): `rental_applications`, `contracts`, `contract_events`, `extension_requests`, `viewing_requests`, `viewing_appointments`. (`Viewings` was merged into `Rentals` in `20261216225500_viewings_in_rentals`; `calendar_entries` and `stays` were removed from scope.)
- **Discovery** (2 tables): `housing_wanted_posts`, `accommodation_proposals`. Combines `PropertiesFacade`, `RentalsFacade`, and `IdentityFacade`.
- **Reviews** (2 tables): `property_reviews`, `person_reviews`. Eligibility checks go through `RentalsFacade`; cached ratings on `apartments.rating` and `profiles.rating_value` are synced automatically by PostgreSQL triggers (`20261217031500`).
- **Admin** (0 tables; views & SQL report functions): Uses `v_admin_staff_overview`, `v_admin_dashboard_kpis`, `v_admin_signups_by_day`, and three reporting functions (`20261217160000`), plus `Identity`, `Operations`, `Properties`, `Rentals`, `Discovery`, and `Reviews` facades.
- **Communication** (0 tables) and **Maintenance** (0 tables): Empty scaffolds left in place for potential future use.

`Properties` must not depend on `Rentals`.

## Transactions & Concurrency

Multi-step lifecycle transitions (verification assignment/decision, rental application/viewing/extension approval, contract confirmation/completion/cancellation, staff assignment events) run inside PostgreSQL transactions and atomic SQL functions using `pg_advisory_xact_lock` where availability conflicts can race (see [availability.md](../business-rules/availability.md) and [rental-lifecycle.md](../business-rules/rental-lifecycle.md)).

## Verification

- **Unit & architecture specs:** `npm test` (Vitest) and `npm run test:architecture` (AST import graph checks in `test/support/module-boundaries.ts`).
- **PostgreSQL integration tests:** `npm run test:db` (21 `test/database/*.db-spec.ts` files run inside rolled-back transactions, including `rentals-foundation.db-spec.ts`, `rentals-viewings.db-spec.ts`, `reviews-*.db-spec.ts`, `notifications.db-spec.ts`, and `admin-dashboard.db-spec.ts`).
- **HTTP E2E tests:** `npm run test:e2e` (6 `test/*.e2e-spec.ts` suites).

## References

- [Module Boundaries](module-boundaries.md)
- [Module Dependencies](module-dependencies.md)
- [ADR 0001 — Modular Monolith](decisions/0001-modular-monolith.md)
- [OpenAPI & Technologies](../technologies/README.md)
