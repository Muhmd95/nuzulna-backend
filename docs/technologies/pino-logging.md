# Technology Guide: Pino & nestjs-pino Structured Logging

## 1. What is Pino?

[Pino](https://getpino.io/) is a fast, low-overhead Node.js JSON logger integrated into NestJS via [`nestjs-pino`](https://github.com/iamolegga/nestjs-pino). In Nuzulna Backend it lives in `src/platform/logger/logger.module.ts` as the `@Global()` `AppLoggerModule`.

---

## 2. Configuration in `logger.module.ts`

### 1. Request ID Propagation & Response Capture
- `genReqId` reuses `x-request-id` / `x-correlation-id` or generates a UUID, echoes `x-request-id` on the response, and wraps `res.send` once to capture the response body for sanitized logging.
- `level` is forced to `'silent'` when `NODE_ENV === 'test'`; otherwise uses `config.logLevel`.

### 2. Automatic Trace & User Context (`customProps` + `formatters.log`)
Every log line attaches active OpenTelemetry `traceId` / `spanId` (falling back to `req.id` for `traceId`), plus authenticated `userId` and `role` (`user.roleType`) when present.

### 3. Compact, Sanitized Serializers (`sanitizeLogPayload`)
- `req` serializer logs `{ id, method, url }` plus optional `ip`, sanitized `query`, and sanitized `body`.
- `res` serializer logs `{ statusCode }` plus optional sanitized captured `body`.
- `sanitizeLogPayload` truncates strings (> 300 chars), caps arrays (> 5 items), caps recursion depth (4), replaces `Buffer` with `'[Binary]'`, converts `BigInt`/`Date` safely, and replaces sensitive keys (`password`, `new_password`, `current_password`, `password_hash`, `secret`, `api_key`, `authorization`, `cookie`, `set-cookie`, `mail_pass`) with `'[REDACTED]'`.
- `customLogLevel` maps `4xx` to `warn` and `5xx`/errors to `error`.

### 4. Defense-in-Depth Redaction (`redact.paths`)
```typescript
redact: {
  paths: [
    'req.headers.authorization',
    'req.headers.cookie',
    'res.headers["set-cookie"]',
    'req.body.password',
    'req.body.new_password',
    'req.body.current_password',
    'req.body.api_key',
    'res.body.api_key',
  ],
  censor: '[REDACTED]',
}
```

### 5. Environment-Aware Formatting
- **Development (`NODE_ENV=development`):** Uses `pino-pretty` single-line colorized output with `HH:MM:ss`, `[traceId:spanId]`, `[context]`, and `{msg}`.
- **Production:** Emits single-line NDJSON directly to `stdout`.

---

## 3. Developer Convention

Always inject `Logger` from `nestjs-pino` (never `console.log`). Pass the **structured context object first** and the **message second**, and never log secrets, OTPs, or tokens:

```typescript
import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';

@Injectable()
export class ExampleService {
  constructor(@Inject(Logger) private readonly logger: Logger) {}

  completeAction(entityId: string): void {
    this.logger.log({ entityId }, 'Action completed');
  }
}
```
