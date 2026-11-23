# Migrations

The executable migrations live in [`prisma/migrations`](../../prisma/migrations/README.md).
They are hand-written SQL executed by `prisma migrate deploy`; the Prisma schema
does not define models.

The readable design source for the same schema is
[`docs/database/ddl`](../../docs/database/ddl/). Keep the two in sync when the
schema changes.
