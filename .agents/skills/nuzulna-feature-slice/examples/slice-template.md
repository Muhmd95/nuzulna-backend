# Unified Feature Slice Template

Copy and rename `<feature>`, `<Feature>`, `<operation>`, `<Operation>` when writing a slice by hand. All relative imports must end with `.js`.

## 1. `dto/<operation>.dto.ts`

```ts
import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';

export const CreateExampleSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, 'Title must be at least 3 characters.')
    .max(120, 'Title must be at most 120 characters.')
    .describe('Human-readable title'),
});

export class CreateExampleDto extends createZodDto(CreateExampleSchema) {}

export const CreateExampleResponseSchema = z.object({
  example_id: z.string().describe('Created resource ID'),
  title: z.string().describe('Resource title'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
});

export class CreateExampleResponseDto extends createZodDto(
  CreateExampleResponseSchema,
) {}
```

## 2. `<feature>.repository.ts`

```ts
import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';

export interface CreateExampleInput {
  readonly title: string;
}

export interface CreatedExampleRecord {
  readonly id: bigint;
  readonly title: string;
  readonly created_at: Date;
}

@Injectable()
export class ExampleRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  async createExample(
    input: CreateExampleInput,
  ): Promise<CreatedExampleRecord> {
    try {
      return await this.prisma.examples.create({
        data: { title: input.title },
        select: {
          id: true,
          title: true,
          created_at: true,
        },
      });
    } catch (error: unknown) {
      mapExamplePersistenceError(error);
    }
  }
}

function mapExamplePersistenceError(error: unknown): never {
  if (typeof error === 'object' && error !== null) {
    const err = error as {
      code?: string;
      meta?: {
        code?: string;
        driverAdapterError?: {
          cause?: { code?: string; originalCode?: string };
        };
      };
    };
    const pgCode =
      err.meta?.driverAdapterError?.cause?.originalCode ??
      err.meta?.driverAdapterError?.cause?.code ??
      err.meta?.code;

    if (err.code === 'P2002' || pgCode === '23505') {
      throw DomainError.conflict(
        'EXAMPLE_ALREADY_EXISTS',
        'A conflicting record already exists.',
      );
    }
    if (pgCode === '23514') {
      throw DomainError.validation(
        'EXAMPLE_CONSTRAINT_VIOLATION',
        'Input violates database constraints.',
      );
    }
  }
  throw error;
}
```

## 3. `<feature>.service.ts`

```ts
import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { TracingService } from '../../../../platform/telemetry/tracing.service.js';
import { ExampleRepository } from './example.repository.js';
import {
  type CreateExampleDto,
  CreateExampleResponseDto,
} from './dto/create-example.dto.js';

@Injectable()
export class ExampleService {
  constructor(
    @Inject(ExampleRepository)
    private readonly repository: ExampleRepository,
    @Inject(TracingService)
    private readonly tracing: TracingService,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  async create(dto: CreateExampleDto): Promise<CreateExampleResponseDto> {
    return this.tracing.withSpan('ExampleService.create', async () => {
      const created = await this.repository.createExample({
        title: dto.title,
      });

      const exampleId = created.id.toString();
      this.logger.log({ exampleId }, 'Example created');

      return CreateExampleResponseDto.create({
        example_id: exampleId,
        title: created.title,
        created_at: created.created_at.toISOString(),
      } satisfies CreateExampleResponseDto);
    });
  }
}
```

## 4. `<feature>.controller.ts`

```ts
import { Body, Controller, HttpCode, HttpStatus, Inject, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ExampleService } from './example.service.js';
import {
  CreateExampleDto,
  CreateExampleResponseDto,
} from './dto/create-example.dto.js';

@ApiTags('Module - Example')
@Controller('module/examples')
export class ExampleController {
  constructor(
    @Inject(ExampleService)
    private readonly service: ExampleService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create an example resource' })
  @ApiResponse({
    status: HttpStatus.CREATED,
    type: CreateExampleResponseDto,
    description: 'Example created',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Request validation failed',
  })
  async create(
    @Body() dto: CreateExampleDto,
  ): Promise<CreateExampleResponseDto> {
    return this.service.create(dto);
  }
}
```

## 5. `<feature>.module.ts`

```ts
import { Module } from '@nestjs/common';
import { ExampleController } from './example.controller.js';
import { ExampleRepository } from './example.repository.js';
import { ExampleService } from './example.service.js';

@Module({
  controllers: [ExampleController],
  providers: [ExampleService, ExampleRepository],
  exports: [ExampleService],
})
export class ExampleModule {}
```
