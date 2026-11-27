# Prisma migration files (SQL only)

These migrations are written by hand as plain PostgreSQL. The Prisma schema is
**not** the source of truth and contains no models; `prisma migrate deploy` only
executes the `migration.sql` files below in order.

## Apply

```powershell
npm run db:deploy
```

`DATABASE_URL` must point at the target PostgreSQL/Neon database. Use the direct
(non-pooled) Neon connection string for migrations.

## Order

The folders are prefixed with a timestamp so lexicographic order matches the
dependency order:

| # | Migration | Depends on | Creates |
| --- | --- | --- | --- |
| 1 | `20261123000001_identity` | — | extensions, `users`, profiles, credentials/sessions, universities/campuses, role subtypes, deleted-user sentinel |
| 2 | `20261123000002_properties` | identity | apartments, photos, rooms, amenities, verifications, listings |
| 3 | `20261123000003_operations` | identity, properties | staff assignments, assignment events, verification FK |
| 4 | `20261123000004_rentals` | properties, operations | rental applications, contracts, contract events, extension requests |
| 5 | `20261123000005_reviews` | identity, rentals | reviews, property reviews, person reviews |
| 6 | `20261123000006_viewings` | operations, rentals | viewing requests, viewing appointments |
| 7 | `20261126000007_identity_edits` | identity | `created_at`/`updated_at` + triggers on landlords, staff, moderators, admins |
| 8 | `20261126000008_verification_split` | properties, operations, viewings | `verification_requests`; reshapes `apartment_verifications` (PK = `request_id`); `viewing_appointments` PK = `request_id` |
| 9 | `20261126000009_flat_reviews` | identity, rentals | flattens reviews into standalone `property_reviews` and `person_reviews`; drops the `reviews` superclass |
| 10 | `20261127000010_normalize_schema` | identity, properties, operations, rentals | extracts `profile_languages`; drops `profiles.languages_spoken`, `admins.permissions`, `students`, `rooms.rent`, `assignment_events.concern_code`, and subtype `role_type` columns; converts `contracts.contract_terms` to `jsonb`; sets `users.account_status` default to `'pending_verification'` and adds national ID check; adds `enforce_subtype_disjointness()` triggers |

> Migration 9 supersedes the review superclass created by migration 5. Migration 10 drops the `students` table created by migration 1 and replaces composite-FK subtype enforcement with `BEFORE INSERT` triggers.

## Rules for new migrations

1. Add a new folder `YYYYMMDDHHMMSS_short_name/migration.sql`.
2. Never edit a migration that has already been applied to any shared database;
   add a new one instead.
3. Keep the SQL idempotent only where the DDL is genuinely one-off (for example
   `CREATE EXTENSION IF NOT EXISTS`). `CREATE TYPE` and `CREATE TABLE` are
   intentionally not guarded so mistakes surface immediately.
4. Run `npm run db:deploy` followed by `npm run test:db`.
5. Mirror the same change in `docs/database/ddl/` so the readable design docs
   stay in sync with the executable migrations.
