# Nuzulna Backend — Endpoint Creation Guide

This guide explains how to build any new HTTP endpoint in **Nuzulna Backend** so it integrates cleanly with all existing platform setups: **Routing & DTO Validation**, **Global Error Handling**, **Pino Structured Logging**, **OpenTelemetry Tracing**, **Swagger / OpenAPI**, **Prisma + PostgreSQL**, and **Modular Monolith Boundaries**.

For a working reference implementation, see `src/modules/identity/internal/auth/` (`POST /api/v1/auth/register`).

---

## 1. Request Lifecycle & Exact Execution Order

When the server starts (`src/main.ts`), `.env` is loaded, OpenTelemetry `initTracer()` hooks Node HTTP/Express, `validateEnv()` validates environment variables, Pino is attached (`app.useLogger`), the global `/api/v1` prefix is applied (`configureHttp`), and Swagger/OpenAPI (`docs/openapi.yml`) is built.

When an HTTP request arrives, code runs in this exact order:
1. **OpenTelemetry (`src/platform/telemetry/tracer.ts`)**: Starts the root HTTP span and sets `traceId` + `spanId` in `AsyncLocalStorage`.
2. **Pino HTTP Middleware (`src/platform/logger/logger.module.ts`)**: Reads/generates `x-request-id`, sets the `x-request-id` response header, attaches `traceId`/`spanId`, and redacts sensitive fields (`password`, `token`, `otp`, `authorization`, etc.).
3. **Global `ZodValidationPipe` (`src/platform/http/http.module.ts`)**: Automatically parses, trims/lowercases, and validates `@Body()`, `@Query()`, and `@Param()` DTOs before the controller runs (throws `ZodValidationException` on failure).
4. **Controller (`*.controller.ts`)**: Routes the request and delegates to the service.
5. **Service (`*.service.ts`)**: Opens a child OTel span (`TracingService.withSpan`), executes business logic, reads typed config (`ConfigurationService`), logs via `Logger`, and constructs the response DTO (`ResponseDto.create(...)`).
6. **Repository (`*.repository.ts`)**: Executes `PrismaService` queries/transactions and maps database constraint errors (`P2002`/`23505`, `23514`) to `DomainError`.
7. **Error Path (`src/platform/http/filters/global-exception.filter.ts`)**: Catches `ZodValidationException` (`400`), `DomainError` (`400`–`500`), `HttpException`, or unknown errors (`500`), attaches `traceId`, and responds with `{ statusCode, errorCode, message, details, timestamp, path, traceId }`.
8. **Success Path**: Ends spans, sends the JSON response, and `pino-http` logs `request completed` with status code and `responseTime`.

```mermaid
flowchart TD
    REQ["HTTP Client Request"] --> PREFIX["Global Prefix /api/v1 via configureHttp"]
    PREFIX --> OTEL["OpenTelemetry NodeSDK creates root HTTP span and traceId"]
    OTEL --> PINO["AppLoggerModule attaches x-request-id and redacts secrets"]
    PINO --> PIPE["Global ZodValidationPipe validates DTOs"]
    PIPE -->|Invalid DTO| FILTER["GlobalExceptionFilter formats JSON error with traceId"]
    PIPE -->|Valid DTO| CTRL["Feature Controller handles HTTP verb and status code"]
    CTRL --> SVC["Feature Service runs TracingService.withSpan and Logger"]
    SVC -->|Throws DomainError| FILTER
    SVC --> REPO["Feature Repository runs PrismaService queries and transactions"]
    REPO -->|Constraint error| FILTER
    REPO --> DB["PostgreSQL via PrismaPg adapter"]
    FILTER --> RES["HTTP Response with x-request-id"]
```

---

## 2. File Layout & Non-Negotiable Code Rules

### Folder Structure
Every feature belongs inside its owning domain module under `src/modules/<domain>/internal/<feature>/`:

```text
src/modules/identity/internal/auth/
├── auth.module.ts
├── auth.controller.ts
├── auth.service.ts
├── auth.repository.ts
├── dto/
│   ├── register.dto.ts
│   └── register.dto.spec.ts
├── domain/          # Optional pure helpers (crypto, state rules, no Nest imports)
├── ports/           # Optional interface + DI token for external adapters (mailer, storage)
└── specs/           # Unit tests alongside the classes they test
```

### Mandatory TypeScript, ESM & DI Conventions
1. **Explicit `.js` on ALL relative imports** (NodeNext ESM):
   ```typescript
   import { AuthenticationService } from './auth.service.js';
   import { DomainError } from '../../../../shared/errors/index.js';
   ```
2. **Explicit `@Inject(Token)` on EVERY constructor parameter**:
   Vitest/Vite/ESM strips or alters `design:paramtypes`, so always annotate constructor dependencies explicitly:
   ```typescript
   constructor(
     @Inject(AuthenticationRepository)
     private readonly repository: AuthenticationRepository,
     @Inject(TracingService)
     private readonly tracing: TracingService,
     @Inject(Logger)
     private readonly logger: Logger,
   ) {}
   ```
3. **Strict TypeScript & Oxlint rules**:
   - `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`
   - `typescript/no-explicit-any`: never use `any` (use `unknown` + type guards)
   - `typescript/no-floating-promises`: always `await` or explicitly handle every `Promise`
4. **Module Boundary Rule** (enforced by `npm run test:architecture`):
   - Never import another module's `internal/` files.
   - Cross-module communication goes strictly through `*.facade.ts` and `public/*.types.ts` according to the DAG in `test/support/module-boundaries.ts` (`identity` has zero business dependencies).

---

## 3. Step-by-Step Checklist to Create an Endpoint

### Step 1: Define Request & Response DTOs (`dto/*.dto.ts`)

Use **`zod`** + **`createZodDto`** from `nestjs-zod`. Because `ZodValidationPipe` is registered globally in `PlatformHttpModule`, any controller parameter typed with a `createZodDto` class is validated automatically before your controller method runs.

- Use `snake_case` property names to match the PostgreSQL schema and frontend API contract (`user_name`, `email`, `password`).
- Put normalization like `.trim()` and `.toLowerCase()` inside the Zod schema so `ZodValidationPipe` transforms inputs automatically before they reach the controller/service.
- Add `.describe(...)` so `setupOpenApi` emits clear Swagger documentation.

```typescript
// dto/register.dto.ts
import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';

export const RegisterSchema = z.object({
  user_name: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters')
    .max(50, 'Username must be at most 50 characters')
    .regex(/^\S+$/, 'Username cannot contain spaces')
    .describe('Unique case-insensitive username'),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Invalid email address')
    .max(255)
    .describe('User email address'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be at most 128 characters')
    .describe('Account password'),
});

export class RegisterDto extends createZodDto(RegisterSchema) {}

export const RegisterResponseSchema = z.object({
  user_id: z.string().describe('Database user ID'),
  user_name: z.string(),
  email: z.string().email(),
  role_type: z.enum(['standard', 'student', 'landlord', 'staff', 'moderator', 'admin']),
  account_status: z.enum([
    'pending_verification',
    'incomplete_profile',
    'active',
    'suspended',
    'deactivated',
  ]),
  created_at: z.string().datetime(),
});

export class RegisterResponseDto extends createZodDto(RegisterResponseSchema) {}
```

> **What happens on invalid input?**
> `ZodValidationPipe` throws `ZodValidationException`, and `GlobalExceptionFilter` automatically returns `400 Bad Request` with:
> ```json
> {
>   "statusCode": 400,
>   "errorCode": "VALIDATION_ERROR",
>   "message": "Validation failed",
>   "details": [
>     { "field": "email", "message": "Invalid email address", "rule": "invalid_format" }
>   ],
>   "timestamp": "...",
>   "path": "/api/v1/auth/register",
>   "traceId": "4bf92f3577b34da6a3ce929d0e0e4736"
> }
> ```

---

### Step 2: Implement Persistence in the Repository (`*.repository.ts`)

Inject **`PrismaService`** (exported globally by `DatabaseModule`).

- **Typed Prisma queries** work directly for standard CRUD and nested writes (`this.prisma.users.create`, `this.prisma.$transaction`).
- **Raw parameterized SQL** (`this.prisma.$queryRaw` / `this.prisma.$executeRaw`) is available whenever you need PostgreSQL-specific SQL (keyset pagination, JSONB merge patch, complex joins). Never concatenate strings into SQL.
- **Map database constraint errors to `DomainError`** inside one small inline `map<Feature>PersistenceError(error)` helper in `<feature>.repository.ts` using `parsePrismaError(error)` (`src/platform/database/prisma-error.mapper.js`). Keep it as plain `if` checks—do not split out `*-error.policies.ts` files or declarative policy objects:

| `parsePrismaError(error).kind` | Underlying Code(s) | Map To |
| --- | --- | --- |
| `'UNIQUE'` | `P2002` / SQLSTATE `23505` | `DomainError.conflict(...)` (check `dbError.target` only when distinguishing fields like `email` vs `user_name`) |
| `'FOREIGN_KEY'` | `P2003` / SQLSTATE `23503` | `DomainError.notFound(...)` or `DomainError.validation(...)` |
| `'NOT_FOUND'` | `P2025` | `DomainError.notFound(...)` |
| `'CHECK'` | SQLSTATE `23514` | `DomainError.validation(...)` |

> **Rule of thumb:** Any error where `parsePrismaError(error)` returns `null` (connection issues, unexpected runtime failures) should simply be rethrown (`throw error`) so `GlobalExceptionFilter` logs it and returns a safe `500 INTERNAL_SERVER_ERROR`. For a live reference, see `mapAuthPersistenceError` in `src/modules/identity/internal/auth/auth.repository.ts`.

---

### Step 3: Orchestrate Business Logic, Tracing & Logging in the Service (`*.service.ts`)

Services own business rules, orchestration, tracing spans, structured logs, and `DomainError` throws. Services **never** touch HTTP `req`/`res` or import `@nestjs/common` `HttpException` classes for business errors.

#### 3a. OpenTelemetry Tracing (`TracingService`)
`TracingService` is `@Global()` via `TelemetryModule`:
- Wrap the main operation in `this.tracing.withSpan('ServiceName.methodName', async () => { ... })`.
- Attach **non-PII, non-secret** diagnostic tags using `this.tracing.setAttributes({ ... })`.
- Any thrown error is automatically recorded on the span with `SpanStatusCode.ERROR` and rethrown.

#### 3b. Structured Logging (`Logger` from `nestjs-pino`)
`AppLoggerModule` is `@Global()`:
- Inject `Logger` from `'nestjs-pino'` (never use `console.log` or Nest's default `Logger`).
- Pass the **context object FIRST** and the **message string SECOND**:
  ```typescript
  this.logger.log({ userId, accountStatus }, 'User registered; email verification pending');
  ```
- `traceId`, `spanId`, and `x-request-id` are injected automatically on every log line.
- **Security rule:** Never log `password`, `password_hash`, raw `otp`, `code_hash`, or `refresh_token`! HTTP request redaction in `src/platform/logger/logger.module.ts` already masks `req.headers.authorization`, `req.headers.cookie`, `req.body.password`, `req.body.new_password`, `req.body.current_password`, `req.body.token`, `req.body.refresh_token`, and `req.body.otp`.

#### 3c. Global Error Handling (`DomainError`)
Throw `DomainError` from `src/shared/errors/index.ts`. `GlobalExceptionFilter` automatically maps categories to HTTP status codes and includes `traceId`, `path`, and `timestamp`:

| Factory Method | HTTP Status |
| --- | --- |
| `DomainError.validation(code, msg, meta)` | `400 Bad Request` |
| `DomainError.unauthorized(code, msg, meta)` | `401 Unauthorized` |
| `DomainError.forbidden(code, msg, meta)` | `403 Forbidden` |
| `DomainError.notFound(code, msg, meta)` | `404 Not Found` |
| `DomainError.conflict(code, msg, meta)` | `409 Conflict` |
| `DomainError.internal(code, msg, meta)` | `500 Internal Server Error` |

Unhandled non-`DomainError` exceptions are caught by `GlobalExceptionFilter`, logged via Pino with `traceId`, and returned as a safe `500 INTERNAL_SERVER_ERROR` (with stack details omitted in `NODE_ENV=production`).

#### 3d. Constructing the Response DTO
Every `createZodDto` class exposes a static `.create(input)` method. Pair it with `satisfies` to get both IDE autocomplete / compile-time field checking and runtime Zod stripping:
```typescript
return RegisterResponseDto.create({
  user_id: userId,
  user_name: created.user_name,
  email: created.email,
  role_type: created.role_type,
  account_status: created.account_status,
  created_at: created.created_at.toISOString(),
} satisfies RegisterResponseDto);
```

---

### Step 4: Expose the Route in the Controller (`*.controller.ts`)

Controllers only define HTTP routing, status codes, DTO binding, and Swagger metadata:

```typescript
import { Body, Controller, HttpCode, HttpStatus, Inject, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AuthenticationService } from './auth.service.js';
import { RegisterDto, RegisterResponseDto } from './dto/register.dto.js';

@ApiTags('Identity - Authentication')
@Controller('auth') // Global prefix 'api/v1' makes this /api/v1/auth/*
export class AuthenticationController {
  constructor(
    @Inject(AuthenticationService)
    private readonly service: AuthenticationService,
  ) {}

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Register a new user with email and password' })
  @ApiResponse({ status: 201, type: RegisterResponseDto, description: 'User registered' })
  @ApiResponse({ status: 400, description: 'Validation failed' })
  @ApiResponse({ status: 409, description: 'Email or username already exists' })
  async register(@Body() dto: RegisterDto): Promise<RegisterResponseDto> {
    return this.service.register(dto);
  }
}
```

- For protected endpoints, add `@ApiBearerAuth('JWT-auth')` (matching the security scheme name in `src/platform/http/openapi/openapi.setup.ts`) and your auth guard.
- When you start the server (`npm run start:dev`) or run `npm run openapi:generate`, `docs/openapi.yml` and `/api/docs` (Swagger UI) update automatically.

---

### Step 5: Wire Module Dependencies (`*.module.ts`)

Register controllers, services, repositories, and port bindings in the sub-module's `@Module(...)`:
- If you define an external adapter behind a port (like `VERIFICATION_EMAIL_PORT`), provide `{ provide: VERIFICATION_EMAIL_PORT, useClass: DevVerificationEmailAdapter }`.
- Only export providers that the parent domain module (`IdentityModule`) needs to wire into its `*.facade.ts`.

---

### Step 6: Test & Verify

1. **Unit tests (`*.spec.ts`)**:
   - DTO validation schema tests (valid + invalid cases)
   - Domain helper tests (crypto, pure rules)
   - Service tests (mock repository/ports; verify `TracingService.withSpan`, `Logger.log`, and `DomainError` behavior)
   - Repository tests (verify Prisma calls + `P2002` / `23505` error mapping)
   - Controller tests (delegation)
2. **E2E tests (`test/app.e2e-spec.ts`)**:
   - Verify global prefix `/api/v1`, `ZodValidationPipe` + `GlobalExceptionFilter` `400` response format, and `x-request-id` propagation.
3. **Database integration tests (`test/database/*.db-spec.ts`)**:
   - Use `inRollbackTransaction` from `test/database/support/db.ts` to verify constraints against live PostgreSQL without persisting test data.
4. **Full quality gates**:
   ```bash
   npm run typecheck
   npm run lint
   npm run format:check
   npm test
   npm run test:e2e
   npm run openapi:generate
   npm run build
   ```
