# Nuzulna Backend — Unified Implementation Rules

Every feature in this repository must follow **one** simple, low-boilerplate vertical-slice structure so one developer and AI agents can maintain it cleanly without sprawl.

## 1. Single Slice Layout & Simplicity Constraints

All business operations live inside `src/modules/<module>/internal/<feature>/`:

```text
src/modules/<module>/internal/<feature>/
├── dto/
│   └── <resource>.dto.ts           # Grouped Zod schemas + createZodDto() classes (e.g. dto/users.dto.ts)
├── <feature>.controller.ts         # Thin HTTP adapter + Swagger decorators
├── <feature>.service.ts            # Business workflow, Logger, DomainError
├── <feature>.repository.ts         # PrismaService queries + inline PG/Prisma error mapping
├── <feature>.module.ts             # NestJS wiring (controllers, providers, exports)
├── <feature>.types.ts              # Repo/service TS interfaces (keeps service & repo compact)
├── domain/                         # Optional: only when complex pure TS logic exists (NO @nestjs/* imports)
└── ports/                          # Optional: only when an external side-effect port/adapter is needed
```

**Keep everything simple and avoid creating many new files:**
- **Do not invent extra layers.** Never create `use-cases/`, `mappers/`, `helpers/`, `factories/`, `validators/`, `entities/`, or `serializers/` directories unless explicitly approved.
- **Group DTOs by resource, not per endpoint:** Put related endpoints' Zod schemas and DTO classes together in `dto/<resource>.dto.ts` (e.g., `dto/users.dto.ts`) rather than making one DTO file per operation.
- **Keep types in `<feature>.types.ts`:** Put repository `Input`/`Record` and service workflow interfaces in `<feature>.types.ts` so `<feature>.service.ts` and `<feature>.repository.ts` stay compact and readable.
- **Inline simple error mapping:** Map DB constraint errors directly inside `<feature>.repository.ts` using `parsePrismaError(error)` (`src/platform/database/prisma-error.mapper.js`) and plain `if` checks. Never create `domain/*-error.policies.ts` files or declarative policy DSL objects.
- **No empty scaffolds or `.gitkeep` clutter:** Never create empty `domain/`, `ports/`, `public/`, or `.gitkeep` files before real code needs them. Small cross-module types can live directly in `<module>.facade.ts`.
- **No manual spans on simple endpoints:** OpenTelemetry auto-instrumentation already traces HTTP requests (`src/platform/telemetry/tracer.ts`). Do **not** inject `TracingService` or wrap simple CRUD/single-step methods in `withSpan(...)`; reserve manual spans only for complex multi-step workflows.

## 2. Hard Coding Conventions

- **ESM relative imports:** Always append `.js` to relative TypeScript imports (e.g., `import { UsersService } from './users.service.js';`). Never use `src/` or `@/` aliases.
- **Explicit DI:** Always annotate constructor parameters with `@Inject(ClassOrToken)` — never rely on implicit `emitDecoratorMetadata`.
- **Strict TypeScript:** Never use `any` (enforced by `.oxlintrc.json`) and never leave floating promises.
- **DTOs & Validation:** Use `zod` + `createZodDto(...)` from `nestjs-zod` only. Never use `class-validator` or `class-transformer`. Use `snake_case` JSON wire field names and `.describe(...)` for Swagger.
- **Errors:** Throw `DomainError.*` (`src/shared/errors/index.js`) from services, repositories, and `domain/` so `GlobalExceptionFilter` maps categories to HTTP status codes consistently; never import or throw `HttpException` inside services, repositories, or `domain/`. Let unexpected errors bubble up unhandled to `GlobalExceptionFilter`.
- **Database access:** Put all database queries in `<feature>.repository.ts` using `PrismaService` with explicit `select` projections and explicit `Input`/`Record` interfaces from `<feature>.types.ts`. Wrap persistence writes with one small inline `map<Feature>PersistenceError(error)` helper using `parsePrismaError(error)` (`UNIQUE`, `FOREIGN_KEY`, `CHECK`, `NOT_FOUND`) to throw `DomainError.*` and rethrow unknown errors.
- **Logging & Secrets:** Inject `Logger` from `nestjs-pino`. Never log passwords, OTPs, tokens, or raw credentials.
- **Configuration:** Read config via `ConfigurationService`, never directly from `process.env` inside modules.

## 3. Module Boundaries

Cross-module dependencies must match `test/support/module-boundaries.ts`:

- Allowed imports from another business module are **only** `<module>.facade.ts`, `<module>.module.ts`, or `public/*`.
- Never import another module's `internal/*` files.
- `platform/` and `shared/` code must never import from `modules/`.

## 4. Workspace Skills (Load Before Editing)

- Implementing or modifying a feature endpoint/service/repo: load `.agents/skills/nuzulna-feature-slice/SKILL.md`.
- Writing or running unit, database, or e2e tests: load `.agents/skills/nuzulna-testing-and-verification/SKILL.md`.
- Creating SQL migrations or editing `prisma/schema.prisma`: load `.agents/skills/nuzulna-database-change/SKILL.md`.
