import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import type { ConfigurationService } from '../configuration/configuration.service.js';
import {
  AppThrottlerGuard,
  ThrottlerException,
} from './app-throttler.guard.js';
import { SkipRateLimit, Throttle } from './rate-limit.decorators.js';

class TestableAppThrottlerGuard extends AppThrottlerGuard {
  resolveTracker(req: Record<string, unknown>): Promise<string> {
    return this.getTracker(req);
  }
}

function createConfig(enabled = true): ConfigurationService {
  return {
    rateLimitEnabled: enabled,
    rateLimitShortTtlMs: 10_000,
    rateLimitShortLimit: 2,
    rateLimitTtlMs: 60_000,
    rateLimitLimit: 5,
  } as ConfigurationService;
}

class DemoController {
  open(this: void) {}

  @SkipRateLimit()
  health(this: void) {}

  @Throttle({
    short: { ttl: 10_000, limit: 1 },
    default: { ttl: 60_000, limit: 1 },
  })
  strict(this: void) {}
}

function createHttpContext(
  handler: (...args: never[]) => unknown,
  req: Record<string, unknown>,
) {
  const headers = new Map<string, string | number>();
  const res = {
    header: vi.fn((name: string, value: string | number) => {
      headers.set(name.toLowerCase(), value);
      return res;
    }),
  };

  const context = {
    getType: () => 'http',
    getClass: () => DemoController,
    getHandler: () => handler,
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => res,
    }),
  } as unknown as ExecutionContext;

  return { context, headers };
}

describe('AppThrottlerGuard', () => {
  it('tracks authenticated requests by userId even when IP is present', async () => {
    const guard = new TestableAppThrottlerGuard(
      createConfig(),
      new Reflector(),
    );
    await expect(
      guard.resolveTracker({
        user: { userId: '42' },
        ip: '198.51.100.1',
        ips: ['203.0.113.10'],
      }),
    ).resolves.toBe('user:42');
    guard.onModuleDestroy();
  });

  it('tracks unauthenticated requests by first forwarded IP when ips array is populated', async () => {
    const guard = new TestableAppThrottlerGuard(
      createConfig(),
      new Reflector(),
    );
    await expect(
      guard.resolveTracker({
        ips: ['203.0.113.10', '10.0.0.1'],
        ip: '10.0.0.1',
      }),
    ).resolves.toBe('ip:203.0.113.10');
    guard.onModuleDestroy();
  });

  it('tracks unauthenticated requests by req.ip when ips is absent', async () => {
    const guard = new TestableAppThrottlerGuard(
      createConfig(),
      new Reflector(),
    );
    await expect(
      guard.resolveTracker({
        ip: '127.0.0.1',
      }),
    ).resolves.toBe('ip:127.0.0.1');
    guard.onModuleDestroy();
  });

  it('falls back to ip:unknown when neither user nor IP fields exist', async () => {
    const guard = new TestableAppThrottlerGuard(
      createConfig(),
      new Reflector(),
    );
    await expect(guard.resolveTracker({})).resolves.toBe('ip:unknown');
    guard.onModuleDestroy();
  });

  it('enforces configured limits, sets rate-limit headers, and throws ThrottlerException with Retry-After', async () => {
    const guard = new AppThrottlerGuard(createConfig(true), new Reflector());
    const handler = DemoController.prototype.open;

    const first = createHttpContext(handler, { ip: '198.51.100.7' });
    await expect(guard.canActivate(first.context)).resolves.toBe(true);
    expect(first.headers.get('x-ratelimit-limit')).toBe(5);
    expect(first.headers.get('x-ratelimit-remaining')).toBe(4);
    expect(first.headers.get('x-ratelimit-limit-short')).toBe(2);
    expect(first.headers.get('x-ratelimit-remaining-short')).toBe(1);

    const second = createHttpContext(handler, { ip: '198.51.100.7' });
    await expect(guard.canActivate(second.context)).resolves.toBe(true);

    const third = createHttpContext(handler, { ip: '198.51.100.7' });
    await expect(guard.canActivate(third.context)).rejects.toThrow(
      ThrottlerException,
    );
    expect(third.headers.get('retry-after-short')).toBeGreaterThanOrEqual(1);
    expect(third.headers.get('retry-after')).toBeGreaterThanOrEqual(1);

    guard.onModuleDestroy();
  });

  it('honors @Throttle() overrides, @SkipRateLimit(), and rateLimitEnabled=false', async () => {
    const guard = new AppThrottlerGuard(createConfig(true), new Reflector());

    const strict1 = createHttpContext(DemoController.prototype.strict, {
      user: { userId: '10' },
    });
    await expect(guard.canActivate(strict1.context)).resolves.toBe(true);

    const strict2 = createHttpContext(DemoController.prototype.strict, {
      user: { userId: '10' },
    });
    await expect(guard.canActivate(strict2.context)).rejects.toThrow(
      ThrottlerException,
    );

    // Different userId is tracked independently
    const strictOther = createHttpContext(DemoController.prototype.strict, {
      user: { userId: '11' },
    });
    await expect(guard.canActivate(strictOther.context)).resolves.toBe(true);

    // @SkipRateLimit() bypasses enforcement
    for (let i = 0; i < 5; i += 1) {
      const skipped = createHttpContext(DemoController.prototype.health, {
        ip: '198.51.100.7',
      });
      await expect(guard.canActivate(skipped.context)).resolves.toBe(true);
    }
    guard.onModuleDestroy();

    // Disabled config bypasses enforcement
    const disabledGuard = new AppThrottlerGuard(
      createConfig(false),
      new Reflector(),
    );
    for (let i = 0; i < 4; i += 1) {
      const ctx = createHttpContext(DemoController.prototype.strict, {
        ip: '198.51.100.7',
      });
      await expect(disabledGuard.canActivate(ctx.context)).resolves.toBe(true);
    }
    disabledGuard.onModuleDestroy();
  });
});
