---
name: nuzulna-testing-and-verification
description: >-
  Standardizes unit specs, rolled-back PostgreSQL integration tests, HTTP e2e
  tests, and full verification gates for nuzulna-backend. Use when adding tests
  for a feature slice or verifying changes before completion.
---

# Nuzulna Testing and Verification

Keep tests predictable, fast, and aligned with the Vitest setups in `vitest.config.ts`, `vitest.config.e2e.ts`, and `vitest.config.db.ts`. Only read [test-templates.md](./examples/test-templates.md) when creating a brand-new test file from scratch — skip it on small edits.

## Test Placement & Naming

- **Unit specs (co-located in `src/`):**
  - `<feature>.controller.spec.ts` — instantiate controller directly with mocked service; verify delegation and output.
  - `<feature>.service.spec.ts` — instantiate service directly with mocked repository/ports and mocked `Logger` (plus `new TracingService()` only if the service uses manual spans); verify business logic, `DomainError`, and that sensitive values (passwords, OTPs, tokens) never appear in log payloads.
  - `<feature>.repository.spec.ts` — instantiate repository with mocked `PrismaService`; verify `data`/`select` arguments and error mapping (`P2002`, `23505`, `23514`, `23503`).
- **Database integration specs (`test/database/`):**
  - `test/database/<module>-<feature>.db-spec.ts` — test real PostgreSQL queries, constraints, triggers, and `citext`/unique mappings inside a rolled-back `prisma.$transaction(...)` (using `SAVEPOINT` when testing error cases inside the same transaction).
- **HTTP E2E specs (`test/`):**
  - `test/app.e2e-spec.ts` — boot `AppModule` with `configureHttp(app)`, test route prefixes (`/api/v1/...`), `ZodValidationPipe` validation envelopes, `GlobalExceptionFilter` status/codes, and `x-request-id` headers.

## Rules for Tests

- Instantiate classes directly with plain `vi.fn()` mocks for unit tests instead of heavy Nest `Test.createTestingModule` setups unless testing Nest wiring/HTTP routing.
- Use `.js` suffixes on relative TypeScript imports in test files too.
- Never leave committed rows in PostgreSQL from `test/database/*.db-spec.ts`: always roll back using the sentinel error pattern (`RollbackTransactionSignal`).
- Never suppress `any` or float promises in tests (`.oxlintrc.json` lints `test/` as well as `src/`).

## Verification Commands

1. **While iterating (fast, low-output):** run only the affected spec and typecheck:
   ```bash
   npx vitest run <path-to-changed-spec>
   npm run typecheck
   ```
2. **Final verification pass (run once before completion):** full standard check (typecheck, oxlint, prettier, unit + architecture tests, e2e tests, Nest build):
   ```bash
   npm run check
   ```
3. Architecture boundary check alone:
   ```bash
   npm run test:architecture
   ```
4. Real PostgreSQL integration suite (when touching repositories, schema, or migrations):
   ```bash
   npm run test:db
   ```
5. OpenAPI YAML regeneration check (when touching controllers or DTOs):
   ```bash
   npm run openapi:generate
   ```
