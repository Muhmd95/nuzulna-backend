# Nuzulna Backend — Unified Implementation Rules

Every feature in this repository must follow **one** vertical-slice structure so human developers and AI agents write identical, predictable, hand-maintainable code.

## 1. Single Slice Layout (Mandatory)

All business operations live inside `src/modules/<module>/internal/<feature>/`:

```text
src/modules/<module>/internal/<feature>/
├── dto/
│   └── <operation>.dto.ts          # Zod schemas + createZodDto() classes
├── <feature>.controller.ts         # Thin HTTP adapter + Swagger decorators
├── <feature>.service.ts            # Business workflow, TracingService, Logger, DomainError
├── <feature>.repository.ts         # PrismaService queries + PG/Prisma error mapping
├── <feature>.module.ts             # NestJS wiring (controllers, providers, exports)
├── <feature>.types.ts              # Optional: grouped repo/service TS interfaces
├── domain/                         # Optional: pure TS helpers (NO @nestjs/* imports)
└── ports/                          # Optional: external side-effect ports/adapters
```

**Do not invent extra layers.** Never create `use-cases/`, `mappers/`, `helpers/`, `factories/`, `validators/`, `entities/`, or `serializers/` directories unless explicitly approved.

## 2. Hard Coding Conventions

- **ESM relative imports:** Always append `.js` to relative TypeScript imports (e.g., `import { FooService } from './foo.service.js';`). Never use `src/` or `@/` aliases.
- **Explicit DI:** Always annotate constructor parameters with `@Inject(ClassOrToken)` — never rely on implicit `emitDecoratorMetadata`.
- **Strict TypeScript:** Never use `any` (enforced by `.oxlintrc.json`) and never leave floating promises.
- **DTOs & Validation:** Use `zod` + `createZodDto(...)` from `nestjs-zod` only. Never use `class-validator` or `class-transformer`. Use `snake_case` JSON wire field names and `.describe(...)` for Swagger.
- **Errors:** Throw `DomainError.*` (`src/shared/errors/index.js`) from services, repositories, and `domain/`. Never import or throw `HttpException` inside services, repositories, or `domain/`.
- **Database access:** Put all database queries in `<feature>.repository.ts` using `PrismaService` with explicit `select` projections and explicit `Input`/`Record` interfaces. Map Prisma/PostgreSQL constraint errors (`P2002`, `23505`, `23514`, `23503`) to `DomainError` in the repository.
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
