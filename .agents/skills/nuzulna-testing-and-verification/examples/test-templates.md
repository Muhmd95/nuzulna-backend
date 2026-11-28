# Unified Test Templates

## 1. Service Unit Spec (`<feature>.service.spec.ts`)

```ts
import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import { TracingService } from '../../../../platform/telemetry/tracing.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type { ExampleRepository } from './example.repository.js';
import { ExampleService } from './example.service.js';

describe('ExampleService', () => {
  function createSut() {
    const createExample = vi.fn().mockResolvedValue({
      id: 1n,
      title: 'Sample',
      created_at: new Date('2026-11-28T10:00:00.000Z'),
    });
    const repository = { createExample } as unknown as ExampleRepository;
    const tracing = new TracingService();
    const withSpanSpy = vi.spyOn(tracing, 'withSpan');
    const logSpy = vi.fn();
    const logger = { log: logSpy } as unknown as Logger;

    const service = new ExampleService(repository, tracing, logger);
    return { service, createExample, withSpanSpy, logSpy };
  }

  it('creates an example, traces, and logs safely', async () => {
    const { service, createExample, withSpanSpy, logSpy } = createSut();

    const result = await service.create({ title: 'Sample' });

    expect(withSpanSpy).toHaveBeenCalledWith(
      'ExampleService.create',
      expect.any(Function),
    );
    expect(createExample).toHaveBeenCalledWith({ title: 'Sample' });
    expect(logSpy).toHaveBeenCalledWith({ exampleId: '1' }, 'Example created');
    expect(result).toEqual({
      example_id: '1',
      title: 'Sample',
      created_at: '2026-11-28T10:00:00.000Z',
    });
  });

  it('propagates DomainError from repository', async () => {
    const { service, createExample } = createSut();
    createExample.mockRejectedValue(
      DomainError.conflict('EXAMPLE_ALREADY_EXISTS', 'Duplicate'),
    );

    await expect(service.create({ title: 'Sample' })).rejects.toMatchObject({
      code: 'EXAMPLE_ALREADY_EXISTS',
      category: 'CONFLICT',
    });
  });
});
```

## 2. Repository Unit Spec (`<feature>.repository.spec.ts`)

```ts
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../../platform/database/prisma.service.js';
import { ExampleRepository } from './example.repository.js';

describe('ExampleRepository', () => {
  it('maps P2002 to DomainError.conflict', async () => {
    const createMock = vi.fn().mockRejectedValue({ code: 'P2002' });
    const prisma = {
      examples: { create: createMock },
    } as unknown as PrismaService;
    const repo = new ExampleRepository(prisma);

    await expect(repo.createExample({ title: 'Sample' })).rejects.toMatchObject(
      {
        name: 'DomainError',
        code: 'EXAMPLE_ALREADY_EXISTS',
        category: 'CONFLICT',
      },
    );
  });
});
```

## 3. Rolled-Back PostgreSQL Spec (`test/database/<module>-<feature>.db-spec.ts`)

```ts
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigurationService } from '../../src/platform/configuration/configuration.service.js';
import { PrismaService } from '../../src/platform/database/prisma.service.js';
import { ExampleRepository } from '../../src/modules/module/internal/example/example.repository.js';

class RollbackTransactionSignal extends Error {
  constructor() {
    super('ROLLBACK_TEST_TRANSACTION');
  }
}

describe('ExampleRepository (PostgreSQL)', () => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL must be set to run database tests.');
  }

  const prisma = new PrismaService({
    databaseUrl,
    dbPoolMax: 5,
    dbPoolIdleTimeoutMs: 10_000,
    dbPoolConnectionTimeoutMs: 10_000,
  } as ConfigurationService);

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.onModuleDestroy();
  });

  async function inRolledBackTx(
    fn: (repo: ExampleRepository) => Promise<void>,
  ): Promise<void> {
    try {
      await prisma.$transaction(
        async (tx) => {
          const repo = new ExampleRepository(tx as unknown as PrismaService);
          await fn(repo);
          throw new RollbackTransactionSignal();
        },
        { maxWait: 10_000, timeout: 15_000 },
      );
    } catch (error: unknown) {
      if (error instanceof RollbackTransactionSignal) return;
      throw error;
    }
  }

  it('persists inside rolled-back transaction', async () => {
    await inRolledBackTx(async (repo) => {
      const created = await repo.createExample({ title: 'DB check' });
      expect(created.title).toBe('DB check');
    });
  });
});
```
