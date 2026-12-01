# Unified Feature Slice Template

Copy and rename `<feature>`, `<Feature>`, `<operation>`, `<Operation>` when writing a slice by hand. All relative imports must end with `.js`.

## 1. `dto/<feature>.dto.ts`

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

## 2. `<feature>.types.ts`

```ts
export interface CreateExampleInput {
  readonly title: string;
}

export interface CreatedExampleRecord {
  readonly id: bigint;
  readonly title: string;
  readonly created_at: Date;
}
```

## 3. `<feature>.repository.ts`

```ts
import { Inject, Injectable } from '@nestjs/common';
import { parsePrismaError } from '../../../../platform/database/prisma-error.mapper.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type {
  CreatedExampleRecord,
  CreateExampleInput,
} from './example.types.js';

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
  if (error instanceof DomainError) {
    throw error;
  }

  const dbError = parsePrismaError(error);
  if (!dbError) {
    throw error;
  }

  if (dbError.kind === 'UNIQUE') {
    throw DomainError.conflict(
      'EXAMPLE_ALREADY_EXISTS',
      'A conflicting record already exists.',
    );
  }

  if (dbError.kind === 'FOREIGN_KEY' || dbError.kind === 'NOT_FOUND') {
    throw DomainError.notFound(
      'EXAMPLE_NOT_FOUND',
      'Referenced record was not found.',
    );
  }

  if (dbError.kind === 'CHECK') {
    throw DomainError.validation(
      'CONSTRAINT_VIOLATION',
      'Input violates database constraints.',
    );
  }

  throw error;
}
```

## 4. `<feature>.service.ts`

```ts
import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { ExampleRepository } from './example.repository.js';
import {
  type CreateExampleDto,
  CreateExampleResponseDto,
} from './dto/example.dto.js';

@Injectable()
export class ExampleService {
  constructor(
    @Inject(ExampleRepository)
    private readonly repository: ExampleRepository,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  async create(dto: CreateExampleDto): Promise<CreateExampleResponseDto> {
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
  }
}
```

## 5. `<feature>.controller.ts`

```ts
import { Body, Controller, HttpCode, HttpStatus, Inject, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ExampleService } from './example.service.js';
import {
  CreateExampleDto,
  CreateExampleResponseDto,
} from './dto/example.dto.js';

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

## 6. `<feature>.module.ts`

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
