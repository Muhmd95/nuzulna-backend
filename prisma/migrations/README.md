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
