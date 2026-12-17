import {
  type CanActivate,
  type ExecutionContext,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  type OnModuleDestroy,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ConfigurationService } from '../configuration/configuration.service.js';
import {
  RATE_LIMIT_OVERRIDES_KEY,
  RATE_LIMIT_SKIP_KEY,
  type RateLimitOverrides,
  type RateLimitRule,
  type RateLimitSkipMap,
} from './rate-limit.decorators.js';

interface RequestWithOptionalUser {
  readonly user?: {
    readonly userId?: unknown;
  };
  readonly ips?: readonly unknown[];
  readonly ip?: unknown;
}

interface ResponseWithHeader {
  header?: (name: string, value: string | number) => unknown;
  setHeader?: (name: string, value: string | number) => unknown;
}

interface NamedRateLimitRule extends RateLimitRule {
  readonly name: string;
}

const SWEEP_INTERVAL_MS = 60_000;

export class ThrottlerException extends HttpException {
  constructor(message = 'Too many requests. Please try again later.') {
    super(message, HttpStatus.TOO_MANY_REQUESTS);
  }
}

@Injectable()
export class AppThrottlerGuard implements CanActivate, OnModuleDestroy {
  private readonly hits = new Map<string, number[]>();
  private sweepTimer: ReturnType<typeof setInterval> | undefined;

  constructor(
    @Inject(ConfigurationService)
    private readonly config: ConfigurationService,
    @Inject(Reflector)
    private readonly reflector: Reflector,
  ) {}

  onModuleDestroy(): void {
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = undefined;
    }
    this.hits.clear();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http' || !this.config.rateLimitEnabled) {
      return true;
    }

    const handler = context.getHandler();
    const controller = context.getClass();

    const skip = this.reflector.getAllAndOverride<RateLimitSkipMap | undefined>(
      RATE_LIMIT_SKIP_KEY,
      [handler, controller],
    );
    if (skip === true) {
      return true;
    }

    const http = context.switchToHttp();
    const req = http.getRequest<Record<string, unknown>>();
    const res = http.getResponse<ResponseWithHeader>();
    const tracker = await this.getTracker(req);

    const classOverrides = this.reflector.get<RateLimitOverrides | undefined>(
      RATE_LIMIT_OVERRIDES_KEY,
      controller,
    );
    const handlerOverrides = this.reflector.get<RateLimitOverrides | undefined>(
      RATE_LIMIT_OVERRIDES_KEY,
      handler,
    );
    const mergedOverrides: Record<string, RateLimitRule> = {
      ...classOverrides,
      ...handlerOverrides,
    };

    const rules: NamedRateLimitRule[] = [
      {
        name: 'short',
        ttl: mergedOverrides['short']?.ttl ?? this.config.rateLimitShortTtlMs,
        limit:
          mergedOverrides['short']?.limit ?? this.config.rateLimitShortLimit,
      },
      {
        name: 'default',
        ttl: mergedOverrides['default']?.ttl ?? this.config.rateLimitTtlMs,
        limit: mergedOverrides['default']?.limit ?? this.config.rateLimitLimit,
      },
    ];

    const now = Date.now();
    this.ensureSweep();

    for (const rule of rules) {
      if (skip && skip[rule.name] === true) {
        continue;
      }

      const key = `${controller.name}:${handler.name}:${rule.name}:${tracker}`;
      const existing = this.hits.get(key) ?? [];
      const active = existing.filter((expiresAt) => expiresAt > now);

      const suffix = rule.name === 'default' ? '' : `-${rule.name}`;

      if (active.length >= rule.limit) {
        this.hits.set(key, active);
        const earliestExpiry = active[0] ?? now + rule.ttl;
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((earliestExpiry - now) / 1000),
        );
        this.setHeader(res, `Retry-After${suffix}`, retryAfterSeconds);
        if (suffix !== '') {
          this.setHeader(res, 'Retry-After', retryAfterSeconds);
        }
        throw new ThrottlerException();
      }

      active.push(now + rule.ttl);
      this.hits.set(key, active);

      const remaining = Math.max(0, rule.limit - active.length);
      const resetSeconds = Math.max(1, Math.ceil(rule.ttl / 1000));
      this.setHeader(res, `X-RateLimit-Limit${suffix}`, rule.limit);
      this.setHeader(res, `X-RateLimit-Remaining${suffix}`, remaining);
      this.setHeader(res, `X-RateLimit-Reset${suffix}`, resetSeconds);
    }

    return true;
  }

  protected getTracker(req: Record<string, unknown>): Promise<string> {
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

  private setHeader(
    res: ResponseWithHeader | undefined,
    name: string,
    value: string | number,
  ): void {
    if (!res) return;
    if (typeof res.header === 'function') {
      res.header(name, value);
    } else if (typeof res.setHeader === 'function') {
      res.setHeader(name, value);
    }
  }

  private ensureSweep(): void {
    if (this.sweepTimer) {
      return;
    }
    this.sweepTimer = setInterval(() => {
      const now = Date.now();
      for (const [key, expirations] of this.hits) {
        const active = expirations.filter((expiresAt) => expiresAt > now);
        if (active.length === 0) {
          this.hits.delete(key);
        } else if (active.length !== expirations.length) {
          this.hits.set(key, active);
        }
      }
    }, SWEEP_INTERVAL_MS);
    this.sweepTimer.unref?.();
  }
}
