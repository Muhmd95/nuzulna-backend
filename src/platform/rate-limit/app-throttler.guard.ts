import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

interface RequestWithOptionalUser {
  readonly user?: {
    readonly userId?: unknown;
  };
  readonly ips?: readonly unknown[];
  readonly ip?: unknown;
}

@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected override getTracker(req: Record<string, unknown>): Promise<string> {
    const typedReq = req as RequestWithOptionalUser;
    const userId = typedReq.user?.userId;
    if (typeof userId === 'string' && userId.length > 0) {
      return Promise.resolve(`user:${userId}`);
    }

    if (
      Array.isArray(typedReq.ips) &&
      typedReq.ips.length > 0 &&
      typeof typedReq.ips[0] === 'string' &&
      typedReq.ips[0].length > 0
    ) {
      return Promise.resolve(`ip:${typedReq.ips[0]}`);
    }

    const clientIp =
      typeof typedReq.ip === 'string' && typedReq.ip.length > 0
        ? typedReq.ip
        : 'unknown';
    return Promise.resolve(`ip:${clientIp}`);
  }
}
