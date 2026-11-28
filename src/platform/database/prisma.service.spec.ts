import { describe, expect, it, vi } from 'vitest';
import type { ConfigurationService } from '../configuration/configuration.service.js';
import { PrismaService } from './prisma.service.js';

describe('PrismaService', () => {
  it('configures pg.Pool size and timeouts from ConfigurationService and closes pool on destroy', async () => {
    const config = {
      databaseUrl: 'postgresql://postgres:postgres@localhost:5432/nuzulna_test',
      dbPoolMax: 12,
      dbPoolIdleTimeoutMs: 15000,
      dbPoolConnectionTimeoutMs: 5000,
    } as ConfigurationService;

    const service = new PrismaService(config);
    const pool = (
      service as unknown as {
        pool: {
          options: {
            max?: number;
            idleTimeoutMillis?: number;
            connectionTimeoutMillis?: number;
          };
          end: () => Promise<void>;
        };
      }
    ).pool;

    expect(pool.options.max).toBe(12);
    expect(pool.options.idleTimeoutMillis).toBe(15000);
    expect(pool.options.connectionTimeoutMillis).toBe(5000);

    const disconnectSpy = vi
      .spyOn(service, '$disconnect')
      .mockResolvedValue(undefined);
    const poolEndSpy = vi.spyOn(pool, 'end').mockResolvedValue(undefined);

    await service.onModuleDestroy();

    expect(disconnectSpy).toHaveBeenCalledTimes(1);
    expect(poolEndSpy).toHaveBeenCalledTimes(1);
  });
});
