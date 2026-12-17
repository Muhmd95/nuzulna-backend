import { Reflector } from '@nestjs/core';
import type { ThrottlerStorage } from '@nestjs/throttler';
import { AppThrottlerGuard } from './app-throttler.guard.js';

class TestableAppThrottlerGuard extends AppThrottlerGuard {
  resolveTracker(req: Record<string, unknown>): Promise<string> {
    return this.getTracker(req);
  }
}

describe('AppThrottlerGuard', () => {
  const guard = new TestableAppThrottlerGuard(
    { throttlers: [] },
    {} as ThrottlerStorage,
    new Reflector(),
  );

  it('tracks authenticated requests by userId even when IP is present', async () => {
    await expect(
      guard.resolveTracker({
        user: { userId: '42' },
        ip: '198.51.100.1',
        ips: ['203.0.113.10'],
      }),
    ).resolves.toBe('user:42');
  });

  it('tracks unauthenticated requests by first forwarded IP when ips array is populated', async () => {
    await expect(
      guard.resolveTracker({
        ips: ['203.0.113.10', '10.0.0.1'],
        ip: '10.0.0.1',
      }),
    ).resolves.toBe('ip:203.0.113.10');
  });

  it('tracks unauthenticated requests by req.ip when ips is absent', async () => {
    await expect(
      guard.resolveTracker({
        ip: '127.0.0.1',
      }),
    ).resolves.toBe('ip:127.0.0.1');
  });

  it('falls back to ip:unknown when neither user nor IP fields exist', async () => {
    await expect(guard.resolveTracker({})).resolves.toBe('ip:unknown');
  });
});
