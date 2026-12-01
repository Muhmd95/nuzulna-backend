# Technology Guide: NestJS

## 1. What is NestJS?

[NestJS](https://nestjs.com/) is a progressive Node.js framework for building efficient, reliable, and scalable enterprise server-side applications. It leverages modern TypeScript and combines elements of Object-Oriented Programming (OOP), Functional Programming (FP), and Functional Reactive Programming (FRP).

In Nuzulna Backend, NestJS serves as the structural foundation of our **Modular Monolith**.

---

## 2. Why NestJS for Nuzulna?

1. **Enterprise Architecture Out of the Box**: Provides strong architectural guidelines (dependency injection, encapsulation, modularity) that prevent codebases from degrading into unmaintainable "spaghetti" scripts.
2. **Clear Domain Boundaries**: Nest's `@Module` system enables physical and logical separation of business domains (Identity, Properties, Rentals, Discovery, Reviews, Viewings).
3. **Pluggable Middleware Pipeline**: Standardized interceptors, pipes, filters, and guards ensure cross-cutting concerns (validation, logging, telemetry, security) are handled consistently.
4. **First-Class TypeScript Support**: Native TypeScript design enables strict type safety across the entire request-response cycle.

---

## 3. The 3-Tier Layered Pattern in Nuzulna

Every internal sub-feature across all 6 business domains adheres to the **Controller → Service → Repository** pattern:

```text
HTTP Request
     │
     ▼
[Controller]   (@Controller)  --> HTTP routing, DTO extraction, status code mapping
     │
     ▼
[Service]      (@Injectable)  --> Business logic, domain rules, validation orchestration
     │
     ▼
[Repository]   (@Injectable)  --> Data querying, database persistence, transaction management
```

### Layer Responsibilities
- **Controllers**: Responsible *only* for the HTTP protocol. They parse routes, request headers, cookies, query parameters, and request bodies. Controllers **never** execute business decisions or SQL queries.
- **Services**: Own the core domain business rules. They orchestrate workflows, validate invariants, call repositories, and trigger events. Services **never** interact with low-level HTTP `req` or `res` objects.
- **Repositories**: Own all data access logic. They interact with the database driver, ORM, or SQL query builders. All SQL and persistence logic is strictly contained here.

---

## 4. Key NestJS Building Blocks & Patterns Used

### 1. `@Module({ imports, controllers, providers, exports })`
The fundamental unit of encapsulation:
- **`providers`**: Classes instantiated and managed by the Nest Dependency Injection (DI) container. Providers are **private** to the module by default.
- **`exports`**: The explicit subset of providers that other modules are allowed to inject.
- **`imports`**: The external modules brought in to use their exported tools.
- **`controllers`**: HTTP routers registered with the application.

### 2. Global Modules (`@Global()`)
Modules decorated with `@Global()` are registered once in `AppModule` and made available everywhere without requiring other modules to import them:
- `ConfigurationModule`: Exposes `ConfigurationService`.
- `PlatformHttpModule`: Registers global `ZodValidationPipe` via `APP_PIPE`.
- `AppLoggerModule`: Exposes `Logger`.
- `TelemetryModule`: Exposes `TracingService`.

### 3. Business Facades (`*.facade.ts`)
To prevent tight coupling between business modules:
- Internal services (`AuthenticationService`, `UsersService`, `AdminService`) remain private inside their module.
- Each business domain exports a single **Facade** class (e.g. `IdentityFacade`, `PropertiesFacade`).
- External modules only inject the Facade to interact across domain boundaries.

### 4. Explicit `@Inject(ClassName)` Pattern
Constructors in Nuzulna use explicit parameter decorators:
```typescript
@Injectable()
export class ListingsService {
  constructor(
    @Inject(ListingsRepository) private readonly repository: ListingsRepository,
    @Inject(Logger) private readonly logger: Logger,
  ) {}
}
```
**Why?** Under strict NodeNext ESM and high-performance test runners (Vitest), TypeScript decorator metadata (`emitDecoratorMetadata`) can sometimes be stripped. Using `@Inject(ClassName)` guarantees deterministic, error-free dependency resolution.

### 5. Application Lifecycle & Graceful Shutdown
In `src/main.ts`:
- `app.enableShutdownHooks()`: Catches process termination signals (`SIGTERM`, `SIGINT`) to gracefully flush logs, close open database connections, and shut down OpenTelemetry before the process exits.
- `configureHttp(app)`: Sets global routing prefix `api/v1` and attaches global pipes.
