# Technology Guide: OpenAPI & Swagger UI with Zod Integration

## 1. What is OpenAPI & Swagger?

The [OpenAPI Specification](https://swagger.io/specification/) (formerly Swagger) is the industry standard for describing RESTful APIs in a machine-readable, language-agnostic format (YAML or JSON).

In Nuzulna Backend, OpenAPI serves two major purposes:
1. **Interactive API Explorer (Swagger UI)**: A visual, interactive web interface hosted at `/api/docs` where developers, frontend engineers, and QA can inspect and test endpoints directly.
2. **Automated Specification Export (`docs/openapi.yml`)**: An automatically generated OpenAPI 3.0 specification file kept in version control, usable for SDK generation, contract testing, and documentation portals.

---

## 2. Architecture & Design in Nuzulna

```text
NestJS Controllers & Zod DTOs
       │
       ▼
[setupOpenApi (src/platform/http/openapi/openapi.setup.ts)]
  │  - Integrates nestjs-zod DTO schemas into Swagger components
  │  - Configures DocumentBuilder (Title, Version, Bearer Auth)
  │  - Mounts Swagger UI at /api/docs (in development/staging)
  │
  ├──────────────────────────────────┐
  ▼                                  ▼
[Runtime Swagger UI]        [Automated YAML Generator]
Served at /api/docs         writeOpenApiYaml(doc)
(Interactive testing)       Emits docs/openapi.yml
```

---

## 3. How OpenAPI is Configured

### Layer 1: Core Setup (`src/platform/http/openapi/openapi.setup.ts`)
```typescript
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import * as nestjsZod from 'nestjs-zod';
import * as yaml from 'yaml';

export function setupOpenApi(app: INestApplication): OpenAPIObject {
  // 1. Compatibility hook for nestjs-zod DTO translation
  const patchFn = (nestjsZod as Record<string, unknown>)['patchNestJsSwagger'] as (() => void) | undefined;
  if (typeof patchFn === 'function') {
    patchFn();
  }

  // 2. Configure API metadata & security schemes
  const config = new DocumentBuilder()
    .setTitle('Nuzulna Backend API')
    .setDescription('Modular Monolith API Specification')
    .setVersion('1.0.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Enter your JWT bearer token',
      },
      'JWT-auth',
    )
    .build();

  // 3. Generate raw document with operationId naming convention
  const rawDocument = SwaggerModule.createDocument(app, config, {
    operationIdFactory: (controllerKey: string, methodKey: string) =>
      `${controllerKey}_${methodKey}`,
  });

  // 4. Post-process and clean up Zod DTO schemas in OpenAPI components
  const document =
    typeof nestjsZod.cleanupOpenApiDoc === 'function'
      ? nestjsZod.cleanupOpenApiDoc(rawDocument)
      : rawDocument;

  // 5. Mount Swagger UI only in non-production environments
  const nodeEnv = process.env.NODE_ENV || 'development';
  if (nodeEnv !== 'production') {
    SwaggerModule.setup('api/docs', app, document, {
      swaggerOptions: {
        persistAuthorization: true,
      },
    });
  }

  return document;
}
```

### Layer 2: Automatic Sync on Server Boot (`src/main.ts`)
Whenever you start the development server (`npm run start:dev`):
```typescript
if (!config.isProduction) {
  const document = setupOpenApi(app);
  if (config.isDevelopment) {
    writeOpenApiYaml(document); // docs/openapi.yml updates automatically!
  }
}
```
You never have to worry about the static YAML specification falling behind your code.

### Layer 3: Headless CLI Generator (`src/generate-openapi.ts`)
For CI/CD pipelines, documentation generators, or git pre-commit hooks, you can generate `docs/openapi.yml` without starting a network server:
```bash
npm run openapi:generate
```
This boots the NestJS dependency container in headless mode, builds the specification, writes `docs/openapi.yml`, and exits cleanly with code 0.

---

## 4. Developer Guide: How to Document Endpoints

Thanks to `nestjs-zod`, you get OpenAPI documentation **for free** simply by writing Zod schemas and DTOs:

### 1. Documenting Request Payloads with Zod DTOs
```typescript
import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';

export const CreateListingSchema = z.object({
  title: z.string().min(5).max(100).describe('Headline title for listing'),
  pricePerMonth: z.coerce.number().positive().describe('Monthly rent in USD'),
  propertyId: z.string().uuid().describe('UUID of the parent property'),
});

export class CreateListingDto extends createZodDto(CreateListingSchema) {}
```
Zod descriptions, types, and constraints (min, max, format) are automatically translated into OpenAPI schema properties.

### 2. Documenting Controller Endpoints
Use standard `@nestjs/swagger` decorators on controllers:

```typescript
import { Controller, Post, Body, Inject } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { CreateListingDto } from './dto/create-listing.dto.js';
import { ListingsService } from './listings.service.js';

@ApiTags('Properties - Listings')
@ApiBearerAuth('JWT-auth')
@Controller('properties/listings')
export class ListingsController {
  constructor(
    @Inject(ListingsService) private readonly listingsService: ListingsService,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Create a new rental listing' })
  @ApiResponse({ status: 201, description: 'Listing created successfully' })
  @ApiResponse({ status: 400, description: 'Validation failed' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async create(@Body() dto: CreateListingDto) {
    return this.listingsService.createListing(dto);
  }
}
```

### 3. Accessing Swagger UI
Start the local server:
```bash
npm run start:dev
```
Open your browser and navigate to:
```text
http://127.0.0.1:3000/api/docs
```
You can authorize using your JWT token via the "Authorize" button, and test endpoints interactively.
