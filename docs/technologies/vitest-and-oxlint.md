# Technology Guide: Vitest & Oxlint Quality Tooling

## 1. What is Vitest?

[Vitest](https://vitest.dev/) is a next-generation testing framework built on Vite. It replaces legacy testing tools like Jest and Mocha.

### Why Vitest Instead of Jest?
- **Native Pure ESM Support**: Jest has notorious issues running native Node.js ECMAScript Modules (`"type": "module"`), often requiring complex `ts-jest` or Babel configurations with high startup latency. Vitest executes native ESM and TypeScript out of the box with near-instant startup.
- **Extreme Speed**: Multi-threaded parallel worker execution.
- **Jest-Compatible API**: Uses familiar test primitives (`describe`, `it`, `expect`, `beforeEach`, `vi.fn()`, `vi.spyOn()`), making it intuitive for developers with Jest experience.

---

## 2. Test Suites in Nuzulna

Nuzulna organizes tests into three distinct categories:

### 1. Unit & Domain Tests (`vitest.config.ts`)
Run via `npm test`. Matches all files ending in `*.spec.ts` inside `src/`.
- Fast, isolated tests for services, utility schemas, pipes, and repositories.
- Uses `Test.createTestingModule()` from `@nestjs/testing` or direct class instantiation.

### 2. Architecture Boundary Tests (`npm run test:architecture`)
Located in `test/architecture/module-boundaries.spec.ts`.
- Statically parses TypeScript AST across all files in `src/`.
- Enforces modular monolith boundaries:
  - Asserts that no file imports another module's private `internal/` directory.
  - Verifies that cross-module dependencies follow the allowed dependency graph (e.g. Identity cannot depend on Properties).
  - Asserts that no circular module dependencies exist.

### 3. End-to-End Tests (`vitest.config.e2e.ts`)
Run via `npm run test:e2e`. Matches all files ending in `*.e2e-spec.ts` inside `test/`.
- Boots the full NestJS application (`AppModule`) with Supertest.
- Tests HTTP routes, headers, status codes, and global middleware pipelines.

---

## 3. What is Oxlint?

[Oxlint](https://oxc.rs/docs/guide/usage/linter.html) is a high-performance JavaScript and TypeScript linter written in Rust.

### Why Oxlint Instead of ESLint?
- **50x to 100x Faster**: Lints hundreds of files across the entire repository in less than 500 milliseconds.
- **Type-Aware Rules**: Configured via `.oxlintrc.json` with strict type-aware rules that detect bugs, unused variables, unhandled promises, and syntax errors without needing slow TypeScript AST overhead.

---

## 4. Prettier

[Prettier](https://prettier.io/) handles code formatting deterministically. Configured in `.prettierrc` (single quotes, trailing commas, 2-space indentation).

---

## 5. Development Command Reference

| Command | Action |
|---|---|
| `npm run typecheck` | Runs TypeScript compiler (`tsc --noEmit`) to verify strict typing. |
| `npm test` | Runs all unit and specification tests. |
| `npm run test:architecture` | Validates modular monolith architecture boundary rules. |
| `npm run test:e2e` | Runs Supertest integration tests against HTTP server. |
| `npm run lint` | Runs Oxlint linter across all source and test files. |
| `npm run format:check` | Verifies that all files conform to Prettier formatting. |
| `npm run format` | Automatically reformats all code using Prettier. |
| `npm run check` | Executes all quality gates (`typecheck`, `lint`, `format:check`, `test`, `test:architecture`, `build`). |
