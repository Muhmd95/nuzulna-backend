# Nuzulna Backend — Core Rules

## 1. Hard Coding & Architecture Invariants

- **Vertical slices only:** All business operations live in `src/modules/<module>/internal/<feature>/` (`dto/`, `*.controller.ts`, `*.service.ts`, `*.repository.ts`, `*.module.ts`, `*.types.ts`, `specs/`). Never invent extra layers (`use-cases/`, `mappers/`, `helpers/`, `factories/`, `validators/`, `entities/`, `serializers/`) or empty scaffolds/placeholders.
- **ESM imports:** Always append `.js` to relative TypeScript imports. Never use `src/` or `@/` aliases.
- **Explicit DI & strict TS:** Always annotate constructor params with `@Inject(...)`. Never use `any` or leave floating promises.
- **Validation & typing:** Use `zod` + `createZodDto(...)` only (`snake_case` wire DTOs, `camelCase` repo `*Input`, `snake_case` repo `*Record` with explicit `satisfies Prisma.<model>Select`).
- **Auth:** Global `JwtAuthGuard` + `RolesGuard` run on every route. Use `@Public()`, `@Roles(...)`, and `@CurrentUser()`.
- **Pagination:** Keyset pagination on `(created_at DESC, <id> DESC)` via `src/shared/schemas/common.schemas.js` — never `LIMIT/OFFSET`.
- **Errors, logging & config:** Throw `DomainError.*` (never `HttpException` in services/repos/domain). Inject `Logger` from `nestjs-pino` (context first, message second; never log secrets/OTPs/tokens). Read config via `ConfigurationService`, never `process.env`. No manual `TracingService` spans on simple endpoints.
- **Module boundaries (`test/support/module-boundaries.ts`):** Cross-module imports may only target `<module>.facade.ts`, `<module>.module.ts`, or `public/*` — never `internal/*`. `platform/` and `shared/` never import `modules/`. `identity` has zero outgoing dependencies; `admin` sits at the top.

## 2. Context & Search Hygiene

- **Never read or grep** `src/generated/prisma/`, `docs/openapi.yml`, or `package-lock.json`.
- Read `prisma/schema.prisma` by targeted line range or model name rather than loading the entire file.

## 3. Workspace Skills (Load Only When Relevant)

- Feature endpoints/DTOs/services/repos: `.agents/skills/nuzulna-feature-slice/SKILL.md`
- Unit, DB, or E2E tests & verification: `.agents/skills/nuzulna-testing-and-verification/SKILL.md`
- SQL migrations or `prisma/schema.prisma` changes: `.agents/skills/nuzulna-database-change/SKILL.md`
