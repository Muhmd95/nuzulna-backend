# Technology Guide: Vitest & Oxlint Quality Tooling

## 1. Vitest

[Vitest](https://vitest.dev/) is the repository's Vite-based test runner. It supports native ESM (`"type": "module"`) and TypeScript out of the box with parallel execution and a Jest-compatible API.

---

## 2. Four Test Suites in Nuzulna

| Suite | Config / Location | Command | Scope |
| --- | --- | --- | --- |
| **Unit & Domain Specs** | `vitest.config.ts` (`src/**/*.spec.ts`) | `npm test` | Fast isolated tests for services, DTOs, guards, platform utilities, and repositories |
| **Architecture Boundary Tests** | `test/architecture/module-boundaries.spec.ts` | `npm run test:architecture` | Static TypeScript AST checks enforcing DAG acyclicity, no `internal/*` imports across modules, and no `platform`/`shared` -> `modules` imports |
| **PostgreSQL Integration Tests** | `vitest.config.db.ts` (**21** `test/database/*.db-spec.ts` files) | `npm run test:db` | Runs `prisma migrate deploy` then executes tests against real PostgreSQL inside rolled-back transactions (triggers, advisory locks, SQL lifecycle functions, repositories) |
| **HTTP E2E Tests** | `vitest.config.e2e.ts` (**6** `test/*.e2e-spec.ts` files) | `npm run test:e2e` | Boots `AppModule` with Supertest to verify HTTP routing, auth/roles, DTO validation, and full flows (`app`, `discovery-posts-proposals`, `notifications`, `properties-listings`, `properties-verification`, `rentals`) |

---

## 3. Oxlint & Prettier

- **[Oxlint](https://oxc.rs/docs/guide/usage/linter.html)** (`oxlint --type-aware src/ test/`): Rust-based type-aware linter configured in `.oxlintrc.json`.
- **[Prettier](https://prettier.io/)**: Deterministic formatting across `src/**/*.ts`, `test/**/*.ts`, `*.ts`, and `*.json`.

---

## 4. Command Reference (`package.json`)

| Command | Action |
|---|---|
| `npm run typecheck` | Runs `tsc --noEmit` to verify strict TypeScript typing |
| `npm run lint` | Runs type-aware Oxlint across `src/` and `test/` |
| `npm run format:check` | Checks Prettier formatting without modifying files |
| `npm run format` | Reformats files with Prettier |
| `npm test` | Runs unit and architecture tests with Vitest |
| `npm run test:architecture` | Runs only `test/architecture` |
| `npm run test:db` | Deploys pending SQL migrations and runs `test/database/*.db-spec.ts` |
| `npm run test:e2e` | Runs Supertest HTTP end-to-end tests |
| `npm run check` | Runs `typecheck && lint && format:check && test && test:e2e && build` |
