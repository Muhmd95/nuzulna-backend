# Technologies & Core Stack Documentation

This directory provides comprehensive guides for each foundational technology and library used in the **Nuzulna Backend** architecture. Each guide explains **what** the technology is, **why** it was chosen for this modular monolith, **how** it is configured in this repository, and **code examples** for developers.

---

## Technology Index

| Technology / Tool | Category | Repository Location | Documentation Link |
|---|---|---|---|
| **Zod & nestjs-zod** | Schema & Validation | `src/platform/configuration/`, `src/shared/schemas/`, `src/platform/http/pipes/` | [Zod Guide](./zod.md) |
| **OpenAPI & Swagger UI** | API Explorer & Contract Export | `src/platform/http/openapi/`, `src/generate-openapi.ts` | [Swagger & OpenAPI Guide](./swagger-openapi.md) |
| **OpenTelemetry (OTel)** | Observability & Tracing | `src/platform/telemetry/`, `src/main.ts` | [OpenTelemetry Guide](./open-telemetry.md) |
| **Pino & nestjs-pino** | Structured Logging | `src/platform/logger/`, `src/main.ts` | [Pino Logging Guide](./pino-logging.md) |
| **NestJS** | Framework & Monolith Runtime | `src/app.module.ts`, `src/modules/`, `src/platform/` | [NestJS Architecture Guide](./nestjs.md) |
| **TypeScript & NodeNext ESM** | Language & Module System | `tsconfig.json`, `package.json` | [TypeScript & Pure ESM Guide](./typescript-esm.md) |
| **Vitest & Oxlint** | Testing & Quality Tooling | `vitest.config.ts`, `.oxlintrc.json`, `test/` | [Vitest & Oxlint Guide](./vitest-and-oxlint.md) |
| **Cloudinary & Multer** | Server-Side Image Upload (WebP) & Deletion | `src/platform/cloudinary/`, `src/platform/configuration/` | [Cloudinary Guide](./cloudinary.md) |

---

## Architectural Synergy: How They Work Together

```text
HTTP Request
     │
     ▼
[OpenTelemetry NodeSDK] (src/main.ts)
  │  Creates Root Trace (W3C traceId & spanId)
  │  Hooks into Node.js HTTP & Express lifecycle
  │
  ▼
[Pino Logger (pino-http)] (AppLoggerModule)
  │  Attaches active traceId & spanId to log context
  │  Injects / propagates x-request-id header
  │  Redacts sensitive fields (passwords, tokens, cookies)
  │
  ▼
[ZodValidationPipe] (PlatformHttpModule)
  │  Validates incoming request payload against Zod DTO schema
  │  Coerces query params & numbers safely
  │  Fails fast with HTTP 400 Bad Request if invalid
  │
  ▼
[Multer Interceptor] (Optional on image endpoints — createImageMulterOptions)
  │  Parses multipart/form-data into memory buffer (no disk temp files)
  │  Enforces max size (UPLOAD_MAX_FILE_SIZE_MB) & allowed image MIME types
  │
  ▼
[NestJS Controller & Service] (src/modules/*)
  │  Executes domain business rules within 3-layer architecture
  │  Calls @Global() CloudinaryService (uploadImage / uploadImages / deleteImage / deleteImages)
  │  Optional: creates child sub-spans via TracingService.withSpan()
  │  Emits structured logs via injected Logger
  │
  ▼
HTTP Response (with x-request-id header)
```

Each technology was deliberately chosen for high performance, zero runtime bloat, strict type safety, and seamless developer experience without requiring heavy external dependencies during local development.
