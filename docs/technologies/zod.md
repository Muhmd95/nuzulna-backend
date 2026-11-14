# Technology Guide: Zod & nestjs-zod

## 1. What is Zod?

[Zod](https://zod.dev/) is a TypeScript-first schema declaration and validation library. With Zod, you declare a schema once, and Zod automatically infers the static TypeScript type. It provides runtime validation with zero dependencies and runs identically in Node.js, browsers, and serverless environments.

[`nestjs-zod`](https://github.com/risen228/nestjs-zod) bridges Zod with NestJS, turning Zod schemas into valid NestJS DTO classes that integrate with OpenAPI/Swagger and NestJS validation pipes.

---

## 2. Why Zod Instead of `class-validator`?

In traditional NestJS applications, validation is often done with `class-validator` and `class-transformer`. However, in modern enterprise architectures—especially using pure ESM (`NodeNext`) and strict TypeScript—`class-validator` presents significant drawbacks:

| Feature / Criteria | `class-validator` + `class-transformer` | Zod + `nestjs-zod` |
|---|---|---|
| **Type Synchronization** | Duplicate effort: You must define the TypeScript class properties and add decorators separately. They can drift apart. | **Single source of truth**: TypeScript types are automatically inferred via `z.infer<typeof schema>`. |
| **ESM & Metadata Reliability** | Heavily relies on experimental `reflect-metadata` and `emitDecoratorMetadata`. Breaks or behaves unpredictably with bundlers (Vite, esbuild, SWC) or pure ESM. | **Zero reflection requirement**: Plain TypeScript code with no compiler metadata dependencies. |
| **Type Transformations** | Transforms require complex decorators (`@Type(() => Number)`) that often fail on nested objects or arrays. | **Built-in coercion & transform**: `z.coerce.number()`, `.transform()`, `.default()`, `.trim()`. |
| **Error Messages** | Unwieldy nested error objects requiring custom mappers. | Structured, formatted array of issues (`issue.path`, `issue.message`). |
| **Performance** | Slower due to reflective prototype inspection. | Significantly faster execution time. |

---

## 3. How Zod is Implemented in Nuzulna

Zod operates across three distinct layers in this codebase:

### Layer A: Environment Configuration Validation (`env.schema.ts`)
Located in `src/platform/configuration/env.schema.ts`.

Before the NestJS container even starts, environment variables from `.env` are parsed and strictly validated:

```typescript
import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default('127.0.0.1'),
  DATABASE_URL: z.string().url(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  OTEL_SERVICE_NAME: z.string().default('nuzulna-backend'),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().url().optional().or(z.literal('').transform(() => undefined)),
});

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    const formatted = result.error.issues
      .map((issue) => `  - [${issue.path.join('.')}] ${issue.message}`)
      .join('\n');
    throw new Error(`Environment validation failed:\n${formatted}`);
  }
  return result.data;
}
```

**Benefits**:
- **Fail-Fast**: If `DATABASE_URL` is missing or invalid, the app immediately crashes at launch with a clear, readable error message before opening any ports.
- **Strong Typing**: `ConfigurationService` exposes strictly typed getters based on `EnvConfig`.

---

### Layer B: Global HTTP Request Validation (`ZodValidationPipe`)
Located in `src/platform/http/pipes/zod-validation.pipe.ts` and registered globally in `src/platform/http/http.module.ts`.

All incoming HTTP request bodies, route parameters, and query parameters decorated with a Zod DTO are automatically validated. If validation fails, `ZodValidationPipe` converts the error into an HTTP 400 Bad Request response containing the validation errors.

---

### Layer C: Shared Schemas & Reusable Primitives (`common.schemas.ts`)
Located in `src/shared/schemas/common.schemas.ts`.

Contains reusable building blocks used across all 6 business domains:
- **`UuidSchema`**: Validates standard RFC 4122 UUID strings (e.g. for entity IDs).
- **`PaginationQuerySchema`**: Validates pagination query parameters, safely coercing `page` (min 1, default 1) and `limit` (min 1, max 100, default 20).
- **`PaginatedResponseSchema<T>`**: Generic helper function creating standard paginated response envelope schemas (`data: T[]`, `total`, `page`, `limit`, `totalPages`).

---

## 4. Developer Guide: How to Write DTOs with Zod

When creating a new endpoint in a business module (e.g., `src/modules/properties/internal/listings/`):

### Step 1: Define the Zod Schema and DTO
```typescript
// internal/listings/dto/create-listing.dto.ts
import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';

export const CreateListingSchema = z.object({
  title: z.string().min(5).max(100),
  description: z.string().min(20),
  pricePerMonth: z.coerce.number().positive(),
  propertyId: z.string().uuid(),
  amenities: z.array(z.string()).default([]),
});

// Create a NestJS-compatible DTO class from the Zod schema:
export class CreateListingDto extends createZodDto(CreateListingSchema) {}
```

### Step 2: Use in Controller
```typescript
// internal/listings/listings.controller.ts
import { Controller, Post, Body, Inject } from '@nestjs/common';
import { CreateListingDto } from './dto/create-listing.dto.js';
import { ListingsService } from './listings.service.js';

@Controller('properties/listings')
export class ListingsController {
  constructor(
    @Inject(ListingsService) private readonly listingsService: ListingsService,
  ) {}

  @Post()
  async create(@Body() dto: CreateListingDto) {
    // dto is 100% type-safe and pre-validated!
    return this.listingsService.createListing(dto);
  }
}
```
