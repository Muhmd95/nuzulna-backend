# Nuzulna Backend

NestJS modular monolith for the Nuzulna apartment rental learning project.

## Current state

The runnable foundation contains six business modules, 20 internal modules,
environment validation, and an HTTP health endpoint. Each internal module has a
controller, service, and repository wired through Nest dependency injection.
Business operations, authentication, and persistence are not implemented.
Empty controllers expose no business endpoints.

**Selected:** TypeScript, NestJS, PostgreSQL, modular monolith.
**Database access:** raw SQL through `pg`; Prisma is used only as the SQL migration runner.
**Pending:** authentication strategy, frontend stack.
Communication and notifications are deferred from the initial scope.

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
| npm run db:seed | Re-insert the deleted-user sentinel |
| npm run check | Run the complete local verification sequence |

Vitest and Oxlint came with the official Nest starter used for this repository.
No deployment provider or ORM layer has been added: repositories use raw SQL.

## Database

Migrations are hand-written PostgreSQL in
[`prisma/migrations`](prisma/migrations/README.md). The Prisma schema defines no
models; `prisma migrate deploy` only executes the SQL files in dependency order.

```powershell
npm run db:deploy
npm run db:seed
npm run test:db
```

`DATABASE_URL` in `.env` must be the direct (non-pooled) Neon connection string
for migrations. Integration tests run every case inside a transaction that is
rolled back, so they do not persist rows in a shared development database.

## Business modules

| Module | Internal modules |
| --- | --- |
| Identity | accounts, authentication, profiles, authorization, roles |
| Properties | inventory, listings, verification, applications |
| Discovery | search, matching |
| Viewings | requests, scheduling |
| Rentals | applications, contracts, availability, stays, extensions |
| Reviews | property-reviews, people-reviews |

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
2. Read [module boundaries](docs/architecture/module-boundaries.md) and
   [contribution instructions](CONTRIBUTING.md), including
   [Git commit conventions](COMMIT_CONVENTIONS.md).
3. Agree the remaining policies in the business-rule documents.
4. Apply the SQL migrations and run the database integration tests.
5. Implement one database-backed feature, with validation and permissions, through
   controller, service, and repository.

The parent folder's Nuzulna_Learning_and_Implementation_Plan.md is the team delivery
plan outside this standalone repository. Architecture decisions that must travel
with source code are recorded under docs/.
