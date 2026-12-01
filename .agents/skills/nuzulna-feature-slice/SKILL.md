---
name: nuzulna-feature-slice
description: >-
  Enforces the single unified vertical-slice structure (dto, controller, service,
  repository, module) for implementing any business operation in nuzulna-backend.
  Use whenever creating or modifying endpoints, DTOs, services, repositories,
  or module facades under src/modules/.
---

# Nuzulna Feature Slice

Follow this exact 5-step sequence for every feature slice so code stays simple, compact, and easy for one developer to maintain. For copy-pasteable starter code, read [slice-template.md](./examples/slice-template.md).

## Target Structure

Work inside the existing internal slice folder `src/modules/<module>/internal/<feature>/`:

- `dto/<resource>.dto.ts` — grouped request and response Zod schemas + `createZodDto(...)` classes (e.g., `dto/users.dto.ts`; do not create one file per endpoint)
- `<feature>.types.ts` — repository `Input`/`Record` and service workflow interfaces (keeps `*.service.ts` and `*.repository.ts` compact)
- `<feature>.repository.ts` — `PrismaService` queries + inline DB error mapping
- `<feature>.service.ts` — business rules, `Logger`, `DomainError` (skip `TracingService.withSpan` on simple endpoints)
- `<feature>.controller.ts` — thin HTTP handlers + `@nestjs/swagger` decorators
- `<feature>.module.ts` — module providers, port bindings, exports

Add `domain/*.ts` only when a slice has substantial pure, framework-agnostic functions (zero `@nestjs/*` imports), and `ports/*.port.ts` only for external side effects (e.g., email, storage). Do **not** add `use-cases/`, `mappers/`, `helpers/`, `factories/`, `validators/`, `.gitkeep` placeholders, or extra files when code fits cleanly in the core slice files.

## Implementation Steps (In Order)

### 1. Define DTOs (`dto/<resource>.dto.ts`)
- Group related schemas/DTOs into a shared resource file (e.g., `dto/users.dto.ts`) instead of one file per endpoint.
- Define `<Operation>Schema = z.object({ ... })` and `export class <Operation>Dto extends createZodDto(<Operation>Schema) {}`.
- Define `<Operation>ResponseSchema` and `<Operation>ResponseDto` in the same file.
- Use `snake_case` field names for JSON request/response payloads, clear validation messages, and `.describe(...)` on every field for OpenAPI generation.
- Never use `class-validator` or `class-transformer`.

### 2. Define Types & Implement Repository (`<feature>.types.ts` + `<feature>.repository.ts`)
- Put explicit `readonly` TypeScript interfaces for inputs and selected output records (`<Op>Input`, `<Op>Record`) in `<feature>.types.ts` so `<feature>.repository.ts` and `<feature>.service.ts` remain compact.
- Inject `PrismaService` explicitly: `@Inject(PrismaService) private readonly prisma: PrismaService`.
- Always specify `select: { ... }` on Prisma queries; never return unprojected full table rows by accident.
- Wrap persistence errors in one inline `map<Feature>PersistenceError(error: unknown): never` helper inside `<feature>.repository.ts` using `parsePrismaError(error)` (`../../../../platform/database/prisma-error.mapper.js`). Use plain `if` checks over `dbError.kind` (`UNIQUE`, `FOREIGN_KEY`, `CHECK`, `NOT_FOUND`) and `dbError.target` to throw `DomainError.conflict`, `DomainError.validation`, or `DomainError.notFound`, and rethrow unknown errors unchanged (`throw error`). Never create `*-error.policies.ts` files or policy DSL objects.

### 3. Implement Service (`<feature>.service.ts`)
- Inject only needed dependencies explicitly with `@Inject(...)` (`Repository`, `Logger`, and any `ConfigurationService` or `PORT_TOKEN`).
- Do **not** wrap simple CRUD or single-step methods in `TracingService.withSpan(...)` (OpenTelemetry HTTP auto-instrumentation already traces requests). Use `TracingService.withSpan` only for complex multi-step workflows that benefit from child spans.
- Throw `DomainError.*` for all business-rule failures; never import or throw `HttpException`.
- Log lifecycle outcomes via `this.logger.log({ ... }, '...')` and never include passwords, OTPs, raw tokens, or secrets in logs or trace attributes.

### 4. Implement Controller (`<feature>.controller.ts`)
- Decorate the class with `@ApiTags('<Module> - <Feature>')` and `@Controller('<route-prefix>')` (global prefix `api/v1` is applied automatically by `configureHttp`).
- Decorate each handler with `@Post`/`@Get`/`@Patch`/`@Delete`, `@HttpCode(HttpStatus.XXX)`, `@ApiOperation({ summary: '...' })`, and `@ApiResponse(...)` for success and error statuses (`400`, `401`, `403`, `404`, `409`).
- Delegate directly: `return this.service.<method>(dto);`. Keep controllers free of business logic, database calls, and `try/catch` blocks (`ZodValidationPipe` and `GlobalExceptionFilter` handle validation and `DomainError` mapping globally).

### 5. Wire Module & Cross-Module Facade
- Register `<Feature>Controller`, `<Feature>Service`, `<Feature>Repository`, and any `{ provide: TOKEN, useClass: Adapter }` in `<feature>.module.ts`.
- Ensure `<module>.module.ts` imports `<Feature>Module`.
- If another business module needs this functionality, check `test/support/module-boundaries.ts` for allowed dependency direction and expose a typed method on `src/modules/<module>/<module>.facade.ts` (exporting any small cross-module types directly from `*.facade.ts`, or `public/<module>.types.ts` only when needed). Never import across `internal/`.

## Verification

1. Run `npm run typecheck && npm run lint && npm run format:check`.
2. Run unit, architecture, and e2e checks via `npm run check`.
3. When endpoints/DTOs change, regenerate `docs/openapi.yml` with `npm run openapi:generate` if required by the task.
