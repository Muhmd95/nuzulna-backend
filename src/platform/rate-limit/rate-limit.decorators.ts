import { SkipThrottle, Throttle } from '@nestjs/throttler';

/** Disables rate limiting for a controller or route (e.g. health checks). */
export const SkipRateLimit = SkipThrottle;

/** Strict rate limit for credentialed auth attempts (e.g. login). */
export const ThrottleStrictAuth = (): MethodDecorator & ClassDecorator =>
  Throttle({
    short: { ttl: 10_000, limit: 5 },
    default: { ttl: 60_000, limit: 10 },
  });

/** Tight rate limit for sensitive auth mutations (register, verify, reset/change password). */
export const ThrottleAuthMutation = (): MethodDecorator & ClassDecorator =>
  Throttle({
    short: { ttl: 10_000, limit: 3 },
    default: { ttl: 60_000, limit: 5 },
  });

/** Very tight rate limit for endpoints that trigger outbound emails. */
export const ThrottleEmailAction = (): MethodDecorator & ClassDecorator =>
  Throttle({
    short: { ttl: 10_000, limit: 2 },
    default: { ttl: 60_000, limit: 3 },
  });

/** Moderate rate limit for session token refresh requests. */
export const ThrottleAuthRefresh = (): MethodDecorator & ClassDecorator =>
  Throttle({
    short: { ttl: 10_000, limit: 10 },
    default: { ttl: 60_000, limit: 30 },
  });

/** Tight rate limit for multipart file uploads. */
export const ThrottleUpload = (): MethodDecorator & ClassDecorator =>
  Throttle({
    short: { ttl: 10_000, limit: 4 },
    default: { ttl: 60_000, limit: 10 },
  });
