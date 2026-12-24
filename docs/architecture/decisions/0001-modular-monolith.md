# ADR 0001: Modular Monolith with Layer Boundaries

## Status

Accepted — **Amended 2026-12** *(see Current State Amendment below)*

## Original Context & Decision (Initial Scaffold)

Start as a single NestJS modular monolith backed by PostgreSQL, with strict AST-enforced module boundaries (`test/support/module-boundaries.ts`), acyclic dependencies, and explicit `*.facade.ts` / `public/*` contracts.

The original scaffold (migrations `0001`–`0010`) used raw `pg` queries with Prisma strictly as a SQL migration runner, kept `Viewings` as a standalone top-level module, omitted `Admin`, and left `notifications` and `Discovery` tables unmigrated.

## Current State Amendment (Through Migration `20261220001500`)

The modular monolith decision and strict boundary enforcement remain in force, with the following implemented evolutions:

1. **Database access:** Repositories now use `PrismaService` (`PrismaClient` with `@prisma/adapter-pg` over `pg.Pool`) in `src/platform/database/prisma.service.ts`, alongside hand-written PostgreSQL SQL migrations, functions, views, and triggers (37 migrations, 34 tables).
2. **Module consolidation:** `Viewings` was merged into `src/modules/rentals/internal/viewings/` (`20261216225500_viewings_in_rentals`).
3. **Top-level `Admin` module:** Added `src/modules/admin/` (`management` and `dashboard`) as the top of the dependency DAG (`identity`, `operations`, `properties`, `rentals`, `discovery`, `reviews`).
4. **Live feature modules:** `Identity`, `Admin`, `Operations`, `Properties` (including `tours`), `Discovery` (`posts`, `proposals`, `search`, `matching`), `Rentals` (`applications`, `contracts`, `extensions`, `viewings`), `Reviews`, and `Platform/notifications` (persisted `notifications` table + `EventEmitter2` + stateless `Ably.Rest`) are all live (**199 route handlers**). Only `Communication` and `Maintenance` remain empty scaffolds.
5. **Dropped legacy tables:** `students` (`0010`), `reviews` superclass (`0009`), `universities`, `campuses`, and `admin_permission` enum (`20261220001500`).
6. **Global guard pipeline (`AppModule`):** `JwtAuthGuard` -> `AppThrottlerGuard` -> `RolesGuard`, plus `GlobalExceptionFilter`.

## Consequences

- Cross-module collaboration stays in-process via facades and `public/*` contracts, verified on every run of `npm run test:architecture`.
- Domain side effects (in-app notifications and realtime publishing) stay decoupled via `EventEmitter2` without introducing cycles.
- Multi-step booking/verification/review invariants live directly in PostgreSQL constraints, triggers, and atomic SQL functions tested via `npm run test:db`.
