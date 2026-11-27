# Database seeds

Deterministic data that must exist for the schema to behave correctly.

## Deleted-user sentinel

`seed.mjs` inserts `users.user_id = -1` (`deleted_user`). Historically, the
initial `reviews` superclass (migration 1/5) used `ON DELETE SET DEFAULT` with
`reviewer_id DEFAULT -1`. Migration `20261126000009_flat_reviews` flattened
reviews into standalone `property_reviews` and `person_reviews` tables without a
`reviewer_id` column (deriving the author from `contracts` with
`ON DELETE RESTRICT`), so review rows no longer reference the `-1` sentinel.

The row is still inserted by migration 1 (`20261123000001_identity`), and
`seed.mjs` remains an idempotent repair script if needed:

```powershell
npm run db:seed
```

Never put real personal information or credentials into seeds.
