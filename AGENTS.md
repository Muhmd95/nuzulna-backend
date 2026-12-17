# Nuzulna Backend — Unified Implementation Rules

Every feature in this repository must follow **one** simple, low-boilerplate vertical-slice structure so one developer and AI agents can maintain it cleanly without sprawl.

## 1. Single Slice Layout & Simplicity Constraints

All business operations live inside `src/modules/<module>/internal/<feature>/`:

```text
src/modules/<module>/internal/<feature>/
├── dto/
│   └── <resource>.dto.ts           # Grouped Zod schemas + createZodDto() classes (e.g. dto/users.dto.ts)
├── <feature>.controller.ts         # Thin HTTP adapter + @Roles/@Public/@CurrentUser + Swagger
├── <feature>.service.ts            # Business workflow, DTO <-> Input/Record mapping, Logger, DomainError
├── <feature>.repository.ts         # PrismaService queries (explicit select) + inline error mapping
├── <feature>.module.ts             # NestJS wiring (controllers, providers, exports)
├── <feature>.types.ts              # Repo Input (camelCase) & Record (snake_case) interfaces
├── specs/                          # Co-located unit tests (*.controller/service/repository.spec.ts)
├── domain/                         # Optional: pure TS logic (NO @nestjs/* imports)
└── ports/                          # Optional: external side-effect port/adapter (email, storage)
```

**Keep everything simple and avoid creating many new files:**
- **Do not invent extra layers.** Never create `use-cases/`, `mappers/`, `helpers/`, `factories/`, `validators/`, `entities/`, or `serializers/` directories unless explicitly approved.
- **Group DTOs by resource, not per endpoint:** Put related endpoints' Zod schemas and DTO classes together in `dto/<resource>.dto.ts` (e.g., `dto/users.dto.ts`, `dto/management.dto.ts`).
- **Keep types in `<feature>.types.ts`:** Put repository `*Input` and `*Record` interfaces in `<feature>.types.ts` so `<feature>.service.ts` and `<feature>.repository.ts` stay compact and readable.
- **Inline simple error mapping:** Map DB constraint errors directly inside `<feature>.repository.ts` using `parsePrismaError(error)` (`src/platform/database/prisma-error.mapper.js`) and plain `if` checks. Never create `domain/*-error.policies.ts` files or declarative policy DSL objects.
- **No empty scaffolds or `.gitkeep` clutter:** Never create empty `domain/`, `ports/`, `public/`, or `.gitkeep` files before real code needs them.
- **No manual spans on simple endpoints:** OpenTelemetry auto-instrumentation already traces HTTP requests (`src/platform/telemetry/tracer.ts`). Do **not** inject `TracingService` or wrap simple CRUD/single-step methods in `withSpan(...)`; reserve manual spans only for complex multi-step workflows.

## 2. Typing, Casing & Request Flow Conventions

Follow the exact data transformation flow used in `identity` and `admin`:

| Layer | Casing | Types | Rules |
| :--- | :--- | :--- | :--- |
| **HTTP Wire (`dto/*.dto.ts`)** | `snake_case` (route `@Param()` uses `camelCase` like `userId`) | `string` IDs (`^[1-9]\d*$`), ISO datetimes, `YYYY-MM-DD` dates, Prisma enums | Use `zod` + `createZodDto(...)` only. Use `z.coerce.number()` for query numbers and `.describe(...)` for Swagger. Chain `.refine(..., { message, path })` for cross-field rules. |
| **Service -> Repo (`*Input` in `*.types.ts`)** | `camelCase` | Domain primitives (`bigint`, `Date`, Prisma enums) | Mark optional fields as `readonly foo?: T \| undefined;` (for `exactOptionalPropertyTypes: true`). Omit undefined optionals in services with `...(dto.x !== undefined ? { x: ... } : {})`. |
| **Repo -> Service (`*Record` in `*.types.ts`)** | `snake_case` | Exact Prisma `select` types (`bigint`, `Date`, `Decimal`) | Always define `const *_SELECT = { ... } satisfies Prisma.<model>Select`. Never return unprojected full rows. |
| **Service -> HTTP (`*ResponseDto`)** | `snake_case` | JSON-safe (`string` IDs, `.toISOString()`, `number`) | Map `*Record` in small `to<Resource>Response(...)` helpers at the bottom of `*.service.ts` using `ResponseDto.create({ ... } satisfies ResponseDto)`. |

## 3. Hard Coding Conventions

- **ESM relative imports:** Always append `.js` to relative TypeScript imports (e.g., `import { UsersService } from './users.service.js';`). Never use `src/` or `@/` aliases.
- **Explicit DI:** Always annotate constructor parameters with `@Inject(ClassOrToken)` — never rely on implicit `emitDecoratorMetadata`.
- **Strict TypeScript:** Never use `any` (enforced by `.oxlintrc.json`) and never leave floating promises.
- **Authentication & Authorization:** Global `JwtAuthGuard` and `RolesGuard` run on every HTTP route in order. Use `@Public()` for open routes, `@Roles('admin', ...)` for role-restricted routes (critical roles `admin`, `moderator`, `staff` are verified live against PostgreSQL), and `@CurrentUser()` to inject `AuthenticatedUser`.
- **Pagination:** Use keyset pagination on `(created_at DESC, <id> DESC)` with paired `(after_created_at, after_id)` and `limit` (`1..50`, default `20`) via `src/shared/schemas/common.schemas.js` — never `LIMIT/OFFSET`.
- **Errors:** Throw `DomainError.*` (`src/shared/errors/index.js`) from services, repositories, and `domain/` so `GlobalExceptionFilter` maps categories to HTTP status codes consistently; never import or throw `HttpException` inside services, repositories, or `domain/`.
- **Logging & Secrets:** Inject `Logger` from `nestjs-pino`. Pass structured context first, message second (`this.logger.log({ userId }, '...')`). Never log passwords, OTPs, tokens, or raw credentials.
- **Configuration:** Read config via `ConfigurationService`, never directly from `process.env` inside modules.

## 4. Module Boundaries

Cross-module dependencies must match `test/support/module-boundaries.ts`:

- Allowed imports from another business module are **only** `<module>.facade.ts`, `<module>.module.ts`, or `public/*`.
- Never import another module's `internal/*` files.
- `platform/` and `shared/` code must never import from `modules/`.
- `identity` has zero outgoing dependencies; top-level `admin` sits above all domain modules so back-office features and dashboards remain cycle-free.

## 5. Workspace Skills (Load Before Editing)

- Implementing or modifying a feature endpoint/service/repo: load `.agents/skills/nuzulna-feature-slice/SKILL.md`.
- Writing or running unit, database, or e2e tests: load `.agents/skills/nuzulna-testing-and-verification/SKILL.md`.
- Creating SQL migrations or editing `prisma/schema.prisma`: load `.agents/skills/nuzulna-database-change/SKILL.md`.
