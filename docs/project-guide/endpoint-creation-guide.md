# Nuzulna Backend — Endpoint Creation Guide

This guide explains how to build any new HTTP endpoint in **Nuzulna Backend** following the exact conventions used in `src/modules/identity/` (`auth`, `users`) and `src/modules/admin/` (`management`).

---

## 1. Request Lifecycle & Execution Order

When an HTTP request arrives under `/api/v1/*`, it flows through the platform in this exact order:

1. **OpenTelemetry (`src/platform/telemetry/tracer.ts`)**: Starts the root HTTP span and attaches `traceId` + `spanId`.
2. **Pino HTTP Middleware (`src/platform/logger/logger.module.ts`)**: Propagates/generates `x-request-id`, attaches `traceId`/`spanId`, uses compact `req`/`res` serializers (`{ id, method, url }` and `{ statusCode }`), `quietReqLogger: true`, and redacts sensitive fields.
3. **Global `JwtAuthGuard` (`src/modules/identity/internal/auth/guards/jwt-auth.guard.ts`)**: Skips routes/controllers marked `@Public()`; otherwise validates the Bearer JWT and attaches `request.user` (`AuthenticatedUser`) for `@CurrentUser()`.
4. **Global `RolesGuard` (`src/modules/identity/internal/auth/guards/roles.guard.ts`)**: Checks `@Roles(...)` against the JWT role first (fast-fail `403 INSUFFICIENT_ROLE`); for critical roles (`admin`, `moderator`, `staff`), verifies active account status and the single matching subtype table live in PostgreSQL.
5. **Global `ZodValidationPipe` (`src/platform/http/http.module.ts`)**: Parses, normalizes (`.trim()`, `.toLowerCase()`), coerces (`z.coerce.number()`), and validates `@Body()`, `@Query()`, and `@Param()` DTOs.
6. **Controller (`*.controller.ts`)**: Thin HTTP adapter — passes `@CurrentUser()` and validated DTOs straight to the service.
7. **Service (`*.service.ts`)**: Converts `snake_case` DTOs into `camelCase` `*Input` objects, enforces business rules (`DomainError.*`), calls the repository, logs structured non-secret context via `Logger`, and maps `*Record` -> `ResponseDto.create(...)`.
8. **Repository (`*.repository.ts`)**: Runs `PrismaService` queries with explicit `select` projections (`satisfies Prisma.<model>Select`), keyset pagination, and inline `map<Feature>PersistenceError(error)`.
9. **GlobalExceptionFilter (`src/platform/http/filters/global-exception.filter.ts`)**: Formats `ZodValidationException` (`400`), `DomainError` (`400`–`500`), `HttpException`, Multer errors, or unexpected `500`s into `{ statusCode, errorCode, message, details, timestamp, path, traceId }`.

```mermaid
flowchart TD
    REQ["HTTP Request (/api/v1/*)"] --> OTEL["OpenTelemetry Root Span (traceId, spanId)"]
    OTEL --> PINO["Pino HTTP Middleware (x-request-id, compact serializers)"]
    PINO --> JWT["Global JwtAuthGuard (@Public bypass or Bearer JWT -> request.user)"]
    JWT -->|401| FILTER["GlobalExceptionFilter"]
    JWT --> ROLES["Global RolesGuard (@Roles check + live DB check for admin/mod/staff)"]
    ROLES -->|403| FILTER
    ROLES --> PIPE["Global ZodValidationPipe (@Body, @Query, @Param)"]
    PIPE -->|400| FILTER
    PIPE --> CTRL["Controller (thin HTTP adapter)"]
    CTRL --> SVC["Service (DTO -> *Input, rules, Logger, *Record -> ResponseDto)"]
    SVC -->|DomainError| FILTER
    SVC --> REPO["Repository (PrismaService explicit select + inline error mapper)"]
    REPO -->|Constraint Error| FILTER
    REPO --> DB["PostgreSQL"]
    FILTER --> RES["HTTP Response with x-request-id"]
```

---

## 2. File Layout & Typing / Casing Conventions

### Unified Vertical Slice Layout
Every feature lives under `src/modules/<domain>/internal/<feature>/`:

```text
src/modules/<domain>/internal/<feature>/
├── dto/
│   └── <resource>.dto.ts         # Grouped Zod schemas + createZodDto() classes
├── <feature>.types.ts            # *Input (camelCase) & *Record (snake_case) interfaces
├── <feature>.repository.ts       # PrismaService queries + inline error mapper
├── <feature>.service.ts          # Business rules, Logger, to<Resource>Response() mappers
├── <feature>.controller.ts       # Thin HTTP routes + @Roles/@Public/@CurrentUser + Swagger
├── <feature>.module.ts           # NestJS providers/controllers/exports
├── specs/                        # *.controller.spec.ts, *.service.spec.ts, *.repository.spec.ts
├── domain/                       # Optional: pure TS helpers (no @nestjs/* imports)
└── ports/                        # Optional: external adapter ports (email, storage)
```

### Casing & Type Mapping Across Layers

| Layer | Casing | Types & Rules |
| :--- | :--- | :--- |
| **HTTP Wire (`dto/*.dto.ts`)** | `snake_case` (`user_id`, `min_salary`, `after_created_at`) — route `@Param()` uses `camelCase` (`userId`, `staffId`) | String IDs (`^[1-9]\d*$`), ISO datetimes, `YYYY-MM-DD` dates, Prisma enums from `src/generated/prisma/enums.js`. Use `z.coerce.number()` for query numbers. |
| **Service -> Repository (`*Input`)** | `camelCase` (`userId`, `minSalary`, `afterCreatedAt`) | `bigint`, `Date`, Prisma enums. Optional fields declared as `readonly foo?: T \| undefined;` (for `exactOptionalPropertyTypes: true`). Pass optional fields via conditional spreads `...(query.x !== undefined ? { x: ... } : {})`. |
| **Repository -> Service (`*Record`)** | `snake_case` (`user_id`, `created_at`) | Matches the exact Prisma `select` projection (`const *_SELECT = { ... } satisfies Prisma.<model>Select`). |
| **Service -> HTTP (`*ResponseDto`)** | `snake_case` (`user_id`, `created_at`) | Mapped in small `to<Resource>Response(...)` functions at the bottom of `*.service.ts` via `ResponseDto.create({ ... } satisfies ResponseDto)`. |

### Mandatory TypeScript, ESM & Boundary Rules
1. **Explicit `.js` on all relative imports** (`import { UsersService } from './users.service.js';`). Never use `src/` or `@/` aliases.
2. **Explicit `@Inject(Token)`** on every constructor parameter.
3. **Strict TypeScript + Oxlint**: no `any`, no floating promises, `exactOptionalPropertyTypes: true`, `noUncheckedIndexedAccess: true`.
4. **Module Boundaries (`test/support/module-boundaries.ts`)**: cross-module imports may only target `*.facade.ts`, `*.module.ts`, or `public/*`. Never import another module's `internal/*`.

---

## 3. Step-by-Step Checklist

### Step 1: DTOs (`dto/<resource>.dto.ts`)
- Group related request, query, param, and response schemas in one file.
- Add `.describe(...)` on fields for Swagger/OpenAPI.
- For `@Query()` params: remember Express delivers query strings as `string` — use `z.coerce.number()` for numbers and `z.enum(['true', 'false']).transform((v) => v === 'true')` for booleans.
- For cross-field validation (keyset cursor pairs, `min_salary <= max_salary`), chain `.refine(..., { message, path: ['field_name'] })`.

### Step 2: Types & Repository (`<feature>.types.ts` + `<feature>.repository.ts`)
- Define `readonly` `*Input` (`camelCase`) and `*Record` (`snake_case`) interfaces in `<feature>.types.ts`.
- Inject `PrismaService` and use explicit `const *_SELECT = { ... } satisfies Prisma.<model>Select` projections so secrets (`password_hash`) are never fetched.
- For optional `where` clauses, omit `where` when empty: `...(filters.length > 0 ? { where: { AND: filters } } : {})`.
- Use keyset pagination on `(created_at DESC, <id> DESC)` with `take: input.limit + 1` — never `LIMIT/OFFSET`.
- Map DB errors in one inline `map<Feature>PersistenceError(error: unknown): never` helper using `parsePrismaError(error)`:

| `parsePrismaError(error).kind` | Underlying Code(s) | Map To |
| :--- | :--- | :--- |
| `'UNIQUE'` | `P2002` / `23505` | `DomainError.conflict(...)` (inspect `dbError.target` for field-specific codes) |
| `'FOREIGN_KEY'` | `P2003` / `23503` | `DomainError.notFound(...)` or `DomainError.conflict(...)` (on delete restrict) |
| `'NOT_FOUND'` | `P2025` | `DomainError.notFound(...)` |
| `'CHECK'` | `23514` | `DomainError.validation(...)` |

Rethrow unknown errors (`throw error`) so `GlobalExceptionFilter` logs them and returns a safe `500`.

### Step 3: Service (`<feature>.service.ts`)
- Inject only needed dependencies (`Repository`, `Logger`, optional `ConfigurationService` / ports).
- Do **not** wrap simple CRUD/single-step methods in `TracingService.withSpan(...)` — reserve manual spans for complex multi-step workflows.
- Convert DTOs (`snake_case` strings) -> `*Input` (`camelCase`, `bigint`, `Date`) and enforce domain rules with `DomainError.*` (never `HttpException`).
- Log via `this.logger.log({ ... }, 'message')` (context first, message second) — never log passwords, OTPs, or tokens.
- Convert `*Record` -> `ResponseDto.create({ ... } satisfies ResponseDto)` via small `to<Resource>Response(...)` helpers.

### Step 4: Controller (`<feature>.controller.ts`)
- Annotate with `@ApiTags(...)`, `@ApiBearerAuth('JWT-auth')`, `@Roles(...)` (or `@Public()`), and `@Controller('<prefix>')`.
- Use `@CurrentUser()` to inject `AuthenticatedUser`.
- Keep handlers thin — delegate straight to `this.service.<method>(...)` with no business logic or `try/catch`.

### Step 5: Wire Module (`<feature>.module.ts`)
- Register controller, service, repository, and any port adapters, then import `<Feature>Module` in the parent domain module.

### Step 6: Test & Verify
```powershell
npm run typecheck
npm run lint
npm test
npm run test:e2e
npm run openapi:generate
npm run build
```
