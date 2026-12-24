# Technology Guide: Prisma 7 & PostgreSQL (`pg`)

## 1. Stack Overview

Nuzulna Backend uses **PostgreSQL** accessed through **Prisma 7** (`@prisma/client` `^7.10.1`) with the **`@prisma/adapter-pg`** driver adapter over a native `pg.Pool`:

- **`src/platform/database/prisma.service.ts`:** `PrismaService extends PrismaClient implements OnModuleDestroy`, instantiates a `pg.Pool` from `ConfigurationService` (`DATABASE_URL`, `DB_POOL_MAX`, `DB_POOL_IDLE_TIMEOUT_MS`, `DB_POOL_CONNECTION_TIMEOUT_MS`), wraps it in `new PrismaPg(pool)`, and calls `$disconnect()` + `pool.end()` on shutdown.
- **Database schema (`prisma/schema.prisma`):** **34 models**, **2 Prisma-mapped views** (`v_moderator_staff_directory`, `v_admin_staff_overview`), and **29 enums**. *(Do not read/grep generated output in `src/generated/prisma/`.)*

---

## 2. Migrations, SQL Functions & Triggers

All schema changes are **hand-written PostgreSQL migrations** under `prisma/migrations/` (**37 migrations**, `20261123000001_identity` through `20261220001500_drop_universities_campuses_admin_permission`). Prisma executes them via `prisma migrate deploy`.

PostgreSQL enforces critical domain invariants directly at the database layer:
- **Availability locking:** `is_listing_available`, `get_unavailable_listing_ids`, and `trg_contracts_enforce_availability` (`pg_advisory_xact_lock`, SQLSTATE `23P01`).
- **Role & account invariants:** `enforce_subtype_disjointness()`, `trg_profiles_activate_user`, session/password triggers.
- **Atomic workflow functions:** `assign_verification_request`, verification lifecycle functions, `rentals_applications_and_viewings` functions, and `rentals_contracts_extensions` functions.
- **Cached rating sync:** `trg_property_reviews_sync_apartment_rating` and `trg_person_reviews_sync_profile_rating`.
- **Admin analytics:** `v_admin_dashboard_kpis`, `v_admin_signups_by_day`, and three reporting SQL functions (`20261217160000`).

---

## 3. Common Commands

| Command | Purpose |
| --- | --- |
| `npm run db:generate` | Regenerate Prisma Client into `src/generated/prisma/` |
| `npm run db:deploy` | Apply pending SQL migrations to `DATABASE_URL` |
| `npm run db:status` | Show applied and pending migrations |
| `npm run db:seed` | Run `database/seeds/seed.mjs` (sentinel deleted user `user_id = -1`) |
| `npm run test:db` | Deploy migrations and run 21 rolled-back `test/database/*.db-spec.ts` suites |
| `npm run db:studio` | Launch Prisma Studio |

*Note for Neon Postgres:* Use the direct (non-pooled) connection string when running migrations.
