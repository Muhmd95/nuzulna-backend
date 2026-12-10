# Unified Feature Slice Template

Copy and rename `<feature>`, `<Feature>`, `<operation>`, `<Operation>` when writing a slice by hand. All relative imports must end with `.js`.

## 1. `dto/<feature>.dto.ts`

```ts
import { z } from 'zod';
import { createZodDto } from 'nestjs-zod';

const PositiveIdSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d*$/, 'ID must be a positive integer string.');

const KeysetCursorSchema = z.object({
  after_created_at: z.string().datetime(),
  after_id: z.string(),
});

export class ExampleIdParamDto extends createZodDto(
  z.object({ exampleId: PositiveIdSchema.describe('Target example ID') }),
) {}

export const CreateExampleSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, 'Title must be at least 3 characters.')
    .max(120, 'Title must be at most 120 characters.')
    .describe('Human-readable title'),
});

export class CreateExampleDto extends createZodDto(CreateExampleSchema) {}

export const ListExamplesQuerySchema = z
  .object({
    search: z.string().trim().min(1).max(100).optional().describe('Title search'),
    min_price: z.coerce.number().int().min(0).optional().describe('Min price'),
    max_price: z.coerce.number().int().min(0).optional().describe('Max price'),
    after_created_at: z.string().datetime().optional(),
    after_id: PositiveIdSchema.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .refine(
    (d) => (d.after_created_at === undefined) === (d.after_id === undefined),
    {
      message: 'after_created_at and after_id must be provided together.',
      path: ['after_created_at'],
    },
  )
  .refine(
    (d) =>
      d.min_price === undefined ||
      d.max_price === undefined ||
      d.min_price <= d.max_price,
    {
      message: 'min_price cannot be greater than max_price.',
      path: ['min_price'],
    },
  );

export class ListExamplesQueryDto extends createZodDto(
  ListExamplesQuerySchema,
) {}

export const ExampleResponseSchema = z.object({
  example_id: z.string().describe('Resource ID'),
  title: z.string().describe('Resource title'),
  created_at: z.string().datetime().describe('UTC creation timestamp'),
});

export class ExampleResponseDto extends createZodDto(ExampleResponseSchema) {}

export class ListExamplesResponseDto extends createZodDto(
  z.object({
    items: z.array(ExampleResponseSchema),
    next_cursor: KeysetCursorSchema.nullable(),
    has_more: z.boolean(),
  }),
) {}
```

## 2. `<feature>.types.ts`

```ts
export interface CreateExampleInput {
  readonly title: string;
}

export interface ListExamplesInput {
  readonly search?: string | undefined;
  readonly minPrice?: number | undefined;
  readonly maxPrice?: number | undefined;
  readonly afterCreatedAt?: Date | undefined;
  readonly afterId?: bigint | undefined;
  readonly limit: number;
}

export interface ExampleRecord {
  readonly id: bigint;
  readonly title: string;
  readonly created_at: Date;
}

export interface ExamplesPageRecord {
  readonly items: readonly ExampleRecord[];
  readonly hasMore: boolean;
}
```

## 3. `<feature>.repository.ts`

```ts
import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { parsePrismaError } from '../../../../platform/database/prisma-error.mapper.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type {
  CreateExampleInput,
  ExampleRecord,
  ExamplesPageRecord,
  ListExamplesInput,
} from './example.types.js';

const EXAMPLE_SELECT = {
  id: true,
  title: true,
  created_at: true,
} satisfies Prisma.examplesSelect;

@Injectable()
export class ExampleRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  async createExample(input: CreateExampleInput): Promise<ExampleRecord> {
    try {
      return await this.prisma.examples.create({
        data: { title: input.title },
        select: EXAMPLE_SELECT,
      });
    } catch (error: unknown) {
      mapExamplePersistenceError(error);
    }
  }

  async findExamples(input: ListExamplesInput): Promise<ExamplesPageRecord> {
    try {
      const filters: Prisma.examplesWhereInput[] = [];
      if (input.search !== undefined) {
        filters.push({ title: { contains: input.search, mode: 'insensitive' } });
      }
      if (input.minPrice !== undefined) {
        filters.push({ price: { gte: input.minPrice } });
      }
      if (input.maxPrice !== undefined) {
        filters.push({ price: { lte: input.maxPrice } });
      }
      if (input.afterCreatedAt !== undefined && input.afterId !== undefined) {
        filters.push({
          OR: [
            { created_at: { lt: input.afterCreatedAt } },
            { created_at: input.afterCreatedAt, id: { lt: input.afterId } },
          ],
        });
      }

      const rows = await this.prisma.examples.findMany({
        ...(filters.length > 0 ? { where: { AND: filters } } : {}),
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        take: input.limit + 1,
        select: EXAMPLE_SELECT,
      });

      const hasMore = rows.length > input.limit;
      return { items: hasMore ? rows.slice(0, input.limit) : rows, hasMore };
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
import type { AuthenticatedUser } from '../../../identity/public/auth.types.js';
import { ExampleRepository } from './example.repository.js';
import type { ExampleRecord } from './example.types.js';
import {
  type CreateExampleDto,
  ExampleResponseDto,
  type ListExamplesQueryDto,
  ListExamplesResponseDto,
} from './dto/example.dto.js';

@Injectable()
export class ExampleService {
  constructor(
    @Inject(ExampleRepository)
    private readonly repository: ExampleRepository,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  async create(
    actor: AuthenticatedUser,
    dto: CreateExampleDto,
  ): Promise<ExampleResponseDto> {
    const created = await this.repository.createExample({ title: dto.title });
    this.logger.log(
      { actorUserId: actor.userId, exampleId: created.id.toString() },
      'Example created',
    );
    return toExampleResponse(created);
  }

  async list(query: ListExamplesQueryDto): Promise<ListExamplesResponseDto> {
    const page = await this.repository.findExamples({
      limit: query.limit,
      ...(query.search !== undefined ? { search: query.search } : {}),
      ...(query.min_price !== undefined ? { minPrice: query.min_price } : {}),
      ...(query.max_price !== undefined ? { maxPrice: query.max_price } : {}),
      ...(query.after_created_at !== undefined
        ? { afterCreatedAt: new Date(query.after_created_at) }
        : {}),
      ...(query.after_id !== undefined
        ? { afterId: BigInt(query.after_id) }
        : {}),
    });

    const last = page.items[page.items.length - 1];
    return ListExamplesResponseDto.create({
      items: page.items.map(toExampleResponse),
      next_cursor:
        page.hasMore && last
          ? {
              after_created_at: last.created_at.toISOString(),
              after_id: last.id.toString(),
            }
          : null,
      has_more: page.hasMore,
    } satisfies ListExamplesResponseDto);
  }
}

function toExampleResponse(record: ExampleRecord): ExampleResponseDto {
  return ExampleResponseDto.create({
    example_id: record.id.toString(),
    title: record.title,
    created_at: record.created_at.toISOString(),
  } satisfies ExampleResponseDto);
}
```

## 5. `<feature>.controller.ts`

```ts
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser, Roles } from '../../../identity/public/auth.decorators.js';
import type { AuthenticatedUser } from '../../../identity/public/auth.types.js';
import { ExampleService } from './example.service.js';
import {
  CreateExampleDto,
  ExampleResponseDto,
  ListExamplesQueryDto,
  ListExamplesResponseDto,
} from './dto/example.dto.js';

@ApiTags('Module - Example')
@ApiBearerAuth('JWT-auth')
@Roles('admin')
@Controller('module/examples')
export class ExampleController {
  constructor(
    @Inject(ExampleService)
    private readonly service: ExampleService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create an example resource' })
  @ApiResponse({ status: HttpStatus.CREATED, type: ExampleResponseDto })
  @ApiResponse({ status: HttpStatus.BAD_REQUEST, description: 'Validation failed' })
  async create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: CreateExampleDto,
  ): Promise<ExampleResponseDto> {
    return this.service.create(actor, dto);
  }

  @Get()
  @Roles('admin', 'moderator')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'List example resources' })
  @ApiResponse({ status: HttpStatus.OK, type: ListExamplesResponseDto })
  async list(
    @Query() query: ListExamplesQueryDto,
  ): Promise<ListExamplesResponseDto> {
    return this.service.list(query);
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
