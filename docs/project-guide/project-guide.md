# Nuzulna Backend — Complete Codebase, Architecture & Conventions Guide

Welcome to the comprehensive reference guide for the **Nuzulna Backend** codebase. This document details the architectural principles, NestJS & TypeScript conventions, runtime mechanics, and provides an exhaustive file-by-file breakdown of every file in the repository.

---

## Table of Contents

1. [Architectural Overview & Foundational Principles](#1-architectural-overview--foundational-principles)
   - [Modular Monolith Architecture](#modular-monolith-architecture)
   - [Layered Pattern: Controller → Service → Repository](#layered-pattern-controller--service--repository)
   - [Dependency Inversion & Construction Injection](#dependency-inversion--construction-injection)
   - [Encapsulation: Internal Modules vs Public Contracts & Facades](#encapsulation-internal-modules-vs-public-contracts--facades)
   - [Zero Fake Logic / Zero Mock Policy](#zero-fake-logic--zero-mock-policy)
2. [TypeScript & NestJS Conventions](#2-typescript--nestjs-conventions)
   - [NodeNext Pure ESM & `.js` Extension Rule](#nodenext-pure-esm--js-extension-rule)
   - [Strict TypeScript Configuration](#strict-typescript-configuration)
   - [NestJS Decorators and Dependency Injection Patterns](#nestjs-decorators-and-dependency-injection-patterns)
   - [Application Lifecycle, Global HTTP Prefix & Shutdown Hooks](#application-lifecycle-global-http-prefix--shutdown-hooks)
   - [Environment Configuration Validation](#environment-configuration-validation)
3. [Telemetry, Tracing & Structured Logging Guide](#3-telemetry-tracing--structured-logging-guide)
   - [How Observability Works in Nuzulna](#how-observability-works-in-nuzulna)
   - [OpenTelemetry Tracing: Modes & Auto-Instrumentation](#opentelemetry-tracing-modes--auto-instrumentation)
   - [How to Use TracingService for Custom Spans & Trace IDs](#how-to-use-tracingservice-for-custom-spans--trace-ids)
   - [Structured Pino Logging: Levels, Context & Trace Correlation](#structured-pino-logging-levels-context--trace-correlation)
   - [Sensitive Data Redaction & Request ID Propagation](#sensitive-data-redaction--request-id-propagation)
4. [OpenAPI Specification & Swagger UI Guide](#4-openapi-specification--swagger-ui-guide)
   - [Interactive Swagger UI (`/api/docs`)](#interactive-swagger-ui-apidocs)
   - [Automatic OpenAPI Contract Generation (`docs/openapi.yml`)](#automatic-openapi-contract-generation-docsopenapiyml)
   - [Headless CLI Generator (`npm run openapi:generate`)](#headless-cli-generator-npm-run-openapigenerate)
   - [Writing Zod DTOs for Automatic OpenAPI Schemas](#writing-zod-dtos-for-automatic-openapi-schemas)
   - [Controller Documentation Decorators](#controller-documentation-decorators)
5. [Exhaustive File-by-File Breakdown](#5-exhaustive-file-by-file-breakdown)
   - [Root Configuration & Tooling Files](#root-configuration--tooling-files)
   - [Application Entrypoint & Core Bootstrapping](#application-entrypoint--core-bootstrapping)
   - [Platform & Shared Infrastructure (including Notifications)](#platform--shared-infrastructure)
   - [Business Module 1: Identity](#business-module-1-identity)
   - [Business Module 2: Operations](#business-module-2-operations)
   - [Business Module 3: Properties](#business-module-3-properties)
   - [Business Module 4: Rentals](#business-module-4-rentals)
   - [Business Module 5: Viewings](#business-module-5-viewings)
   - [Business Module 6: Discovery](#business-module-6-discovery)
   - [Business Module 7: Reviews](#business-module-7-reviews)
   - [Business Module 8: Communication](#business-module-8-communication)
   - [Business Module 9: Maintenance (Deferred)](#business-module-9-maintenance-deferred)
   - [Testing & Architecture Verification Suite](#testing--architecture-verification-suite)
   - [Database & Documentation Artifacts](#database--documentation-artifacts)
6. [How to Implement a New Feature / Operation](#6-how-to-implement-a-new-feature--operation)

---

## 1. Architectural Overview & Foundational Principles

### Modular Monolith Architecture
Nuzulna Backend is organized as a **modular monolith**. It compiles and deploys as a single application unit running on Node.js and NestJS, backed by a planned single PostgreSQL database. 

Instead of microservices that communicate over volatile HTTP/gRPC networks, domain boundaries are enforced in-process at compile time and verified via automated architecture tests (`npm run test:architecture`).

The codebase is organized into **1 shared technical platform** and **9 business domain modules** (with Maintenance deferred to the final implementation stage). These modules form a strictly acyclic dependency graph (DAG) verified by architecture tests:

1. **Platform (Shared Technical Infrastructure)**: Technical foundation (logging, telemetry, database adapter, OpenAPI) and decoupled in-app `NOTIFICATION` event processing (`GET /notifications`, `PATCH /notifications/:id/read`).
2. **Identity**: Master records for base users (`USER`, `PROFILE`), authentication (JWT, role guards), disjoint subtype roles (`STUDENT`, `LANDLORD`, `STAFF`, `MODERATOR`, `ADMIN`), and academic references (`UNIVERSITY`, `CAMPUS`). Zero outgoing business dependencies.
3. **Properties**: Landlord inventory (`APARTMENT`, `ROOM`, `AMENITIES`, `<NEAR>` campus distances), physical inspections (`APARTMENT_VERIFICATION`), and published `LISTING`s. (Depends on: `Identity`, `Operations`).
4. **Operations**: Lean and cycle-free staff dispatch (`STAFF_ASSIGNMENTS` with polymorphic task types: verification, viewing, application, extension, maintenance) and staff scheduling/availability. (Depends on: `Identity`).
5. **Rentals**: Temporal availability engine (`CALENDAR_ENTRY`), customer formal offers (`RENTAL_APPLICATION`), binding agreements (`RENTAL_CONTRACT`), co-living overlap tracking (`STAY`), lease amendments (`EXTENSION_REQUEST`), and the landlord intake queue. (Depends on: `Properties`, `Identity`, `Operations`).
6. **Viewings**: Viewing requests (`VIEWING_REQUEST` accompanying rental applications) and staff appointment coordination (`VIEWING_APPOINTMENT`). (Depends on: `Rentals`, `Properties`, `Operations`, `Identity`).
7. **Discovery**: Multi-criteria search (proximity, dates, amenities), student housemate compatibility matching, housing-wanted board (`POST`), and landlord offers (`PROPOSAL`). (Depends on: `Properties`, `Rentals`, `Identity`).
8. **Reviews**: Verified feedback engine: property reviews (`PROPERTY_REVIEW` gated on completed lease) and roommate peer reviews (`PERSON_REVIEW` gated on overlapping `STAY`). (Depends on: `Rentals`, `Properties`, `Identity`).
9. **Communication**: Context-bound mediated messaging (`CONVERSATION`, `MESSAGES`). Enforces the strict rule that **customers and landlords never share a direct thread** (all communication is routed through `customer_staff` or `landlord_staff` channels). (Depends on: `Identity`, `Operations`).
10. **Maintenance (Deferred)**: Tenant maintenance requests (`MAINTENANCE_REQUEST`) under active contracts, routed to Operations for staff/contractor dispatch. (Depends on: `Rentals`, `Operations`, `Identity`).

*For complete dependency details, facade interfaces, and architectural guarantees, see [docs/architecture/module-dependencies.md](file:///C:/Users/moham/.gemini/antigravity/worktrees/nuzulna-backend/refine_module_architecture/docs/architecture/module-dependencies.md).*

### Layered Pattern: Controller → Service → Repository
Each internal feature strictly follows the three-layer architectural pattern:

```text
HTTP Client
    │
    ▼
Controller  (@Controller)       --> Handles HTTP protocol, routing, input DTO validation, status codes
    │
    ▼
Service     (@Injectable)       --> Owns business rules, workflow orchestration, validation policies
    │
    ▼
Repository  (@Injectable)       --> Owns data access and queries (PostgreSQL / ORM adapter)
```

- **Controllers** never contain business logic, database queries, or SQL.
- **Services** never interact directly with HTTP request/response objects (`req`, `res`).
- **Repositories** contain all data querying and persistence methods. There is no separate persistence folder; queries belong directly in the repository.

### Dependency Inversion & Construction Injection
All dependencies are declared and passed through class constructors. To make wiring explicit and avoid issues when test transformers strip or alter type metadata, constructors use explicit `@Inject(TargetClass)`:

```typescript
@Injectable()
export class AccountsService {
  constructor(
    @Inject(AccountsRepository) private readonly repository: AccountsRepository,
  ) {}
}
```

### Encapsulation: Internal Modules vs Public Contracts & Facades
Modules enforce strict privacy rules:
- **`internal/` folders are private**: No module may import files from another module's `internal/` directory. Doing so fails automated architecture tests.
- **Public Facades (`*.facade.ts`)**: When another module needs to trigger operations or query data across domain boundaries, it must inject the destination module's exported `Facade` class.
- **Public Types (`public/` directory)**: Data contracts, shared interfaces, and public DTOs meant for cross-module communication live in the module's `public/` folder.
- **Allowed Dependency Graph**:
  ```text
  Identity    ──> (no business dependencies)
  Properties  ──> Identity
  Rentals     ──> Properties, Identity
  Discovery   ──> Properties, Rentals, Identity
  Viewings    ──> Properties, Identity
  Reviews     ──> Rentals, Identity
  ```

### Zero Fake Logic / Zero Mock Policy
To avoid accumulating technical debt or masking unimplemented functionality, placeholder templates contain **zero fake success responses, mock data arrays, or simulated databases**. Unimplemented routes return standard HTTP 404 until real database-backed operations are developed.

---

## 2. TypeScript & NestJS Conventions

### NodeNext Pure ESM & `.js` Extension Rule
The project is configured as a native ECMAScript Module (`"type": "module"` in `package.json`, `"module": "nodenext"`, and `"moduleResolution": "nodenext"` in `tsconfig.json`).

> [!IMPORTANT]
> Under NodeNext ESM, **all relative TypeScript imports MUST explicitly include the `.js` file extension**, even though the source file is `.ts`.
>
> Correct:
> ```typescript
> import { AccountsService } from './accounts.service.js';
> import { validateEnvironment } from './environment.validation.js';
> ```
> Incorrect:
> ```typescript
> import { AccountsService } from './accounts.service'; // Fails TypeScript compilation!
> ```

### Strict TypeScript Configuration
The TypeScript compiler enforces strict typing flags (`tsconfig.json`):
- `strict: true`: Enables all strict type-checking options.
- `strictPropertyInitialization: true`: Ensures class properties are initialized in the constructor.
- `noUncheckedIndexedAccess: true`: Objects accessed via index signature include `undefined` in their type, preventing runtime indexing errors.
- `exactOptionalPropertyTypes: true`: Disallows setting optional properties to `undefined` unless explicitly declared as `| undefined`.
- `target: "ES2023"`: Emits modern, optimized JavaScript syntax.

### NestJS Core Decorators

#### `@Module({ imports, controllers, providers, exports })`
The fundamental organizational building block in NestJS. A Module scopes and encapsulates classes into cohesive units:
- **`controllers`**: The incoming HTTP boundary. Lists the controller classes defined in this module that Nest instantiates and registers with the router.
- **`providers`**: The internal workers instantiated and managed by the Nest Dependency Injection (DI) container (services, repositories, helpers). By default, providers are **private** to this module.
- **`exports`**: The specific public subset of `providers` that this module makes visible and injectable to other modules. If a service is in `providers` but NOT in `exports`, outside modules cannot inject it.
- **`imports`**: The list of other modules whose exported providers this module wishes to use in its own controllers and providers.

#### `@Controller('path/prefix')`
Marks a class as an incoming HTTP controller.
- **Routing**: The prefix string (e.g. `'identity/accounts'`) automatically prefixes every endpoint inside this controller. When combined with the application's global prefix (`api/v1`), an action becomes accessible at `/api/v1/identity/accounts/...`.
- **Protocol Boundary**: Controllers are responsible for parsing HTTP verbs (`@Get()`, `@Post()`, `@Put()`, `@Delete()`, `@Patch()`), handling route params (`@Param()`), query strings (`@Query()`), request bodies (`@Body()`), and mapping them to HTTP status codes. Controllers contain **no business logic and no database queries**.

#### `@Injectable()`
Marks a class as a managed provider that can be registered in the Nest IoC (Inversion of Control) container.
- Classes decorated with `@Injectable()` can be injected into constructors of controllers or other services.
- By default, Nest creates providers as application-scoped singletons (instantiated once and shared across the entire application).

#### `@Inject(Token)`
An explicit parameter decorator used inside constructors to specify the exact injection token:
```typescript
constructor(
  @Inject(AccountsRepository) private readonly repository: AccountsRepository,
) {}
```
- **Why we use explicit `@Inject()`**: Normally, TypeScript can emit type metadata (`design:paramtypes`) for automatic dependency resolution. However, under strict ESM, alternative bundlers, or test runners (like Vitest, Vite, or SWC), metadata emission can sometimes be stripped or behave inconsistently. Using explicit `@Inject(ClassName)` makes dependency wiring 100% visible, deterministic, and immune to metadata stripping.

---

### Understanding the Difference: `imports` vs. `exports` vs. `facade`

A frequent point of confusion in modular architectures is how `imports`, `exports`, and `facade` interact:

```text
┌────────────────────────────────────────────────────────┐
│                     IdentityModule                     │
│                                                        │
│  ┌──────────────────────┐    ┌──────────────────────┐  │
│  │    AccountsModule    │    │ AuthorizationModule  │  │
│  │ (providers, service) │    │(providers, service)  │  │
│  └──────────┬───────────┘    └──────────┬───────────┘  │
│             │                           │              │
│             ▼                           ▼              │
│      ┌─────────────────────────────────────────┐       │
│      │             IdentityFacade              │       │
│      │   (Single public door for Identity)     │       │
│      └────────────────────┬────────────────────┘       │
│                           │                            │
│  exports: [IdentityFacade]│                            │
└───────────────────────────┼────────────────────────────┘
                            │
               imports: [IdentityModule]
                            │
┌───────────────────────────▼────────────────────────────┐
│                     RentalsModule                      │
│                                                        │
│  Can inject: @Inject(IdentityFacade)                   │
│  CANNOT inject: AccountsService, AccountsRepository    │
└────────────────────────────────────────────────────────┘
```

#### 1. What is `exports`?
`exports` defines **what leaves a module**.
- By default, everything inside a module is private and invisible to the rest of the application.
- When Module A puts a provider in its `exports` array, it declares: *"Any module that imports Module A is allowed to inject this specific provider."*
- **Example in internal modules**: `AccountsModule` exports `AccountsService` so its parent `IdentityModule` can wire it into `IdentityFacade`.

#### 2. What is `imports`?
`imports` defines **what enters a module**.
- When Module B lists `ModuleA` in its `imports` array, Module B gains access to whatever Module A placed in its `exports`.
- It does **not** give access to Module A's private providers or controllers—only what Module A explicitly exported.

#### 3. What is a `Facade` and why do we use it instead of just exporting internal services?
A **Facade** is an architectural pattern (the "Front Desk" or "Public API Gateway" of a business domain).

Imagine `RentalsModule` needs to verify if a user exists or check their permissions.
- **Without a Facade (Bad approach - Tightly Coupled)**:
  `IdentityModule` exports `AccountsService`, `AccountsRepository`, `AuthorizationService`, `RolesService`, and `ProfilesService`.
  `RentalsModule` imports all of them and directly talks to `AccountsService` and `RolesService`.
  *Why is this bad?*
  1. **Tight Coupling**: `Rentals` now knows the internal details of `Identity`. If `Identity` refactors or splits `AccountsService` into two classes, `Rentals` breaks!
  2. **Boundary Leaks**: Other modules can call internal methods that were never intended for external consumption (e.g. altering password hashes or internal state).
  3. **Spaghetti Dependencies**: It becomes impossible to track who calls what across modules.

- **With a Facade (The Nuzulna architecture - Loosely Coupled)**:
  - `IdentityModule` exports **only one provider**: `IdentityFacade`.
  - All internal services (`AccountsService`, `RolesService`, etc.) remain private inside `Identity`.
  - `IdentityFacade` exposes simple, intentional public methods (e.g. `verifyUserActive(userId)`).
  - Outside modules (`Rentals`, `Properties`, `Discovery`) only inject `IdentityFacade`.
  - If `Identity` refactors its internal databases, tables, or services, the external contract (`IdentityFacade`) stays stable, and outside modules do not break!

#### Summary Comparison Table

| Concept | Purpose | Scope / Visibility | Real-World Analogy |
|---|---|---|---|
| **`providers`** | Classes instantiated and managed by Nest DI. | Private to the declaring module by default. | The internal staff working inside an office department. |
| **`exports`** | The subset of providers made available to other modules. | Public to any module that imports this module. | The doors that are unlocked for authorized visitors. |
| **`imports`** | External modules brought in to borrow their exported tools. | Incoming dependency contract. | A signed service agreement to use another department's resources. |
| **`Facade`** | A dedicated class serving as the single public gateway for a business domain. | Placed in `exports` as the sole public touchpoint for external modules. | The front-desk receptionist: handles outside inquiries and coordinates behind the scenes without letting visitors roam private back offices. |

### Application Lifecycle, Global HTTP Prefix & Shutdown Hooks
- `src/main.ts` calls `app.setGlobalPrefix('api/v1')` via `src/platform/http/configure-http.ts`.
- `app.enableShutdownHooks()` ensures database connections and socket listeners gracefully close on `SIGTERM` or `SIGINT`.
- Top-level await is enabled to allow clean asynchronous bootstrapping.

### Environment Configuration Validation
Environment variables are validated synchronously at application launch (`validateEnv()` in `src/platform/configuration/env.schema.ts`). If mandatory variables (`NODE_ENV`, `PORT`, `DATABASE_URL`, etc.) are missing, invalid, or out of range, the process fails fast immediately with formatted Zod error messages before listening for network connections. The validated configuration is accessible via the strongly typed `ConfigurationService`.

---

## 3. Telemetry, Tracing & Structured Logging Guide

Observability in Nuzulna Backend is built on two complementary, tightly-integrated pillars:
1. **OpenTelemetry (Distributed Tracing)**: Tracks the full journey of each HTTP request across modules, auto-instruments Node.js and NestJS, and provides precise latency measurements.
2. **Pino (Structured Logging)**: Emits high-throughput JSON logs, automatically correlates with the active OpenTelemetry trace ID, propagates request IDs, and masks sensitive data.

### How Observability Works in Nuzulna

```text
Incoming HTTP Request
       │
       ▼
[OpenTelemetry NodeSDK (src/platform/telemetry/tracer.ts)]
  - Boots in main.ts before NestFactory loads
  - Assigns unique 32-hex W3C traceId (e.g. 4bf92f3577b34da6a3ce929d0e0e4736)
  - Creates root HTTP server span with route metadata
       │
       ▼
[Pino HTTP Middleware (src/platform/logger/logger.module.ts)]
  - Extracts traceId & spanId from active OpenTelemetry context
  - Extracts or generates x-request-id UUID and sets it on response header
  - Auto-logs incoming request & completion metrics (status code, responseTime)
       │
       ▼
[NestJS Application Code (Services / Repositories)]
  - Injected Logger automatically embeds the active traceId on all log lines
  - Injected TracingService can create child spans (withSpan) for fine-grained profiling
       │
       ▼
Outgoing HTTP Response (with x-request-id header attached)
```

### OpenTelemetry Tracing: Modes & Auto-Instrumentation

OpenTelemetry boots at line 8 of `src/main.ts` via `initTracer()` in `src/platform/telemetry/tracer.ts`. It must run before any NestJS modules load so that Node's built-in HTTP network modules can be hooked.

#### The Three Runtime Modes
The tracer automatically adapts based on your environment variables:

| Mode | Trigger in `.env` | Exporter Used | Behavior |
|---|---|---|---|
| **Local Development (Default)** | Neither `OTEL_EXPORTER_OTLP_ENDPOINT` nor `OTEL_LOG_SPANS=true` | `InMemorySpanExporter` | Generates active W3C `traceId`s and `spanId`s in memory so your local logs are correlated without needing an external collector. |
| **Local Console Debugging** | `OTEL_LOG_SPANS=true` | `ConsoleSpanExporter` | Prints the full completed JSON span objects directly into your terminal console alongside your logs. |
| **Production / Staging** | `OTEL_EXPORTER_OTLP_ENDPOINT=http://...` | `OTLPTraceExporter` | Streams traces via HTTP/OTLP to your central APM backend (Jaeger, Grafana Tempo, Datadog). |

#### Auto-Instrumentation
OpenTelemetry automatically instruments:
- Incoming HTTP requests (URL, route, method, status code, user agent).
- Express middleware and route execution.
- Outgoing HTTP client requests.
- Node.js `fs` instrumentation is explicitly disabled to avoid noisy file read/write spans.

---

### How to Use TracingService for Custom Spans & Trace IDs

The `TracingService` is exported from the `@Global()` `TelemetryModule` (`src/platform/telemetry/telemetry.module.ts`). You can inject it into any service or controller without importing `TelemetryModule`.

#### 1. Creating a Manual Child Span with `withSpan()`
Use `withSpan()` to trace complex business logic, slow calculations, or external API calls:

```typescript
import { Injectable, Inject } from '@nestjs/common';
import { TracingService } from '../../../platform/telemetry/tracing.service.js';
import { ContractsRepository } from './contracts.repository.js';

@Injectable()
export class ContractsService {
  constructor(
    @Inject(TracingService) private readonly tracing: TracingService,
    @Inject(ContractsRepository) private readonly repository: ContractsRepository,
  ) {}

  async generateRentalContract(rentalApplicationId: string) {
    return this.tracing.withSpan('ContractsService.generateRentalContract', async (span) => {
      // 1. Tag the span with domain attributes
      this.tracing.setAttributes({
        'rental.applicationId': rentalApplicationId,
        'contract.type': 'standard_student_v1',
      });

      // 2. Perform the operation (errors are automatically caught, recorded on the span, and re-thrown)
      const contract = await this.repository.createContractRecord(rentalApplicationId);
      return contract;
    });
  }
}
```

#### 2. Reading the Active Trace ID
Useful when returning a support reference ID to a client in an error response:

```typescript
const traceId = this.tracing.activeTraceId; // e.g. '4bf92f3577b34da6a3ce929d0e0e4736'
const spanId = this.tracing.activeSpanId;   // e.g. '00f067aa0ba902b7'
```

---

### Structured Pino Logging: Levels, Context & Trace Correlation

Logging is configured in `src/platform/logger/logger.module.ts` via `nestjs-pino`. Always inject `Logger` from `nestjs-pino`:

```typescript
import { Injectable, Inject } from '@nestjs/common';
import { Logger } from 'nestjs-pino';

@Injectable()
export class ListingsService {
  constructor(
    @Inject(Logger) private readonly logger: Logger,
  ) {}

  async publishListing(listingId: string, landlordId: string) {
    // Pass context object FIRST, log message SECOND:
    this.logger.log({ listingId, landlordId }, 'Publishing rental listing');

    try {
      // business logic...
      this.logger.log({ listingId }, 'Listing published successfully');
    } catch (error) {
      this.logger.error({ listingId, landlordId, error }, 'Failed to publish listing');
      throw error;
    }
  }
}
```

#### Log Levels
- `logger.trace(context, msg)`: Deep execution traces and byte buffers.
- `logger.debug(context, msg)`: Diagnostics during development.
- `logger.log(context, msg)`: Normal operational events (`info`).
- `logger.warn(context, msg)`: Non-fatal anomalies (e.g. rate limit near capacity).
- `logger.error(context, msg)`: Errors requiring investigation.
- `logger.fatal(context, msg)`: Catastrophic process-terminating failures.

#### Trace Correlation in Logs
Every log line automatically receives the active OpenTelemetry `traceId` and `spanId`. In local development (`NODE_ENV=development`), `pino-pretty` formats them clearly:

```text
[2026-11-14 16:30:15.123 +0200] INFO: [4bf92f3577b34da6a3ce929d0e0e4736] Publishing rental listing {"listingId":"...","landlordId":"..."}
[2026-11-14 16:30:15.145 +0200] INFO: [4bf92f3577b34da6a3ce929d0e0e4736] request completed {"res":{"statusCode":200},"responseTime":22}
```

In production (`NODE_ENV=production`), logs are emitted as single-line NDJSON directly to stdout:
```json
{"level":30,"time":1763130615123,"traceId":"4bf92f3577b34da6a3ce929d0e0e4736","spanId":"00f067aa0ba902b7","msg":"Publishing rental listing","listingId":"...","landlordId":"..."}
```

---

### Sensitive Data Redaction & Request ID Propagation

1. **Automatic Redaction**:
   `pino-http` automatically replaces sensitive values with `[REDACTED]`:
   - `req.headers.authorization`
   - `req.headers.cookie`
   - `req.body.password`
   - `req.body.token`
2. **Request ID Propagation**:
   - Reads `x-request-id` or `x-correlation-id` from incoming request headers.
   - If not present, generates a new UUID.
   - Sets the `x-request-id` response header so frontend clients can correlate their requests with backend logs.

---

## 4. OpenAPI Specification & Swagger UI Guide

OpenAPI provides a standardized contract describing all RESTful endpoints in Nuzulna Backend.

### Interactive Swagger UI (`/api/docs`)
In development and staging environments (`NODE_ENV !== 'production'`), Swagger UI is automatically mounted at:
```text
http://127.0.0.1:3000/api/docs
```
It supports:
- Interactive testing of all endpoints.
- Persistent JWT Bearer Authorization via the **Authorize** button.
- Rich parameter descriptions and schema constraints derived directly from Zod DTOs.

### Automatic OpenAPI Contract Generation (`docs/openapi.yml`)
Whenever the development server starts (`npm run start:dev`), `src/main.ts` generates and writes the full OpenAPI 3.0 specification into `docs/openapi.yml`. This ensures that the committed contract in the repository is always synchronized with your TypeScript code without manual export steps.

### Headless CLI Generator (`npm run openapi:generate`)
For CI/CD workflows, automated contract testing, or documentation pipelines, you can generate `docs/openapi.yml` headlessly without running a persistent web server:
```bash
npm run openapi:generate
```
This runs `src/generate-openapi.ts`, which compiles the NestJS dependency graph in-memory, exports the YAML document, and shuts down cleanly.

### Writing Zod DTOs for Automatic OpenAPI Schemas
DTOs created with `createZodDto` from `nestjs-zod` are automatically converted into OpenAPI schema components:
```typescript
import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';

export const CreatePropertySchema = z.object({
  title: z.string().min(5).max(100).describe('Headline title for listing'),
  monthlyRent: z.coerce.number().positive().describe('Monthly rent amount in USD'),
  address: z.string().min(1).describe('Street address of property'),
});

export class CreatePropertyDto extends createZodDto(CreatePropertySchema) {}
```

### Controller Documentation Decorators
Annotate controller classes and methods with `@nestjs/swagger` decorators:
```typescript
import { Controller, Post, Body, Inject } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { CreatePropertyDto } from './dto/create-property.dto.js';

@ApiTags('Properties - Inventory')
@ApiBearerAuth('JWT-auth')
@Controller('properties/inventory')
export class InventoryController {
  @Post()
  @ApiOperation({ summary: 'Create a new property inventory record' })
  @ApiResponse({ status: 201, description: 'Property created successfully' })
  @ApiResponse({ status: 400, description: 'Validation error' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async createProperty(@Body() dto: CreatePropertyDto) {
    // ...
  }
}
```

---

## 5. Exhaustive File-by-File Breakdown

### Root Configuration & Tooling Files

| File | Purpose & Responsibilities |
|---|---|
| `.copilot-commit-message-instructions.md` | Guidelines for GitHub Copilot when generating automated commit messages, enforcing Conventional Commits. |
| `.editorconfig` | Cross-editor formatting standards (indentation size: 2 spaces, UTF-8 charset, lf line endings, trim trailing whitespace). |
| `.env.example` | Template defining required and optional environment variables (`NODE_ENV`, `HOST`, `PORT`) for local setups. |
| `.gitattributes` | Git configuration enforcing consistent LF line-ending normalization across platforms (Windows, Linux, macOS). |
| `.gitignore` | Ignores `node_modules/`, build outputs (`dist/`), temporary logs, IDE directories (`.vscode/`, `.idea/`), and `.env` files. |
| `.node-version` | Declares the required Node.js engine version (Node.js 24.x). |
| `.oxlintrc.json` | Configuration for Oxlint, the high-performance Rust-based linter with type-aware analysis rules enabled. |
| `.prettierrc` | Prettier code styling rules (single quotes, trailing commas, 2-space indentation). |
| `CONTRIBUTING.md` | Guide for developers detailing the daily Git workflow, coding conventions, ESM import rules, and quality gates. |
| `README.md` | Primary project documentation: requirements, architecture table, setup commands, and directory overview. |
| `nest-cli.json` | NestJS CLI configuration specifying schema collection, source root (`src`), and build options (`deleteOutDir: true`). |
| `package.json` | Project manifest: defines dependencies (NestJS v12, RxJS, reflect-metadata), devDependencies (Vitest, Oxlint, Prettier, TypeScript 6), ESM type, and scripts. |
| `package-lock.json` | Deterministic lockfile pinning exact versions of all installed npm dependencies and sub-dependencies. |
| `tsconfig.json` | Main TypeScript compiler configuration with strict flags, NodeNext resolution, decorator metadata, and ES2023 target. |
| `tsconfig.build.json` | Extends `tsconfig.json` specifically for production builds, excluding test files (`**/*.spec.ts`). |
| `vitest.config.ts` | Vitest configuration for unit and architecture test suites matching `**/*.spec.ts`. |
| `vitest.config.e2e.ts` | Vitest configuration dedicated to end-to-end integration tests matching `**/*.e2e-spec.ts`. |

---

### Application Entrypoint & Core Bootstrapping

| File | Purpose & Responsibilities |
|---|---|
| `src/main.ts` | Main execution entrypoint. Loads `.env`, bootstraps `AppModule` using `NestFactory.create()`, configures global HTTP routing prefix, enables shutdown hooks, and binds to the configured host and port. |
| `src/app.module.ts` | Root NestJS module (`AppModule`). Imports the platform technical modules (`ConfigurationModule`, `DatabaseModule`, `TelemetryModule`, `AppLoggerModule`, `HttpModule`) and the business domain modules (`IdentityModule`, `OperationsModule`, `PropertiesModule`, `RentalsModule`, `ViewingsModule`, `DiscoveryModule`, `ReviewsModule`, `CommunicationModule`, `MaintenanceModule`). |
| `src/app.controller.ts` | Root HTTP controller exposing the system health check route (`GET /api/v1/health`), returning application status and name. |
| `src/app.controller.spec.ts` | Unit test for `AppController`, verifying that `getHealth()` returns `{ name: 'nuzulna-backend', status: 'ok' }`. |
| `src/app.service.ts` | Root application service providing the business logic for the health check endpoint. |
| `src/generate-openapi.ts` | Standalone CLI script (`npm run openapi:generate`) that boots the application in headless mode, builds the OpenAPI 3.0 document, and writes `docs/openapi.yml`. |

---

### Platform & Shared Infrastructure

| File | Purpose & Responsibilities |
|---|---|
| `docs/openapi.yml` | Automatically generated OpenAPI 3.0 contract specification in YAML format. |
| `src/platform/configuration/configuration.module.ts` | Global NestJS module configuring `@nestjs/config` with Zod validation, exporting `ConfigurationService`. |
| `src/platform/configuration/configuration.service.ts` | Injectable service wrapping `@nestjs/config` providing typed access to all environment variables (`port`, `host`, `databaseUrl`, `logLevel`, `otelServiceName`, etc.) and helper booleans (`isProduction`, `isDevelopment`, `isTest`). |
| `src/platform/configuration/configuration.service.spec.ts` | Unit test suite verifying typed getters and environment flags on `ConfigurationService`. |
| `src/platform/configuration/env.schema.ts` | Zod schema defining environment types, constraints, defaults, and the `validateEnv()` fail-fast function. |
| `src/platform/configuration/env.schema.spec.ts` | Unit tests for Zod environment validation: coercion, defaults, range boundaries, and invalid variable rejection. |
| `src/platform/database/database.module.ts` | Placeholder NestJS module for database infrastructure (PostgreSQL connection pool, migration runner, ORM/driver). |
| `src/platform/database/README.md` | Architectural documentation on the pending database driver/ORM selection and connection strategy. |
| `src/platform/http/configure-http.ts` | Technical utility function setting the global API route prefix to `api/v1`. |
| `src/platform/http/http.module.ts` | Global NestJS module registering `ZodValidationPipe` globally via `APP_PIPE`. |
| `src/platform/http/openapi/openapi.setup.ts` | Configures `@nestjs/swagger` with `DocumentBuilder`, integrates `nestjs-zod` DTO schemas, mounts Swagger UI at `/api/docs`, and serializes OpenAPI to YAML. |
| `src/platform/http/openapi/openapi.setup.spec.ts` | Unit test suite for Swagger configuration, JWT security scheme, and YAML export. |
| `src/platform/http/pipes/zod-validation.pipe.ts` | Re-exports `ZodValidationPipe` from `nestjs-zod` for request validation. |
| `src/platform/http/pipes/zod-validation.pipe.spec.ts` | Unit tests for `ZodValidationPipe` DTO validation and error handling. |
| `src/platform/http/README.md` | Documentation for HTTP conventions, interceptors, global filters, and route versioning. |
| `src/platform/logger/logger.module.ts` | Global `AppLoggerModule` configuring `nestjs-pino` with OpenTelemetry trace correlation, `pino-pretty` in development, request ID propagation, and sensitive field redaction. |
| `src/platform/telemetry/tracer.ts` | Initializes OpenTelemetry `NodeSDK` with Node auto-instrumentations and OTLP trace export before application bootstrap. |
| `src/platform/telemetry/tracing.service.ts` | Injectable service wrapping `@opentelemetry/api` for custom manual spans (`withSpan`) and active traceId/spanId extraction. |
| `src/platform/telemetry/tracing.service.spec.ts` | Unit tests for `TracingService` span creation and error handling. |
| `src/platform/telemetry/telemetry.module.ts` | Global NestJS module providing and exporting `TracingService`. |
| `src/platform/notifications/notifications.module.ts` | Global NestJS technical infrastructure module for in-app notifications. Exposes read/query endpoints and event listeners for domain events. |
| `src/platform/notifications/notifications.controller.ts` | Controller exposing in-app notification endpoints (`GET /api/v1/notifications`, `PATCH /api/v1/notifications/:id/read`). |
| `src/platform/notifications/notifications.service.ts` | Service persisting `NOTIFICATION` entity records and updating read receipts. Decoupled from domain logic via event handlers. |
| `src/shared/schemas/common.schemas.ts` | Reusable Zod primitives: `UuidSchema`, `PaginationQuerySchema`, and `PaginatedResponseSchema` helper. |
| `src/shared/schemas/common.schemas.spec.ts` | Unit tests for shared Zod schemas. |
| `src/shared/README.md` | Documentation for cross-cutting utility helpers (date math, pagination tokens, currency) that do not depend on business logic. |

---

### Business Module 1: Identity

Responsible for base user identity, authentication, profile lifecycle, disjoint role subtypes, and academic directory references.

- **ERD Entities Owned**: `USER`, `STUDENT`, `LANDLORD`, `STAFF`, `MODERATOR`, `ADMIN`, `UNIVERSITY`, `CAMPUS`.
- **Allowed Dependencies**: *None* (`[]`). Root master data.

| File / Directory | Purpose & Responsibilities |
|---|---|
| `src/modules/identity/identity.module.ts` | Top-level Identity module. Aggregates internal sub-modules and exports `IdentityFacade`. |
| `src/modules/identity/identity.facade.ts` | Public entry point for cross-module identity checks (`verifyUserExists`, `verifyLandlord`, `getStaff`, `verifyModerator`, `getCampus`, `getStudentAcademicProfile`). |
| `src/modules/identity/public/identity.types.ts` | Public type definitions safe for consumption by external business modules. |
| **`internal/accounts/`** | **User Account & Profile Lifecycle** |
| `accounts.module.ts` | Registers `AccountsController`, `AccountsService`, `AccountsRepository`. |
| `accounts.controller.ts` | Controller with route prefix `'identity/accounts'` (`GET /me`, `PATCH /me`, deactivation). |
| `accounts.service.ts` | Base user registration, status transitions (`active`, `suspended`), physical deactivation. Injects `AccountsRepository`. |
| `accounts.repository.ts` | Persistence layer for `users` and `profiles` database tables. |
| **`internal/authentication/`** | **Authentication & Guards** |
| `authentication.module.ts` | Registers `AuthenticationController`, `AuthenticationService`, `AuthenticationRepository`. |
| `authentication.controller.ts` | Controller with route prefix `'identity/authentication'` (login, logout, refresh). |
| `authentication.service.ts` | Password hashing, JWT issuance/validation, token rotation, and auth guards. Injects `AuthenticationRepository`. |
| `authentication.repository.ts` | Persistence for credentials, session tokens, and refresh tokens. |
| **`internal/roles/`** | **Disjoint Role Subtypes** |
| `roles.module.ts` | Registers `RolesController`, `RolesService`, `RolesRepository`. |
| `roles.controller.ts` | Controller with route prefix `'identity/roles'`. |
| `roles.service.ts` | Manages disjoint subtype records (`STUDENT`, `LANDLORD`, `STAFF`, `MODERATOR`, `ADMIN`). |
| `roles.repository.ts` | Persistence for role subtype tables and attributes. |
| **`internal/academics/`** | **University & Campus Directory** |
| `academics.module.ts` | Registers `AcademicsController`, `AcademicsService`, `AcademicsRepository`. |
| `academics.controller.ts` | Controller with route prefix `'identity/academics'`. |
| `academics.service.ts` | Seed/list `UNIVERSITY` and `CAMPUS` records; student email OTP verification (`verified_by`, `verified_at`). |
| `academics.repository.ts` | Persistence for `universities` and `campuses` tables. |

---

### Business Module 2: Operations

Responsible for staff work management, assignment queues, and staff scheduling. Decoupled and cycle-free.

- **ERD Entities Owned**: `STAFF_ASSIGNMENTS`.
- **Allowed Dependencies**: `Identity`.

| File / Directory | Purpose & Responsibilities |
|---|---|
| `src/modules/operations/operations.module.ts` | Top-level Operations module. Aggregates internal sub-modules and exports `OperationsFacade`. |
| `src/modules/operations/operations.facade.ts` | Public entry point for creating assignments (`createAssignment`) and checking staff availability (`getStaffAvailability`). |
| `src/modules/operations/public/operations.types.ts` | Public assignment DTOs and staff scheduling types. |
| **`internal/assignments/`** | **Staff Assignment Dispatch & Execution** |
| `assignments.module.ts` | Registers `AssignmentsController`, `AssignmentsService`, `AssignmentsRepository`. |
| `assignments.controller.ts` | Controller with route prefix `'operations/assignments'` (Moderator dispatch, Staff "My Assigned Queue"). |
| `assignments.service.ts` | Dispatching and tracking `STAFF_ASSIGNMENTS` with polymorphic `task_type` (`verification`, `viewing`, `application`, `extension`, `maintenance`). |
| `assignments.repository.ts` | Persistence for `staff_assignments` records. |
| **`internal/schedules/`** | **Staff Schedules & Working Slots** |
| `schedules.module.ts` | Registers `SchedulesController`, `SchedulesService`, `SchedulesRepository`. |
| `schedules.controller.ts` | Controller with route prefix `'operations/schedules'`. |
| `schedules.service.ts` | Working hours, availability calculation, and conflict checking for staff members. |
| `schedules.repository.ts` | Persistence for staff availability blocks. |

---

### Business Module 3: Properties

Responsible for landlord physical property inventory, verification inspections, and published listings.

- **ERD Entities Owned**: `APARTMENT`, `ROOM`, `AMENITIES` (`PROVIDES`), `<NEAR>` campus distances, `APARTMENT_VERIFICATION`, `LISTING`.
- **Allowed Dependencies**: `Identity`, `Operations`.
- **Acyclic Guarantee**: To prevent circular dependencies (`Properties <--> Rentals`), landlord application intake belongs to **Rentals**.

| File / Directory | Purpose & Responsibilities |
|---|---|
| `src/modules/properties/properties.module.ts` | Top-level Properties module. Aggregates internal sub-modules and exports `PropertiesFacade`. |
| `src/modules/properties/properties.facade.ts` | Public entry point for inventory details (`getListing`, `getApartmentCapacity`, `verifyLandlordOwnsApartment`, `updateApartmentRating`, `getListingViewingDetails`). |
| `src/modules/properties/public/properties.types.ts` | Public property and listing contracts. |
| **`internal/inventory/`** | **Apartments, Rooms & Amenities** |
| `inventory.module.ts` | Registers `InventoryController`, `InventoryService`, `InventoryRepository`. |
| `inventory.controller.ts` | Controller with route prefix `'properties/inventory'`. |
| `inventory.service.ts` | Landlord CRUD for `APARTMENT`, `ROOM` (with capacity), `AMENITIES` (`PROVIDES`), and campus distances (`<NEAR>`). |
| `inventory.repository.ts` | Persistence for physical property structures. |
| **`internal/verification/`** | **Apartment Verification Inspections** |
| `verification.module.ts` | Registers `VerificationController`, `VerificationService`, `VerificationRepository`. |
| `verification.controller.ts` | Controller with route prefix `'properties/verification'`. |
| `verification.service.ts` | Landlord inspection requests; staff submits `APARTMENT_VERIFICATION` (findings, checked items, result: `approved` | `changes_required`); dispatches to Operations. |
| `verification.repository.ts` | Persistence for verification records. |
| **`internal/listings/`** | **Published Listings** |
| `listings.module.ts` | Registers `ListingsController`, `ListingsService`, `ListingsRepository`. |
| `listings.controller.ts` | Controller with route prefix `'properties/listings'`. |
| `listings.service.ts` | Creates, pauses, and updates `LISTING` (whole apartment, private room, shared room); publication gated on passing verification. |
| `listings.repository.ts` | Persistence for advertised listings. |

---

### Business Module 4: Rentals

Responsible for the tenant rental lifecycle: calendar availability, formal applications, binding contracts, co-living stays, lease extensions, and landlord intake queues.

- **ERD Entities Owned**: `CALENDAR_ENTRY`, `RENTAL_APPLICATION`, `RENTAL_CONTRACT`, `STAY`, `EXTENSION_REQUEST`.
- **Allowed Dependencies**: `Properties`, `Identity`, `Operations`.

| File / Directory | Purpose & Responsibilities |
|---|---|
| `src/modules/rentals/rentals.module.ts` | Top-level Rentals module. Aggregates internal sub-modules and exports `RentalsFacade`. |
| `src/modules/rentals/rentals.facade.ts` | Public entry point for rental checks (`checkAvailability`, `advanceApplicationFromViewing`, `isEligibleForPropertyReview`, `getOverlappingStays`, `getActiveContract`). |
| `src/modules/rentals/public/rentals.types.ts` | Public rental contracts and availability types. |
| **`internal/availability/`** | **Calendar Entry Engine** |
| `availability.module.ts` | Registers `AvailabilityController`, `AvailabilityService`, `AvailabilityRepository`. |
| `availability.controller.ts` | Controller with route prefix `'rentals/availability'`. |
| `availability.service.ts` | `CALENDAR_ENTRY` engine: half-open `[start, end)` conflict detection across whole-apartment vs room vs shared-room places reserved; blocks maintenance dates. |
| `availability.repository.ts` | Persistence for calendar allocations. |
| **`internal/applications/`** | **Formal Rental Applications** |
| `applications.module.ts` | Registers `ApplicationsController`, `ApplicationsService`, `ApplicationsRepository`. |
| `applications.controller.ts` | Controller with route prefix `'rentals/applications'`. |
| `applications.service.ts` | Customer submits `RENTAL_APPLICATION` with optional `wants_viewing` (`pending_viewing` status); staff mediation workflows; emits domain events. |
| `applications.repository.ts` | Persistence for rental applications. |
| **`internal/contracts/`** | **Binding Rental Contracts** |
| `contracts.module.ts` | Registers `ContractsController`, `ContractsService`, `ContractsRepository`. |
| `contracts.controller.ts` | Controller with route prefix `'rentals/contracts'`. |
| `contracts.service.ts` | Converts approved application to `RENTAL_CONTRACT` (`Draft -> Confirmed -> Active -> Completed / Ended_early`); atomically locks `CALENDAR_ENTRY`; records move-in/out. |
| `contracts.repository.ts` | Persistence for rental contracts. |
| **`internal/stays/`** | **Co-Living Stays** |
| `stays.module.ts` | Registers `StaysController`, `StaysService`, `StaysRepository`. |
| `stays.controller.ts` | Controller with route prefix `'rentals/stays'`. |
| `stays.service.ts` | Computes and queries co-living `STAY` overlap records (`person_1`, `person_2`, `rental_contract`, `duration`) when tenants share an apartment/room. |
| `stays.repository.ts` | Persistence for co-living stay overlaps. |
| **`internal/extensions/`** | **Lease Extension Requests** |
| `extensions.module.ts` | Registers `ExtensionsController`, `ExtensionsService`, `ExtensionsRepository`. |
| `extensions.controller.ts` | Controller with route prefix `'rentals/extensions'`. |
| `extensions.service.ts` | Tenant submits `EXTENSION_REQUEST`; checks calendar conflicts; staff approves; atomically mutates `RENTAL_CONTRACT.planned_end` and `CALENDAR_ENTRY.end_date`. |
| `extensions.repository.ts` | Persistence for extension requests. |
| **`internal/landlord-intake/`** | **Landlord Application & Extension Queue** |
| `landlord-intake.module.ts` | Registers `LandlordIntakeController`, `LandlordIntakeService`, `LandlordIntakeRepository`. |
| `landlord-intake.controller.ts` | Controller with route prefix `'rentals/landlord-intake'`. |
| `landlord-intake.service.ts` | Landlord dashboard view of incoming applications and extension requests for their verified properties. |
| `landlord-intake.repository.ts` | Read queries for landlord-scoped rental applications. |

---

### Business Module 5: Viewings

Responsible for property viewing requests and staff appointment scheduling.

- **ERD Entities Owned**: `VIEWING_REQUEST`, `VIEWING_APPOINTMENT`.
- **Allowed Dependencies**: `Rentals`, `Properties`, `Operations`, `Identity`.

| File / Directory | Purpose & Responsibilities |
|---|---|
| `src/modules/viewings/viewings.module.ts` | Top-level Viewings module. Aggregates internal sub-modules and exports `ViewingsFacade`. |
| `src/modules/viewings/viewings.facade.ts` | Public entry point for viewing status and appointment queries. |
| `src/modules/viewings/public/viewings.types.ts` | Public viewing contracts. |
| **`internal/requests/`** | **Viewing Requests** |
| `requests.module.ts` | Registers `RequestsController`, `RequestsService`, `RequestsRepository`. |
| `requests.controller.ts` | Controller with route prefix `'viewings/requests'`. |
| `requests.service.ts` | Auto-creates `VIEWING_REQUEST` when a `RENTAL_APPLICATION` requests a viewing (`ACCOMPANIED WITH`); handles cancellations. |
| `requests.repository.ts` | Persistence for viewing requests. |
| **`internal/scheduling/`** | **Appointment Scheduling** |
| `scheduling.module.ts` | Registers `SchedulingController`, `SchedulingService`, `SchedulingRepository`. |
| `scheduling.controller.ts` | Controller with route prefix `'viewings/scheduling'`. |
| `scheduling.service.ts` | Coordinates with staff availability to create `VIEWING_APPOINTMENT`; records outcome (`completed`, `no_show`, `cancelled`); advances application out of `pending_viewing`. |
| `scheduling.repository.ts` | Persistence for scheduled viewing appointments. |

---

### Business Module 6: Discovery

Responsible for search, student housemate matching, housing-wanted posts, and landlord proposals.

- **ERD Entities Owned**: `POST`, `PROPOSAL`.
- **Allowed Dependencies**: `Properties`, `Rentals`, `Identity`.

| File / Directory | Purpose & Responsibilities |
|---|---|
| `src/modules/discovery/discovery.module.ts` | Top-level Discovery module. Aggregates internal sub-modules. No outgoing facade required (pure consumer). |
| `src/modules/discovery/public/discovery.types.ts` | Public discovery search and matching DTOs. |
| **`internal/search/`** | **Multi-Criteria Search** |
| `search.module.ts` | Registers `SearchController`, `SearchService`, `SearchRepository`. |
| `search.controller.ts` | Controller with route prefix `'discovery/search'`. |
| `search.service.ts` | Searches published `LISTING`s filtered by campus proximity (`NEAR`), live date availability (`RentalsFacade`), budget, rental mode, amenities, and house rules. |
| `search.repository.ts` | Search index queries and filters. |
| **`internal/matching/`** | **Student Housemate Matching** |
| `matching.module.ts` | Registers `MatchingController`, `MatchingService`, `MatchingRepository`. |
| `matching.controller.ts` | Controller with route prefix `'discovery/matching'`. |
| `matching.service.ts` | Filters compatible housemates by university, study year, and living preferences (`preferences` JSONB). |
| `matching.repository.ts` | Persistence for compatibility scoring. |
| **`internal/posts/`** | **Housing-Wanted Posts** |
| `posts.module.ts` | Registers `PostsController`, `PostsService`, `PostsRepository`. |
| `posts.controller.ts` | Controller with route prefix `'discovery/posts'`. |
| `posts.service.ts` | Customer creates and manages housing-wanted `POST` records. |
| `posts.repository.ts` | Persistence for user posts. |
| **`internal/proposals/`** | **Landlord Proposals** |
| `proposals.module.ts` | Registers `ProposalsController`, `ProposalsService`, `ProposalsRepository`. |
| `proposals.controller.ts` | Controller with route prefix `'discovery/proposals'`. |
| `proposals.service.ts` | Landlord submits `PROPOSAL` (`proposed_rent`, `message`) to a `POST`; staff mediates; customer accepts/declines. Emits notification events. |
| `proposals.repository.ts` | Persistence for proposals. |

---

### Business Module 7: Reviews

Responsible for property reviews and roommate peer reviews with strict eligibility gating.

- **ERD Entities Owned**: `REVIEW` base, `PROPERTY_REVIEW`, `PERSON_REVIEW`.
- **Allowed Dependencies**: `Rentals`, `Properties`, `Identity`.

| File / Directory | Purpose & Responsibilities |
|---|---|
| `src/modules/reviews/reviews.module.ts` | Top-level Reviews module. Aggregates internal sub-modules and exports `ReviewsFacade`. |
| `src/modules/reviews/reviews.facade.ts` | Public entry point for review scores and summary metrics. |
| `src/modules/reviews/public/reviews.types.ts` | Public review contracts. |
| **`internal/property-reviews/`** | **Apartment Reviews** |
| `property-reviews.module.ts` | Registers `PropertyReviewsController`, `PropertyReviewsService`, `PropertyReviewsRepository`. |
| `property-reviews.controller.ts` | Controller with route prefix `'reviews/properties'`. |
| `property-reviews.service.ts` | Submit & view `PROPERTY_REVIEW`; eligibility verified via `RentalsFacade.isEligibleForPropertyReview`; updates apartment aggregate rating via `PropertiesFacade`. |
| `property-reviews.repository.ts` | Persistence for property review records. |
| **`internal/people-reviews/`** | **Roommate & Peer Reviews** |
| `people-reviews.module.ts` | Registers `PeopleReviewsController`, `PeopleReviewsService`, `PeopleReviewsRepository`. |
| `people-reviews.controller.ts` | Controller with route prefix `'reviews/people'`. |
| `people-reviews.service.ts` | Submit & view `PERSON_REVIEW`; eligibility verified via `RentalsFacade.getOverlappingStays`; prevents self-review. |
| `people-reviews.repository.ts` | Persistence for peer review records. |

---

### Business Module 8: Communication

Responsible for staff-mediated conversation threads and sequential messaging.

- **ERD Entities Owned**: `CONVERSATION`, `MESSAGES`.
- **Hard Business Rule**: **Customer and landlord NEVER share a direct thread**. All communication is strictly mediated via `customer_staff` or `landlord_staff` channels.
- **Allowed Dependencies**: `Identity`, `Operations`.

| File / Directory | Purpose & Responsibilities |
|---|---|
| `src/modules/communication/communication.module.ts` | Top-level Communication module. Aggregates internal sub-modules and exports `CommunicationFacade`. |
| `src/modules/communication/communication.facade.ts` | Public entry point for creating context-bound threads. |
| `src/modules/communication/public/communication.types.ts` | Public conversation and message types. |
| **`internal/conversations/`** | **Context-Bound Threads** |
| `conversations.module.ts` | Registers `ConversationsController`, `ConversationsService`, `ConversationsRepository`. |
| `conversations.controller.ts` | Controller with route prefix `'communication/conversations'`. |
| `conversations.service.ts` | Creates and fetches context threads (`channel_type: customer_staff | landlord_staff; context_type: listing | viewing | application | contract | proposal | maintenance`). Enforces staff mediation. |
| `conversations.repository.ts` | Persistence for conversation threads. |
| **`internal/messages/`** | **Thread Messages** |
| `messages.module.ts` | Registers `MessagesController`, `MessagesService`, `MessagesRepository`. |
| `messages.controller.ts` | Controller with route prefix `'communication/messages'`. |
| `messages.service.ts` | Send and list `MESSAGES` (`message_seq`, `body`, `sent_at`) tagged with sender (`USER` or `STAFF`). |
| `messages.repository.ts` | Persistence for sequential messages. |

---

### Business Module 9: Maintenance (Deferred to Final Stage)

Responsible for tenant maintenance requests filed under active rental contracts.

- **ERD Entities Owned**: `MAINTENANCE_REQUEST`.
- **Allowed Dependencies**: `Rentals`, `Operations`, `Identity`.

| File / Directory | Purpose & Responsibilities |
|---|---|
| `src/modules/maintenance/maintenance.module.ts` | Top-level Maintenance module. Aggregates internal sub-modules and exports `MaintenanceFacade`. |
| `src/modules/maintenance/maintenance.facade.ts` | Public entry point for maintenance queries. |
| `src/modules/maintenance/public/maintenance.types.ts` | Public maintenance contracts. |
| **`internal/requests/`** | **Tenant Maintenance Requests** |
| `requests.module.ts` | Registers `RequestsController`, `RequestsService`, `RequestsRepository`. |
| `requests.controller.ts` | Controller with route prefix `'maintenance/requests'`. |
| `requests.service.ts` | Tenant files `MAINTENANCE_REQUEST` under an active `RENTAL_CONTRACT` (verified via `RentalsFacade`); staff reviews, dispatches to `Operations`, updates status (`submitted -> forwarded -> completed`). |
| `requests.repository.ts` | Persistence for maintenance requests. |

---

### Testing & Architecture Verification Suite

| File | Purpose & Responsibilities |
|---|---|
| `test/app.e2e-spec.ts` | End-to-end integration test booting the full application via Supertest. Verifies that `GET /api/v1/health` responds with HTTP 200, and verifies that unimplemented business endpoints return HTTP 404. |
| `test/architecture/module-boundaries.spec.ts` | Architecture test parsing TypeScript AST to enforce modular monolith boundary rules: rejects forbidden cross-module internal imports, validates allowed dependency directions, and asserts cycle-free imports. |
| `test/support/module-boundaries.ts` | Static analysis engine powering the architecture tests. Analyzes imports, exports, and dynamic imports across all project source files. |
| `test/support/fixtures/README.md` | Documentation for reusable test fixtures, mock datasets, and generators. |
| `test/integration/README.md` | Documentation outlining the future PostgreSQL test suite once persistence is integrated. |

---

### Database & Documentation Artifacts

| File | Purpose & Responsibilities |
|---|---|
| `database/migrations/README.md` | Notes and standards for future schema migration tools (e.g. Prisma, Drizzle, Kysely, or Flyway). |
| `database/seeds/README.md` | Notes and standards for development database seed scripts and deterministic test data. |
| `docs/architecture/decisions/0001-modular-monolith.md` | Architecture Decision Record (ADR) documenting the rationale for selecting a modular monolith over microservices. |
| `docs/architecture/module-boundaries.md` | Specification of allowed dependency directions, export rules, and privacy invariants between business modules. |
| `docs/architecture/module-dependencies.md` | Definitive specification of inter-module dependency reasons, data ownership, facade methods, and cycle-free guarantees. |
| `docs/architecture/overview.md` | High-level system architecture document covering components, boundaries, concurrency, and transactions. |
| `docs/business-rules/availability.md` | Business rules governing calendar availability, capacity checks, and reservation locks. |
| `docs/business-rules/permissions.md` | Role-based and attribute-based access control policies across user roles (student, landlord, staff, admin). |
| `docs/business-rules/rental-lifecycle.md` | State machine specification for rental applications, approvals, contracts, cancellations, and extensions. |
| `docs/business-rules/review-eligibility.md` | Business rules defining when a tenant or roommate is eligible to submit a review based on confirmed stays. |
| `docs/database/data-dictionary.md` | Comprehensive database table and column dictionary detailing types, nullability, constraints, and relationships. |
| `docs/database/erd.md` | Entity-Relationship Diagram (ERD) and relational mapping documentation. |
| `docs/database/ddl/0001-identity.sql` | PostgreSQL DDL script creating the Identity family: `users`, profiles, credentials, sessions, universities/campuses and the role subtypes (`students`, `landlords`, `staff`, `moderators`, `admins`). |
| `docs/database/ddl/0002-properties-entity.sql` | PostgreSQL DDL script creating the Properties family: `apartments`, `rooms`, `amenities`, verifications, and `listings`. |
| `docs/idea/apartment_rental_project.md` | Project proposal and business problem description for student accommodation rental. |
| `docs/idea/nuzulna_apartment_rental_platform_proposal.md` | Detailed proposal outline, target audience, core features, and platform workflow. |

---

## 6. How to Implement a New Feature / Operation

When implementing a new business operation (e.g., submitting a rental application), follow this strict checklist:

1. **Locate the Owning Internal Feature**: Identify which internal module owns the data and lifecycle (e.g., `src/modules/rentals/internal/applications/`).
2. **Define the Request DTO**:
   Create a DTO file under `internal/applications/dto/` with runtime validation (e.g., using `class-validator` / `zod`).
3. **Add Repository Query**:
   Implement the exact database query or transaction in `rental-applications.repository.ts`.
4. **Implement Service Operation**:
   In `rental-applications.service.ts`, implement the business rules, validation, and repository coordination.
5. **Expose Controller Route**:
   Add the HTTP route handler in `rental-applications.controller.ts` with appropriate HTTP method (`@Get`, `@Post`), path, and status code.
6. **Cross-Module Access**:
   If another module needs this feature, expose a method on `RentalsFacade` (`rentals.facade.ts`) and declare any shared data transfer types in `public/`.
7. **Write Tests**:
   Add unit tests (`*.spec.ts`) verifying success, validation errors, and permission rejections.
8. **Run Verification**:
   Execute `npm run check` (`typecheck`, `lint`, `format:check`, `test`, `test:architecture`, `build`) before committing.
