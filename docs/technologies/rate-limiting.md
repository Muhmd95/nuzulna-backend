# Technology Guide: Rate Limiting (`AppThrottlerGuard`)

## 1. Overview

Nuzulna uses a custom, zero-external-dependency sliding-window rate limiter implemented in `src/platform/rate-limit/app-throttler.guard.ts` and registered as global **`APP_GUARD` #2** in `src/app.module.ts` — immediately after `JwtAuthGuard` and **before** `RolesGuard`.

Running rate limiting before `RolesGuard` ensures throttled requests are rejected with `429 Too Many Requests` without issuing live PostgreSQL role-check queries.

---

## 2. How It Works

- **Tracker key:** `user:<userId>` when authenticated, otherwise `ip:<req.ips[0]>` / `ip:<req.ip>` (respecting `TRUST_PROXY`).
- **Bucket scope:** `${controller.name}:${handler.name}:${rule.name}:${tracker}`.
- **Two concurrent windows:**
  - `short`: `RATE_LIMIT_SHORT_TTL_SECONDS` (default `10s`) / `RATE_LIMIT_SHORT_LIMIT` (default `20`).
  - `default`: `RATE_LIMIT_TTL_SECONDS` (default `60s`) / `RATE_LIMIT_LIMIT` (default `100`).
- **Response headers:** Sets `X-RateLimit-Limit*`, `X-RateLimit-Remaining*`, `X-RateLimit-Reset*`, and `Retry-After*` on `429`.
- **Memory cleanup:** Background sweep runs every `60s` (`unref()`ed) and clears on `onModuleDestroy()`.
- **Toggle:** Controlled by `RATE_LIMIT_ENABLED` (disabled cleanly in tests when configured).

---

## 3. Decorators (`src/platform/rate-limit/rate-limit.decorators.ts`)

| Decorator | Short Window | Default Window | Typical Usage |
| --- | :---: | :---: | --- |
| `@SkipThrottle()` / `@SkipRateLimit()` | skipped | skipped | Health checks |
| `@ThrottleStrictAuth()` | 5 / 10s | 10 / 60s | Login |
| `@ThrottleAuthMutation()` | 3 / 10s | 5 / 60s | Register, verify email, reset/change password |
| `@ThrottleEmailAction()` | 2 / 10s | 3 / 60s | Resend OTP, forgot password |
| `@ThrottleAuthRefresh()` | 10 / 10s | 30 / 60s | Token refresh |
| `@ThrottleUpload()` | 4 / 10s | 10 / 60s | Multipart image & 360° panorama uploads |
| `@Throttle(overrides)` | custom | custom | Per-controller or per-route overrides |

*Note:* Because hit buckets live in memory per Node.js process, limits apply per instance in serverless/multi-replica deployments (sufficient for abuse damping alongside database/auth protections).
