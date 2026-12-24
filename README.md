# Nuzulna Backend

NestJS modular monolith for the Nuzulna apartment rental platform.

## Current state

The NestJS modular monolith exposes **199 route handlers** across **7 live business modules**, `Platform/notifications`, and `GET /api/v1/health` (37 SQL migrations, 34 tables, 2 Prisma-mapped views, 2 SQL dashboard views, and 29 enums):

- **Live modules:**
  - `Identity` (28 routes) — email/password auth, Google OAuth, sessions, profiles, landlord self-service, internal cron
  - `Admin` (24 routes) — user/staff/moderator/admin management, catalog amenities, KPI dashboard & statistical reports
  - `Operations` (17 routes) — moderator dispatch, staff assignments & events, directory & schedules
  - `Properties` (48 routes) — apartments, rooms, photos, amenities, verification requests, listings, and 360° virtual tours
  - `Discovery` (15 routes) — public listing search, housemate matching, housing-wanted posts & proposals
  - `Rentals` (45 routes) — applications, viewings, contracts (with advisory-lock availability), and extensions
  - `Reviews` (16 routes) — property reviews & overlapping-stay person reviews with trigger-synced ratings
  - `Platform/notifications` (5 routes) — in-app notifications & stateless `Ably.Rest` realtime token minting
- **Remaining empty scaffolds (0 handlers):** `Communication` (`conversations`, `messages`) and `Maintenance` (`requests`).
- **Database stack:** TypeScript (ESM), NestJS, PostgreSQL, Prisma 7 (`@prisma/adapter-pg` over `pg.Pool`), hand-written SQL migrations (`20261123000001`–`20261220001500`), triggers, views, and atomic lifecycle functions.

### API & Documentation Reference

| Doc | Scope |
| :--- | :--- |
| [Identity_Endpoints.md](docs/endpoints/Identity_Endpoints.md) | Registration, OTP, login, Google OAuth, sessions, profiles & cron (28 routes) |
| [Admin_Endpoints.md](docs/endpoints/Admin_Endpoints.md) | Super-admin users, staff, moderators, admins, amenities, KPIs & reports (24 routes) |
| [Operations_Design.md](docs/endpoints/Operations_Design.md) | Staff assignments, events, dashboards, directory & schedules (17 routes) |
| [Properties_Endpoints.md](docs/endpoints/Properties_Endpoints.md) | Inventory, verification, listings & 360° virtual tours (48 routes) |
| [Properties_Verification_Flow.md](docs/endpoints/Properties_Verification_Flow.md) | Deep dive on verification dispatch & decision transactions |
| [Discovery_Endpoints.md](docs/endpoints/Discovery_Endpoints.md) | Public search, housemate matching, posts & proposals (15 routes) |
| [Rentals_Endpoints.md](docs/endpoints/Rentals_Endpoints.md) | Applications, viewings, contracts & extensions (45 routes) |
| [Reviews_Endpoints.md](docs/endpoints/Reviews_Endpoints.md) | Property & person reviews with completed-contract eligibility (16 routes) |
| [Notifications_Endpoints.md](docs/endpoints/Notifications_Endpoints.md) | In-app notifications & Ably realtime events (5 routes) |
| [docs/technologies/](docs/technologies/README.md) | Stack guides (NestJS, Prisma/PostgreSQL, Zod, Auth/OAuth, Rate Limiting, Ably/Mailer, Cloudinary, OTel, Pino, Swagger, Vitest/Oxlint) |
| [docs/openapi.yml](docs/openapi.yml) | Authoritative OpenAPI 3.0 contract (Swagger UI at `/api/docs` in non-production) |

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

The server loads `.env` at startup; existing environment variables take precedence.
The default address is `127.0.0.1:3000`. Change `HOST` and `PORT` when necessary.

```powershell
Invoke-RestMethod http://127.0.0.1:3000/api/v1/health
```

Expected response:

```json
{ "name": "nuzulna-backend", "status": "ok" }
```

This is a liveness check, not database readiness. No database connection is opened.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run start:dev` | Start Nest with file watching |
| `npm run build` | Compile the production application |
| `npm run start:prod` | Run the compiled application after building |
| `npm run typecheck` | Type-check application and tests |
| `npm run lint` | Run type-aware Oxlint checks |
| `npm run format` | Format source, tests, and configuration |
| `npm run format:check` | Check formatting without modifying files |
| `npm test` | Run unit and architecture tests with Vitest |
| `npm run test:architecture` | Check module boundaries and dependency directions |
| `npm run test:e2e` | Boot all modules and exercise HTTP E2E suites |
| `npm run test:db` | Apply SQL migrations, then run PostgreSQL integration tests |
| `npm run db:generate` | Regenerate Prisma Client into `src/generated/prisma/` |
| `npm run db:deploy` | Apply pending SQL migrations to `DATABASE_URL` |
| `npm run db:status` | Show applied and pending migrations |
| `npm run db:seed` | Re-insert the legacy deleted-user sentinel (`users.user_id = -1`) |
| `npm run check` | Run `typecheck`, `lint`, `format:check`, `test`, `test:e2e`, and `build` |

The `Deploy OpenAPI to GitHub Pages` workflow (manually triggered via
`workflow_dispatch`) regenerates the OpenAPI contract and publishes both the
Swagger UI and interactive architecture diagrams from
`.archify/nuzulna-backend/`:

- OpenAPI contract: `https://muhmd95.github.io/nuzulna-backend/openapi.yml`
- Swagger UI: `https://muhmd95.github.io/nuzulna-backend/`
- Architecture diagrams: `https://muhmd95.github.io/nuzulna-backend/diagrams/`

## Database

Migrations are hand-written PostgreSQL in
[`prisma/migrations`](prisma/migrations/README.md).
Application repositories use `PrismaService` (`PrismaClient` with `@prisma/adapter-pg`
over `pg.Pool`) alongside PostgreSQL triggers, views, and atomic lifecycle functions.

```powershell
npm run db:deploy
npm run test:db
```

`DATABASE_URL` in `.env` must be the direct (non-pooled) Neon connection string
for migrations. Integration tests run every case inside a transaction that is
rolled back, so they do not persist rows in a shared development database.

## Business modules

| Module | Internal slices | PostgreSQL tables / views | Status |
| --- | --- | --- | --- |
| Identity | `auth`, `users` | `users`, `profiles`, `profile_languages`, `user_credentials`, `oauth_accounts`, `user_sessions`, `verification_tokens`, `landlords`, `staff`, `moderators`, `admins` | Live |
| Admin | `management`, `dashboard` | Uses facades + `v_admin_staff_overview`, `v_admin_dashboard_kpis`, `v_admin_signups_by_day`, and 3 report functions | Live |
| Operations | `assignments`, `schedules` | `staff_assignments`, `assignment_events`, `v_moderator_staff_directory` | Live |
| Properties | `inventory`, `listings`, `verification`, `tours` | `apartments`, `apartment_photos`, `apartment_tours`, `apartment_tour_assets`, `rooms`, `amenities`, `apartment_amenities`, `verification_requests`, `apartment_verifications`, `listings` | Live |
| Discovery | `search`, `matching`, `posts`, `proposals` | `housing_wanted_posts`, `accommodation_proposals` | Live |
| Rentals | `applications`, `contracts`, `extensions`, `viewings` | `rental_applications`, `contracts`, `contract_events`, `extension_requests`, `viewing_requests`, `viewing_appointments` | Live |
| Reviews | `property-reviews`, `people-reviews` | `property_reviews`, `person_reviews` | Live |
| Platform/notifications | `notifications` | `notifications` *(+ `EventEmitter2` + stateless `Ably.Rest`)* | Live |
| Communication | `conversations`, `messages` | *None (empty scaffold)* | Scaffold |
| Maintenance | `requests` | *None (empty scaffold)* | Scaffold |

Inside each vertical slice under `src/modules/<module>/internal/<feature>/`:

```text
<feature>/
├── dto/
├── <feature>.controller.ts
├── <feature>.service.ts
├── <feature>.repository.ts
├── <feature>.module.ts
├── <feature>.types.ts
└── specs/
```

## Start here

1. Read [architecture overview](docs/architecture/overview.md).
2. Read [module boundaries](docs/architecture/module-boundaries.md),
   [module dependencies](docs/architecture/module-dependencies.md), and
   [contribution instructions](CONTRIBUTING.md).
3. Review enforced domain rules under `docs/business-rules/` ([availability](docs/business-rules/availability.md), [permissions](docs/business-rules/permissions.md), [rental-lifecycle](docs/business-rules/rental-lifecycle.md), [review-eligibility](docs/business-rules/review-eligibility.md)).
4. Explore the stack guides in [docs/technologies/](docs/technologies/README.md).
