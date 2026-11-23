# Database seeds

Deterministic data that must exist for the schema to behave correctly.

## Deleted-user sentinel

`seed.mjs` inserts `users.user_id = -1`. Reviews use
`ON DELETE SET DEFAULT` with `reviewer_id DEFAULT -1`, so this row is required
before any reviewer can be hard-deleted. The row is also inserted by the first
migration, which makes it present on a freshly migrated database; the seed script
is idempotent and exists for re-seeding or repairing a database.

```powershell
npm run db:seed
```

Never put real personal information or credentials into seeds.
