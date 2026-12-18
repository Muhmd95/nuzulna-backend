---
name: nuzulna-feature-slice
description: >-
  Enforces the single unified vertical-slice structure (dto, controller, service,
  repository, module) for implementing any business operation in nuzulna-backend.
  Use whenever creating or modifying endpoints, DTOs, services, repositories,
  or module facades under src/modules/.
---

# Nuzulna Feature Slice

Follow this exact 5-step sequence and typing/casing convention (matching `identity` and `admin`) so code stays compact, strictly typed, and uniform. Only read [slice-template.md](./examples/slice-template.md) when scaffolding a brand-new slice from scratch — skip it on edits to existing slices.

## Target Structure

Work inside `src/modules/<module>/internal/<feature>/`:

- `dto/<resource>.dto.ts` — grouped request/query/param/response Zod schemas + `createZodDto(...)` classes
- `<feature>.types.ts` — repository `*Input` (`camelCase`) and `*Record` (`snake_case`) interfaces
- `<feature>.repository.ts` — `PrismaService` queries with explicit `satisfies Prisma.<model>Select` + inline error mapping
- `<feature>.service.ts` — business rules, DTO -> `*Input` and `*Record` -> `*ResponseDto` mapping, `Logger`, `DomainError`
- `<feature>.controller.ts` — thin HTTP handlers + `@Roles`/`@Public`/`@CurrentUser` + `@nestjs/swagger` decorators
- `<feature>.module.ts` — module providers, port bindings, exports
- `specs/` — co-located `*.controller.spec.ts`, `*.service.spec.ts`, `*.repository.spec.ts`

Add `domain/*.ts` only for substantial pure TS logic (zero `@nestjs/*` imports) and `ports/*.port.ts` only for external side effects (email, storage). Do **not** add `use-cases/`, `mappers/`, `helpers/`, `factories/`, `validators/`, `.gitkeep` placeholders, or extra layers.

## Request Flow & Naming / Typing Contract

```text
HTTP Request
  -> OpenTelemetry root span (traceId, spanId)
  -> Pino HTTP middleware (x-request-id, compact req/res serializers, secret redaction)
  -> Global JwtAuthGuard (skips @Public(); verifies Bearer JWT -> request.user)
  -> Global RolesGuard (checks @Roles(); verifies admin/moderator/staff live in DB)
  -> Global ZodValidationPipe (parses/coerces/validates @Body, @Query, @Param DTOs)
  -> Controller (thin delegation, passes @CurrentUser() + validated DTOs)
  -> Service (converts snake_case DTO -> camelCase *Input, runs rules, logs, maps *Record -> snake_case ResponseDto)
  -> Repository (explicit Prisma select, keyset pagination, inline map<Feature>PersistenceError)
  -> GlobalExceptionFilter (formats ZodValidationException / DomainError / 500 with traceId)
```

| Layer | Casing | Types |
| :--- | :--- | :--- |
| **DTOs (`dto/*.dto.ts`)** | `snake_case` (except route `@Param()` like `userId`, `staffId`) | JSON strings for BigInt IDs (`^[1-9]\d*$`), ISO datetimes, `YYYY-MM-DD` dates, Prisma enums |
| **Repo `*Input` (`*.types.ts`)** | `camelCase` | `bigint`, `Date`, Prisma enums; optionals as `readonly x?: T \| undefined;` |
| **Repo `*Record` (`*.types.ts`)** | `snake_case` | Mirrors exact Prisma `select` projection (`bigint`, `Date`, `Decimal`) |
| **Response DTO (`*.dto.ts`)** | `snake_case` | Built via `ResponseDto.create({ ... } satisfies ResponseDto)` in `to<Resource>Response(...)` |

## Implementation Steps (In Order)

### 1. Define DTOs (`dto/<resource>.dto.ts`)
- Group related schemas/DTOs in one file per resource (`dto/users.dto.ts`, `dto/management.dto.ts`).
- Define `<Operation>Schema = z.object({ ... })` and `export class <Operation>Dto extends createZodDto(<Operation>Schema) {}`.
- Use `snake_case` for body/query/response fields and `.describe(...)` on fields for Swagger/OpenAPI.
- For `@Query()` params: Express delivers all query values as strings — use `z.coerce.number()` for numeric filters (`limit`, `min_salary`, `max_salary`) and `z.enum(['true', 'false']).transform((v) => v === 'true')` for booleans.
- For cross-field validation (keyset cursor pairs, `min_salary <= max_salary`), chain `.refine(predicate, { message: '...', path: ['field_name'] })`.
- Import DB enums from `src/generated/prisma/enums.js` (never duplicate string unions by hand).
- Never use `class-validator` or `class-transformer`.

### 2. Define Types & Implement Repository (`<feature>.types.ts` + `<feature>.repository.ts`)
- Put `readonly` `*Input` (`camelCase`) and `*Record` (`snake_case`) interfaces in `<feature>.types.ts`. Include `| undefined` on optional properties to satisfy `exactOptionalPropertyTypes: true`.
- Inject `PrismaService` explicitly: `@Inject(PrismaService) private readonly prisma: PrismaService`.
- Define explicit `const <MODEL>_SELECT = { ... } satisfies Prisma.<model>Select` constants; never return unprojected full rows or secrets (`password_hash`).
- For optional `where` clauses, omit `where` when empty (`...(filters.length > 0 ? { where: { AND: filters } } : {})`) to satisfy `exactOptionalPropertyTypes: true`.
- For list queries, use keyset pagination (`take: input.limit + 1`, `orderBy: [{ created_at: 'desc' }, { <id>: 'desc' }]`) — never `OFFSET`.
- Wrap DB errors in one inline `map<Feature>PersistenceError(error: unknown): never` helper using `parsePrismaError(error)` (`../../../../platform/database/prisma-error.mapper.js`). Use plain `if` checks over `dbError.kind` (`UNIQUE`, `FOREIGN_KEY`, `CHECK`, `NOT_FOUND`) and `dbError.target`, and rethrow unknown errors unchanged (`throw error`).

### 3. Implement Service (`<feature>.service.ts`)
- Inject only needed dependencies explicitly with `@Inject(...)` (`Repository`, `Logger`, and any `ConfigurationService` or port token).
- Do **not** wrap simple CRUD/single-step methods in `TracingService.withSpan(...)` (OpenTelemetry HTTP auto-instrumentation already traces requests).
- Convert `snake_case` DTOs into `camelCase` `*Input` objects using conditional spreads (`...(query.search !== undefined ? { search: query.search } : {})`) and convert string IDs/dates (`BigInt(...)`, `new Date(...)`).
- Throw `DomainError.*` for all business-rule failures; never import or throw `HttpException`.
- Log lifecycle outcomes via `this.logger.log({ ... }, '...')` (context first, message second) and never log passwords, OTPs, raw tokens, or secrets.
- Map `*Record` outputs to `*ResponseDto` via compact `to<Resource>Response(...)` functions at the bottom of `<feature>.service.ts` using `ResponseDto.create({ ... } satisfies ResponseDto)`.

### 4. Implement Controller (`<feature>.controller.ts`)
- Decorate the class with `@ApiTags('<Tag>')`, `@ApiBearerAuth('JWT-auth')` (for protected routes), `@Roles(...)` (when role-restricted), and `@Controller('<route-prefix>')` (global prefix `api/v1` is applied automatically).
- Use `@Public()` for open endpoints and `@CurrentUser() actor: AuthenticatedUser` when the service needs the caller identity. Method-level `@Roles(...)` overrides class-level `@Roles(...)`.
- Decorate each handler with `@Post`/`@Get`/`@Patch`/`@Delete`, `@HttpCode(HttpStatus.XXX)`, `@ApiOperation({ summary: '...' })`, `@ApiParam(...)`, and `@ApiResponse(...)`.
- Delegate directly: `return this.service.<method>(...);`. Keep controllers free of business logic, DB calls, and `try/catch`.

### 5. Wire Module & Cross-Module Boundaries
- Register `<Feature>Controller`, `<Feature>Service`, `<Feature>Repository`, and any port bindings in `<feature>.module.ts`.
- Import `<Feature>Module` in its parent `<module>.module.ts`.
- Cross-module imports may only target `<module>.facade.ts`, `<module>.module.ts`, or `public/*` (matching `test/support/module-boundaries.ts`). Never import another module's `internal/*`.

## Verification

1. While iterating, run targeted checks: `npx vitest run <changed-spec>` and `npm run typecheck`.
2. Before finishing, run `npm run check` once as the final gate (and `npm run openapi:generate` when endpoints/DTOs change).
