# Nuzulna Backend

NestJS modular monolith for the Nuzulna apartment rental learning project.

## Current state


The NestJS modular monolith exposes **118 route handlers across 87 paths** in [docs/openapi.yml](docs/openapi.yml) across `Identity`, `Admin`, `Operations`, `Properties`, and `Discovery`.

- **Live modules:** `Identity` (`/auth/*`, `/me/sessions*`, `/me/profile*`, `/users/:userId/profile`, `/me/landlord`), `Admin` (`/admin/users*`, `/admin/staff*`, `/admin/moderators*`, `/admin/admins*`, `/admin/amenities*`), `Operations` (`/operations/*`), `Properties` (`/apartments*`, `/me/apartments`, `/amenities*`, `/listings*`, `/me/listings`, `/moderation/listings`, `/verification-requests*`, `/moderation/verification-requests*`, `/staff/verification-requests*`), and `Discovery` (`/discovery/search`, `/discovery/matching`, `/discovery/posts*`, `/discovery/proposals*`).
- **Remaining empty scaffolds (0 handlers):** `Rentals`, `Viewings`, `Reviews`, `Communication`, `Maintenance`, and `Platform/notifications`.
- **Database stack:** TypeScript, NestJS, PostgreSQL (`pg`), Prisma Client + SQL migrations (`0001`–`20261212224500`).

### Frontend Integration Guides

| Guide | Scope |
| :--- | :--- |
| [Frontend_Auth_Guide.md](docs/endpoints/Frontend_Auth_Guide.md) | Registration, OTP verification, login, password reset, token refresh, sessions, and `/me/profile*` |
| [Frontend_Operations_Guide.md](docs/endpoints/Frontend_Operations_Guide.md) | Moderator Portal, Staff Directory & Schedules, Staff Work Queue |
| [Frontend_Properties_Inventory_Guide.md](docs/endpoints/Frontend_Properties_Inventory_Guide.md) | Landlord Apartments, Rooms, Photos, Amenities & Platform Directory |
| [Frontend_Properties_Verification_Listings_Guide.md](docs/endpoints/Frontend_Properties_Verification_Listings_Guide.md) | Apartment Verification Requests, Dispatch, Decisions & Listings Lifecycle |
| [Frontend_Discovery_Guide.md](docs/endpoints/Frontend_Discovery_Guide.md) | Public Listing Search, Housemate Matching, Housing-Wanted Posts & Proposals |
| [Frontend_Admin_Guide.md](docs/endpoints/Frontend_Admin_Guide.md) | Super-Admin Users, Staff HR, Moderators, Admins & Amenities Catalog |
| [openapi.yml](docs/openapi.yml) | Authoritative OpenAPI 3.0 contract (Swagger UI at `/api/docs` in non-production) |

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

The `Deploy OpenAPI to GitHub Pages` workflow (manually triggered via
`workflow_dispatch`) regenerates the OpenAPI contract and publishes both the
Swagger UI and interactive architecture diagrams from
`.archify/nuzulna-backend/`:

- OpenAPI contract: `https://muhmd95.github.io/nuzulna-backend/openapi.yml`
- Swagger UI: `https://muhmd95.github.io/nuzulna-backend/`
- Architecture diagrams: `https://muhmd95.github.io/nuzulna-backend/diagrams/`

Vitest and Oxlint came with the official Nest starter used for this repository.
No ORM layer has been added: repositories use raw SQL via `pg`.

## Database

Migrations are hand-written PostgreSQL in
[`prisma/migrations`](prisma/migrations/README.md).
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

| Module | Internal modules | Current PostgreSQL tables / views | Status |
| --- | --- | --- | --- |
| Identity | auth, users | `users`, `profiles`, `profile_languages`, `user_credentials`, `oauth_accounts`, `user_sessions`, `verification_tokens`, `universities`, `campuses`, `landlords`, `staff`, `moderators`, `admins` | Live |
| Admin | management | Uses Identity & Properties via facades (`v_admin_staff_overview`) | Live |
| Operations | assignments, schedules | `staff_assignments`, `assignment_events`, `v_moderator_staff_directory` | Live |
| Properties | inventory, listings, verification | `apartments`, `apartment_photos`, `rooms`, `amenities`, `apartment_amenities`, `verification_requests`, `apartment_verifications`, `listings` *(planned in ERD: `NEAR`)* | Live |
| Discovery | search, matching, posts, proposals | `housing_wanted_posts`, `accommodation_proposals` *(plus `PropertiesFacade` & `IdentityFacade`)* | Live |
| Rentals | applications, contracts, availability, stays, extensions, landlord-intake | `rental_applications`, `contracts`, `contract_events`, `extension_requests` *(schema migrated; handlers pending)* | Scaffold |
| Viewings | requests, scheduling | `viewing_requests`, `viewing_appointments` *(schema migrated; handlers pending)* | Scaffold |
| Reviews | property-reviews, people-reviews | `property_reviews`, `person_reviews` *(schema migrated; handlers pending)* | Scaffold |
| Communication | conversations, messages | *None (empty scaffold; deferred)* | Scaffold |
| Maintenance | requests | *None (empty scaffold; deferred)* | Scaffold |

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
