---
name: nuzulna-feature-slice
description: >-
  Enforces the single unified vertical-slice structure (dto, controller, service,
  repository, module) for implementing any business operation in nuzulna-backend.
  Use whenever creating or modifying endpoints, DTOs, services, repositories,
  or module facades under src/modules/.
---

# Nuzulna Feature Slice

Follow this exact 5-step sequence for every feature slice so code written by hand and code written by agents stay identical. For copy-pasteable starter code, read [slice-template.md](./examples/slice-template.md).

## Target Structure

Work inside the existing internal slice folder `src/modules/<module>/internal/<feature>/`:

- `dto/<operation>.dto.ts` — request and response Zod schemas + `createZodDto(...)` classes
- `<feature>.repository.ts` — `PrismaService` queries + `Input`/`Record` interfaces + DB error mapping
- `<feature>.service.ts` — business rules, `TracingService.withSpan`, `Logger`, `DomainError`
- `<feature>.controller.ts` — thin HTTP handlers + `@nestjs/swagger` decorators
- `<feature>.module.ts` — module providers, port bindings, exports

Add `<feature>.types.ts` when a slice has multiple repository/service interfaces to keep `*.repository.ts` and `*.service.ts` clean. Add `domain/*.ts` only for pure, framework-agnostic functions (zero `@nestjs/*` imports). Add `ports/*.port.ts` only for external side effects (e.g., email, payment, storage). Do **not** add `use-cases/`, `mappers/`, `helpers/`, `factories/`, or `validators/`.

## Implementation Steps (In Order)

### 1. Define DTOs (`dto/<operation>.dto.ts`)
- Define `<Operation>Schema = z.object({ ... })` and `export class <Operation>Dto extends createZodDto(<Operation>Schema) {}`.
- Define `<Operation>ResponseSchema` and `<Operation>ResponseDto` in the same file.
- Use `snake_case` field names for JSON request/response payloads, clear validation messages, and `.describe(...)` on every field for OpenAPI generation.
- Never use `class-validator` or `class-transformer`.

### 2. Implement Repository (`<feature>.repository.ts`)
- Define explicit `readonly` TypeScript interfaces for inputs and selected output records (`<Op>Input`, `<Op>Record`).
- Inject `PrismaService` explicitly: `@Inject(PrismaService) private readonly prisma: PrismaService`.
- Always specify `select: { ... }` on Prisma queries; never return unprojected full table rows by accident.
- Wrap persistence errors in a local `map<Feature>PersistenceError(error: unknown): never` helper that maps Prisma (`P2002`, `P2003`, `P2025`) and PostgreSQL (`23505`, `23514`, `23503`) codes to `DomainError.conflict`, `DomainError.validation`, or `DomainError.notFound`, and rethrows unknown errors.

### 3. Implement Service (`<feature>.service.ts`)
- Inject dependencies explicitly with `@Inject(...)` (`Repository`, `ConfigurationService`, `TracingService`, `Logger`, and any `PORT_TOKEN`).
- Wrap each public method in `this.tracing.withSpan('<Feature>Service.<method>', async () => { ... })` and set non-sensitive span attributes via `this.tracing.setAttributes(...)`.
- Throw `DomainError.*` for all business-rule failures; never import or throw `HttpException`.
- Log lifecycle outcomes via `this.logger.log({ ... }, '...')` and never include passwords, OTPs, raw tokens, or secrets in logs or trace attributes.

### 4. Implement Controller (`<feature>.controller.ts`)
- Decorate the class with `@ApiTags('<Module> - <Feature>')` and `@Controller('<route-prefix>')` (global prefix `api/v1` is applied automatically by `configureHttp`).
- Decorate each handler with `@Post`/`@Get`/`@Patch`/`@Delete`, `@HttpCode(HttpStatus.XXX)`, `@ApiOperation({ summary: '...' })`, and `@ApiResponse(...)` for success and error statuses (`400`, `401`, `403`, `404`, `409`).
- Delegate directly: `return this.service.<method>(dto);`. Keep controllers free of business logic, database calls, and `try/catch` blocks (`ZodValidationPipe` and `GlobalExceptionFilter` handle validation and `DomainError` mapping globally).

### 5. Wire Module & Cross-Module Facade
- Register `<Feature>Controller`, `<Feature>Service`, `<Feature>Repository`, and any `{ provide: TOKEN, useClass: Adapter }` in `<feature>.module.ts`.
- Ensure `<module>.module.ts` imports `<Feature>Module`.
- If another business module needs this functionality, check `test/support/module-boundaries.ts` for allowed dependency direction and expose a typed method on `src/modules/<module>/<module>.facade.ts` using types from `src/modules/<module>/public/<module>.types.ts`. Never import across `internal/`.

## Verification

1. Run `npm run typecheck && npm run lint && npm run format:check`.
2. Run unit, architecture, and e2e checks via `npm run check`.
3. When endpoints/DTOs change, regenerate `docs/openapi.yml` with `npm run openapi:generate` if required by the task.
