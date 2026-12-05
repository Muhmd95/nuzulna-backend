# Nuzulna Backend

NestJS modular monolith for the Nuzulna apartment rental learning project.

## Current state

The runnable foundation contains nine business modules, internal sub-modules,
the technical platform (including `platform/notifications`), environment validation,
and an HTTP health endpoint. Each internal module has a controller, service, and
repository wired through Nest dependency injection.
Business operations, authentication, and persistence are not implemented yet.
Empty controllers expose no business endpoints.

**Selected:** TypeScript, NestJS, PostgreSQL (`pg`), modular monolith; Prisma is used only as the SQL migration runner.
**Active database schema (`0001`–`0010`):** 31 tables across six modules (`Identity`, `Operations`, `Properties`, `Rentals`, `Viewings`, `Reviews`).
**Planned in ERD (no tables migrated yet):** `Discovery` (`HOUSE_WANTING_POST`, `PROPOSAL`), `Platform/notifications` (`NOTIFICATION`), and `Properties` campus proximity (`NEAR`).
**Deferred / empty scaffolds (removed from current ERD):** `Communication` and `Maintenance`.

## Requirements and setup

- Node.js 24.x, version 24.15 or newer. Initially verified with 24.18.0.
- npm 11.x.
- PostgreSQL (or a Neon Postgres branch) is required for migrations and database tests.

From this repository in PowerShell:

```powershell
npm ci
Copy-Item .env.example .env
npm run start:dev
```

The server loads .env at startup; existing environment variables take precedence.
The default address is 127.0.0.1:3000. Change HOST and PORT when necessary.

```powershell
Invoke-RestMethod http://127.0.0.1:3000/api/v1/health
```

Expected response:

```json
{ "name": "nuzulna-backend", "status": "ok" }
```

This is a liveness check, not database readiness. No database connection is opened.
Unimplemented business endpoints return HTTP 404.

## Commands

| Command | Purpose |
| --- | --- |
| npm run start:dev | Start Nest with file watching |
| npm run build | Compile the production application |
| npm run start:prod | Run the compiled application after building |
| npm run typecheck | Type-check application and tests |
| npm run lint | Run the starter's type-aware Oxlint checks |
| npm run format | Format source, tests, and configuration |
| npm run format:check | Check formatting without modifying files |
| npm test | Run unit and architecture tests with Vitest |
| npm run test:architecture | Check module boundaries and dependency directions |
| npm run test:e2e | Boot all modules and exercise the HTTP boundary |
| npm run test:db | Apply SQL migrations, then run PostgreSQL integration tests |
| npm run db:deploy | Apply pending SQL migrations to `DATABASE_URL` |
| npm run db:status | Show applied and pending migrations |
| npm run db:seed | Re-insert the legacy deleted-user sentinel (`users.user_id = -1`) |
| npm run check | Run the complete local verification sequence |

The `Deploy OpenAPI to GitHub Pages` workflow regenerates and publishes the
OpenAPI contract whenever `trunk` changes. After the first successful deployment,
the frontend can fetch the current contract from:

`https://muhmd95.github.io/nuzulna-backend/openapi.yml`

Vitest and Oxlint came with the official Nest starter used for this repository.
No ORM layer has been added: repositories use raw SQL via `pg`.

## Database

Migrations are hand-written PostgreSQL in
[`prisma/migrations`](prisma/migrations/README.md) (mirrored in [`docs/database/ddl`](docs/database/ddl/)).
The Prisma schema defines no models; `prisma migrate deploy` only executes the
SQL files in dependency order.

```powershell
npm run db:deploy
npm run test:db
```

`DATABASE_URL` in `.env` must be the direct (non-pooled) Neon connection string
for migrations. Integration tests run every case inside a transaction that is
rolled back, so they do not persist rows in a shared development database.

## Business modules

| Module | Internal modules | Current PostgreSQL tables |
| --- | --- | --- |
| Identity | auth, users, admin | `users`, `profiles`, `profile_languages`, `user_credentials`, `oauth_accounts`, `user_sessions`, `verification_tokens`, `universities`, `campuses`, `landlords`, `staff`, `moderators`, `admins` |
| Operations | assignments, schedules | `staff_assignments`, `assignment_events` |
| Properties | inventory, listings, verification | `apartments`, `apartment_photos`, `rooms`, `amenities`, `apartment_amenities`, `verification_requests`, `apartment_verifications`, `listings` *(planned in ERD: `NEAR`)* |
| Rentals | applications, contracts, availability, stays, extensions, landlord-intake | `rental_applications`, `contracts`, `contract_events`, `extension_requests` *(availability & overlaps query `contracts` directly)* |
| Viewings | requests, scheduling | `viewing_requests`, `viewing_appointments` |
| Reviews | property-reviews, people-reviews | `property_reviews`, `person_reviews` |
| Discovery | search, matching, posts, proposals | *None yet* *(planned in ERD: `HOUSE_WANTING_POST`, `PROPOSAL`)* |
| Communication | conversations, messages | *None (empty scaffold; deferred)* |
| Maintenance | requests | *None (empty scaffold; deferred)* |

Inside each internal module:

```text
applications/
├── rental-applications.module.ts
├── rental-applications.controller.ts
├── rental-applications.service.ts
├── rental-applications.repository.ts
├── dto/
├── domain/
├── ports/
└── README.md
```

The primary organization is **controller → service → repository**. Empty supporting
directories are optional extension points; add abstractions when a real operation needs them.
Database queries belong directly in each repository; there is no separate persistence folder.

## Start here

1. Read [architecture overview](docs/architecture/overview.md).
2. Read [module boundaries](docs/architecture/module-boundaries.md),
   [module dependencies](docs/architecture/module-dependencies.md), and
   [contribution instructions](CONTRIBUTING.md).
3. Agree the remaining policies in the business-rule documents under `docs/business-rules/`.
4. Apply the SQL migrations and run the database integration tests.
5. Implement one database-backed feature, with validation and permissions, through
   controller, service, and repository.

Architecture decisions that must travel with source code are recorded under `docs/`.
