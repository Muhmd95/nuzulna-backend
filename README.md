<div align="center">

# Nuzulna Backend

**Modular-monolith NestJS & PostgreSQL backend powering the Nuzulna apartment rental platform.**

[![Node.js](https://img.shields.io/badge/Node.js-24.15%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0%20ESM-3178C6?logo=typescript&logoColor=white)](docs/technologies/typescript-esm.md)
[![NestJS](https://img.shields.io/badge/NestJS-12-E0234E?logo=nestjs&logoColor=white)](docs/technologies/nestjs.md)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Prisma%207-4169E1?logo=postgresql&logoColor=white)](docs/technologies/prisma-and-postgresql.md)
[![Vitest](https://img.shields.io/badge/Tested%20with-Vitest%20%2B%20Oxlint-6E9F18?logo=vitest&logoColor=white)](docs/technologies/vitest-and-oxlint.md)

[Interactive Architecture](https://muhmd95.github.io/nuzulna-backend/) ·
[Swagger API Docs](https://muhmd95.github.io/nuzulna-backend/api/) ·
[OpenAPI Spec](https://muhmd95.github.io/nuzulna-backend/openapi.yml) ·
[Database Schema](#database-schema--erd) ·
[API Reference](#api--documentation-index)

</div>

---

## At a Glance

| Metric | Value |
| :--- | :--- |
| **HTTP Endpoints** | **199** live route handlers across 7 business modules, `Platform/notifications`, and `/api/v1/health` |
| **Architecture** | Vertical-slice **Modular Monolith** with strict automated boundary enforcement (`test:architecture`) |
| **Database** | **37** hand-written PostgreSQL migrations · **34** tables · **4** views (2 Prisma-mapped, 2 SQL dashboard) · **29** enums |
| **Concurrency & Integrity** | PostgreSQL advisory locks, atomic SQL lifecycle functions, rating triggers, and keyset pagination |
| **Security & Auth** | Global `JwtAuthGuard` → `AppThrottlerGuard` → `RolesGuard`, Argon2id passwords, Google OAuth, rotating sessions |
| **Realtime & Observability** | In-app notifications (`EventEmitter2` + stateless `Ably.Rest` tokens), OpenTelemetry tracing, structured Pino logs |

---

## System Architecture

> Click any diagram below to open its **interactive pan, zoom, and drill-down version** on the [Architecture Portal](https://muhmd95.github.io/nuzulna-backend/).

### System Overview

<a href="https://muhmd95.github.io/nuzulna-backend/diagrams/nuzulna-system-overview.html">
  <img src="docs/archify/nuzulna-backend-system-architecture.svg" alt="Nuzulna Backend System Architecture" width="100%" />
</a>

### Module Dependency Architecture

<a href="https://muhmd95.github.io/nuzulna-backend/diagrams/nuzulna-module-boundaries.html">
  <img src="docs/archify/nuzulna-module-dependency-architecture.svg" alt="Nuzulna Module Dependency Architecture" width="100%" />
</a>

<details>
<summary><strong>Protected Request, Guard Chain &amp; Notification Flow</strong> (click to expand — interactive view available)</summary>
<br />
<a href="https://muhmd95.github.io/nuzulna-backend/diagrams/nuzulna-request-lifecycle.html">
  <img src="docs/archify/protected-request-guard-chain-notification-flow.svg" alt="Protected Request Guard Chain and Notification Flow" width="100%" />
</a>
</details>

- **All Interactive Diagrams:** [System Overview](https://muhmd95.github.io/nuzulna-backend/diagrams/nuzulna-system-overview.html) · [Module Boundaries](https://muhmd95.github.io/nuzulna-backend/diagrams/nuzulna-module-boundaries.html) · [Request Lifecycle](https://muhmd95.github.io/nuzulna-backend/diagrams/nuzulna-request-lifecycle.html) · [Rental Application Flow](https://muhmd95.github.io/nuzulna-backend/diagrams/nuzulna-rental-application.html)
- **Written Architecture Docs:** [Overview](docs/architecture/overview.md) · [Module Boundaries](docs/architecture/module-boundaries.md) · [Module Dependencies](docs/architecture/module-dependencies.md) · [ADR 0001: Modular Monolith](docs/architecture/decisions/0001-modular-monolith.md)

### Business Modules

| Module | Routes | Internal Slices | PostgreSQL Tables / Views | Status |
| :--- | :---: | :--- | :--- | :---: |
| **Identity** | 28 | `auth`, `users` | `users`, `profiles`, `profile_languages`, `user_credentials`, `oauth_accounts`, `user_sessions`, `verification_tokens`, `landlords`, `staff`, `moderators`, `admins` | Live |
| **Admin** | 24 | `management`, `dashboard` | Uses facades + `v_admin_staff_overview`, `v_admin_dashboard_kpis`, `v_admin_signups_by_day`, and 3 SQL report functions | Live |
| **Operations** | 17 | `assignments`, `schedules` | `staff_assignments`, `assignment_events`, `v_moderator_staff_directory` | Live |
| **Properties** | 48 | `inventory`, `listings`, `verification`, `tours` | `apartments`, `apartment_photos`, `apartment_tours`, `apartment_tour_assets`, `rooms`, `amenities`, `apartment_amenities`, `verification_requests`, `apartment_verifications`, `listings` | Live |
| **Discovery** | 15 | `search`, `matching`, `posts`, `proposals` | `housing_wanted_posts`, `accommodation_proposals` | Live |
| **Rentals** | 45 | `applications`, `contracts`, `extensions`, `viewings` | `rental_applications`, `contracts`, `contract_events`, `extension_requests`, `viewing_requests`, `viewing_appointments` | Live |
| **Reviews** | 16 | `property-reviews`, `people-reviews` | `property_reviews`, `person_reviews` | Live |
| **Platform/notifications** | 5 | `notifications` | `notifications` *(+ `EventEmitter2` + stateless `Ably.Rest`)* | Live |
| **Communication** | 0 | `conversations`, `messages` | *None (empty scaffold)* | Scaffold |
| **Maintenance** | 0 | `requests` | *None (empty scaffold)* | Scaffold |

*(Plus `GET /api/v1/health` for liveness = **199** total route handlers.)*

---

## Repository Structure

```text
nuzulna-backend/
├── src/
│   ├── modules/                     # Domain vertical-slice modules (facade-only cross-module boundaries)
│   │   ├── identity/                # auth, users (+ IdentityFacade)
│   │   ├── admin/                   # management, dashboard (top-level orchestrator)
│   │   ├── operations/              # assignments, schedules (+ OperationsFacade)
│   │   ├── properties/              # inventory, listings, verification, tours (+ PropertiesFacade)
│   │   ├── discovery/               # search, matching, posts, proposals
│   │   ├── rentals/                 # applications, contracts, extensions, viewings (+ RentalsFacade)
│   │   ├── reviews/                 # property-reviews, people-reviews (+ ReviewsFacade)
│   │   ├── communication/           # conversations, messages (scaffold)
│   │   └── maintenance/             # requests (scaffold)
│   ├── platform/                    # Cross-cutting infrastructure (zero imports from modules/)
│   │   ├── cloudinary/              # Signed direct media & 360° tour uploads
│   │   ├── configuration/           # Typed Zod-validated ConfigurationService
│   │   ├── database/                # PrismaService (@prisma/adapter-pg + pg.Pool)
│   │   ├── http/                    # GlobalExceptionFilter, response/request middleware
│   │   ├── logger/                  # Structured nestjs-pino logging
│   │   ├── mailer/                  # Nodemailer SMTP delivery
│   │   ├── notifications/           # In-app notifications controller + Ably.Rest realtime bridge
│   │   ├── rate-limit/              # Global AppThrottlerGuard
│   │   └── telemetry/               # OpenTelemetry OTLP SDK bootstrap
│   ├── shared/                      # Framework-agnostic primitives (zero imports from modules/)
│   │   ├── errors/                  # DomainError.* hierarchy
│   │   └── schemas/                 # Shared Zod & keyset pagination schemas
│   ├── generated/prisma/            # Generated Prisma 7 client
│   ├── app.module.ts                # Root NestJS wiring & global guard pipeline
│   ├── main.ts                      # HTTP bootstrap, Swagger UI & shutdown hooks
│   └── generate-openapi.ts          # Headless OpenAPI 3.0 YAML generator
├── prisma/
│   ├── schema.prisma                # 34 models, 2 mapped views, 29 enums
│   ├── migrations/                  # 37 hand-written PostgreSQL SQL migrations, triggers & functions
│   └── dbml/                        # Generated DBML schema export
├── test/
│   ├── architecture/                # Automated module-boundary & dependency-direction enforcement
│   ├── database/                    # Rolled-back real PostgreSQL integration suites
│   ├── integration/                 # Full-app HTTP E2E test suites
│   └── support/                     # Boundary rules, test harnesses & fixtures
├── docs/
│   ├── archify/                     # Static SVG architecture exports embedded in README
│   ├── architecture/                # System overview, boundaries, dependencies & ADR 0001
│   ├── business-rules/              # Availability, permissions, rental lifecycle & review eligibility
│   ├── endpoints/                   # Per-module HTTP endpoint references
│   ├── Submissions/                 # Relational schema SVG, Draw.io ERD, PDFs & Team 9 report
│   ├── technologies/                # Stack deep-dive guides (12 guides)
│   └── openapi.yml                  # Generated OpenAPI 3.0 specification
└── .github/workflows/
    ├── ci.yml                       # Typecheck, Oxlint, Prettier, tests & build gates
    ├── deploy-openapi-pages.yml     # Manual GitHub Pages build (Architecture Portal + Swagger UI)
    ├── deploy-vercel.yml            # Vercel serverless deployment
    └── seed-egypt-data.yml          # Manual Egypt dataset seeding workflow
```

### Anatomy of a Vertical Slice

Every business feature inside `src/modules/<module>/internal/<feature>/` follows one uniform layout:

```text
<feature>/
├── dto/                     # Zod schemas + createZodDto() request/response contracts
├── <feature>.controller.ts  # HTTP transport, @Roles() / @Public() / @CurrentUser()
├── <feature>.service.ts     # Domain orchestration & DomainError.* rules
├── <feature>.repository.ts  # PrismaService queries & explicit Prisma.*Select records
├── <feature>.module.ts      # NestJS DI wiring
├── <feature>.types.ts       # Slice-local types
└── specs/                   # Unit, DB integration, and HTTP E2E specs
```

---

## Database Schema & ERD

Migrations are hand-written PostgreSQL in [`prisma/migrations/`](prisma/migrations/README.md) (`20261123000001`–`20261220001500`). Application repositories access PostgreSQL through `PrismaService` (`PrismaClient` with `@prisma/adapter-pg` over `pg.Pool`), backed by:

- **Atomic SQL lifecycle functions** for verification dispatch, viewing appointments, contract creation/extensions, and admin analytics
- **Advisory-lock availability checks** to prevent overlapping rental bookings under concurrency
- **Database triggers** for maintaining apartment and user rating aggregates automatically
- **Rolled-back transaction integration tests** (`npm run test:db`) that exercise real PostgreSQL constraints without mutating shared databases

### Relational Database Schema (Tables)

<details open>
<summary><strong>Nuzulna_DB.svg</strong> — Click image to open full-resolution SVG</summary>
<br />
<a href="docs/Submissions/Nuzulna_DB.svg">
  <img src="docs/Submissions/Nuzulna_DB.svg" alt="Nuzulna Relational Database Schema" width="100%" />
</a>
</details>

### Conceptual Entity-Relationship Diagram (ERD)

<details>
<summary><strong>Nuzulna_ERD.drawio.svg</strong> — Click to expand (editable draw.io SVG)</summary>
<br />
<a href="docs/Submissions/Nuzulna_ERD.drawio.svg">
  <img src="docs/Submissions/Nuzulna_ERD.drawio.svg" alt="Nuzulna Conceptual ER Diagram" width="100%" />
</a>
</details>

### Submissions & Database Deliverables

| File | Description | Format |
| :--- | :--- | :---: |
| [Nuzulna_DB.svg](docs/Submissions/Nuzulna_DB.svg) | Relational database schema (all tables, keys & relationships) | SVG |
| [Nuzulna_ERD.drawio.svg](docs/Submissions/Nuzulna_ERD.drawio.svg) | Conceptual ER diagram (editable in diagrams.net) | `.drawio.svg` |
| [mermaid-ERD-diagram.png](docs/Submissions/mermaid-ERD-diagram.png) | High-resolution Mermaid ERD export | PNG |
| [schema_t09.pdf](docs/Submissions/schema_t09.pdf) | Relational schema submission document (Team 9) | PDF |
| [phase2_t09.pdf](docs/Submissions/phase2_t09.pdf) | Phase 2 database design deliverable (Team 9) | PDF |
| [Nuzulna_ER_Diagram_Report_Team9.docx](docs/Submissions/Nuzulna_ER_Diagram_Report_Team9.docx) | Detailed ER diagram & design report (Team 9) | DOCX |

---

## Tech Stack

| Layer | Technology | Guide |
| :--- | :--- | :--- |
| **Runtime & Language** | Node.js 24.x, TypeScript 6 (ESM) | [typescript-esm.md](docs/technologies/typescript-esm.md) |
| **Framework** | NestJS 12 (`@nestjs/core`, `@nestjs/schedule`, `@nestjs/event-emitter`) | [nestjs.md](docs/technologies/nestjs.md) |
| **Database & ORM** | PostgreSQL, Prisma 7 (`@prisma/adapter-pg` + `pg.Pool`), hand-written SQL | [prisma-and-postgresql.md](docs/technologies/prisma-and-postgresql.md) |
| **Validation & OpenAPI** | Zod 4 + `nestjs-zod`, `@nestjs/swagger` (OpenAPI 3.0) | [zod.md](docs/technologies/zod.md) · [swagger-openapi.md](docs/technologies/swagger-openapi.md) |
| **Auth & Security** | JWT (`@nestjs/jwt`), Argon2id, Google OAuth (`google-auth-library`), Rate Limiting | [auth-and-oauth.md](docs/technologies/auth-and-oauth.md) · [rate-limiting.md](docs/technologies/rate-limiting.md) |
| **Realtime & Email** | Ably (`ably`), Nodemailer (`nodemailer`) | [notifications-ably-mailer.md](docs/technologies/notifications-ably-mailer.md) |
| **Media & 360° Tours** | Cloudinary signed direct uploads | [cloudinary.md](docs/technologies/cloudinary.md) |
| **Observability** | OpenTelemetry OTLP tracing, structured Pino logging (`nestjs-pino`) | [open-telemetry.md](docs/technologies/open-telemetry.md) · [pino-logging.md](docs/technologies/pino-logging.md) |
| **Testing & Quality** | Vitest (unit, architecture, DB, E2E), Oxlint (type-aware), Prettier | [vitest-and-oxlint.md](docs/technologies/vitest-and-oxlint.md) |

---

## Getting Started

### Prerequisites

- **Node.js** `24.15+` (`>=24.15.0 <25`, verified on `24.18.0`)
- **npm** `11.x`
- **PostgreSQL** (or a Neon Postgres branch) — `DATABASE_URL` must be a direct (non-pooled) connection string for migrations

### Setup & Run (PowerShell)

```powershell
npm ci
Copy-Item .env.example .env
# Edit .env with your DATABASE_URL and required secrets
npm run db:deploy
npm run start:dev
```

The server loads `.env` at startup (existing environment variables take precedence) and listens on `http://127.0.0.1:3000` by default (`HOST` and `PORT` are configurable).

### Verify Liveness

```powershell
Invoke-RestMethod http://127.0.0.1:3000/api/v1/health
```

```json
{ "name": "nuzulna-backend", "status": "ok" }
```

*(Liveness check only — no database connection is opened.)*

---

## Commands & Verification

| Command | Purpose |
| :--- | :--- |
| `npm run start:dev` | Start NestJS in watch mode |
| `npm run build` | Compile production bundle to `dist/` |
| `npm run start:prod` | Run the compiled production bundle |
| `npm run typecheck` | Run TypeScript strict type-checking across `src/` and `test/` |
| `npm run lint` | Run type-aware Oxlint checks |
| `npm run format` / `format:check` | Format or verify Prettier formatting |
| `npm test` | Run unit and architecture tests with Vitest |
| `npm run test:architecture` | Verify module boundaries and dependency directions |
| `npm run test:e2e` | Boot all modules and execute HTTP E2E suites |
| `npm run test:db` | Apply SQL migrations, then run rolled-back PostgreSQL integration tests |
| `npm run db:generate` | Regenerate Prisma Client into `src/generated/prisma/` |
| `npm run db:deploy` | Apply pending SQL migrations to `DATABASE_URL` |
| `npm run db:status` | Inspect applied and pending migrations |
| `npm run db:studio` | Launch Prisma Studio |
| `npm run openapi:generate` | Regenerate `docs/openapi.yml` from live NestJS controllers & Zod DTOs |
| `npm run check` | Full gate: `typecheck` → `lint` → `format:check` → `test` → `test:e2e` → `build` |

---

## Live Documentation (GitHub Pages)

The [`Deploy OpenAPI to GitHub Pages`](.github/workflows/deploy-openapi-pages.yml) workflow (manually triggered via `workflow_dispatch`) regenerates `docs/openapi.yml` and publishes both the interactive architecture portal and Swagger UI:

- **Architecture Overview:** https://muhmd95.github.io/nuzulna-backend/
- **Interactive Diagrams:** https://muhmd95.github.io/nuzulna-backend/diagrams/ *(redirects to Architecture Overview)*
- **Swagger UI:** https://muhmd95.github.io/nuzulna-backend/api/
- **OpenAPI 3.0 Contract:** https://muhmd95.github.io/nuzulna-backend/openapi.yml

---

## API & Documentation Index

### Endpoint References

| Document | Scope |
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
| [docs/openapi.yml](docs/openapi.yml) | Authoritative OpenAPI 3.0 contract (Swagger UI at `/api/docs` in non-production) |

### Architecture, Business Rules & Contributing

- **Architecture:** [overview.md](docs/architecture/overview.md) · [module-boundaries.md](docs/architecture/module-boundaries.md) · [module-dependencies.md](docs/architecture/module-dependencies.md) · [0001-modular-monolith.md](docs/architecture/decisions/0001-modular-monolith.md)
- **Business Rules:** [availability.md](docs/business-rules/availability.md) · [permissions.md](docs/business-rules/permissions.md) · [rental-lifecycle.md](docs/business-rules/rental-lifecycle.md) · [review-eligibility.md](docs/business-rules/review-eligibility.md)
- **Stack Guides:** [docs/technologies/](docs/technologies/README.md)
- **Contributing:** [CONTRIBUTING.md](CONTRIBUTING.md)
