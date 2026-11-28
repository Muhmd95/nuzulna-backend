---
name: nuzulna-database-change
description: >-
  Standardizes PostgreSQL SQL migrations, Prisma schema synchronization, and
  client regeneration in nuzulna-backend. Use when adding tables, columns,
  constraints, indexes, triggers, or modifying prisma/schema.prisma.
---

# Nuzulna Database Change

Keep SQL migrations and `prisma/schema.prisma` strictly synchronized so `PrismaService` types and PostgreSQL constraints never drift.

## Steps

### 1. Write the SQL Migration
- Create `prisma/migrations/<YYYYMMDDHHMMSS>_<short_snake_name>/migration.sql` (following existing sequence numbers in `prisma/migrations/`).
- Name every constraint and index explicitly:
  - Primary key: `pk_<table>`
  - Foreign key: `fk_<table>_<target>` (with explicit `ON DELETE` / `ON UPDATE`)
  - Unique: `uq_<table>_<columns>`
  - Check: `chk_<table>_<rule>`
  - Index: `idx_<table>_<purpose>`
- Be explicit about primary key defaults: if a `UUID` primary key does not declare `DEFAULT gen_random_uuid()`, application services must generate and supply it explicitly (e.g., via `randomUUID()`).

### 2. Sync `prisma/schema.prisma`
- Mirror the exact table, column types (`@db.Uuid`, `@db.Citext`, `@db.Timestamptz(6)`, `@db.Char(64)`), nullability, `@default(...)`, `@@index`, and named constraint `map: "..."` attributes in `prisma/schema.prisma`.
- Never leave `prisma/schema.prisma` out of sync with `migration.sql`.

### 3. Regenerate Client & Deploy
Run in sequence:
```bash
npm run db:generate
npm run db:deploy
```

### 4. Verify
1. Run `npm run typecheck` to verify updated Prisma client types across repositories.
2. Run `npm run test:db` to apply migrations and verify real PostgreSQL behavior with rolled-back transaction tests.
3. Update `docs/database/` notes if schema design or constraints changed.
