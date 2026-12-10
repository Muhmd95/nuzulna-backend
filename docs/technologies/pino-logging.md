# Technology Guide: Pino & nestjs-pino Structured Logging

## 1. What is Pino?

[Pino](https://getpino.io/) is an ultra-fast, low-overhead Node.js JSON logger. It is widely recognized as one of the fastest loggers in the Node.js ecosystem (up to 5x faster than Winston and Bunyan), producing machine-readable JSON logs with minimal CPU overhead.

[`nestjs-pino`](https://github.com/iamolegga/nestjs-pino) integrates Pino into NestJS, replacing the default NestJS console logger and providing HTTP request logging middleware via `pino-http`.

---

## 2. Why Pino?

| Criteria | Standard `console.log` | Winston | Pino |
|---|---|---|---|
| **Performance / CPU Overhead** | Blocking I/O; slows down HTTP request loop under load. | Significant formatting overhead and string concatenation. | **Extreme speed**: Asynchronous streaming, minimal allocation. |
| **Log Format** | Raw unstructured text strings; impossible to index cleanly in log analyzers. | JSON configurable, but often formats via heavy plugins. | **Strict NDJSON** (Newline Delimited JSON) by default in production. |
| **Trace Correlation** | None. | Requires custom Winston formatters and manual context tracking. | Seamlessly extracts active OpenTelemetry `traceId` and `spanId`. |
| **Security & Redaction** | Risk of leaking passwords and tokens to stdout. | Custom sanitizers required. | Built-in high-performance **path redaction**. |

---

## 3. How Pino is Configured in Nuzulna

Located in `src/platform/logger/logger.module.ts` as the `@Global()` `AppLoggerModule`.

### Feature 1: Automatic OpenTelemetry Trace Correlation
Every log line—whether emitted by the HTTP request middleware or manually by a developer inside a service—automatically includes the active OpenTelemetry `traceId` and `spanId`:

```typescript
// Inside logger.module.ts
customProps: (req) => {
  const span = trace.getActiveSpan();
  const spanContext = span?.spanContext();
  const traceId =
    spanContext?.traceId && spanContext.traceId !== '00000000000000000000000000000000'
      ? spanContext.traceId
      : req.id;
  const spanId =
    spanContext?.spanId && spanContext.spanId !== '0000000000000000'
      ? spanContext.spanId
      : undefined;

  return {
    traceId,
    ...(spanId ? { spanId } : {}),
  };
},
```

### Feature 2: HTTP Request ID Tracking & Propagation
The `genReqId` handler:
1. Inspects incoming headers for `x-request-id` or `x-correlation-id`.
2. Reuses the existing ID or generates a fresh cryptographic UUID (`randomUUID()`).
3. Attaches `x-request-id` to the HTTP response header so clients and frontend apps can reference it for support.

### Feature 3: Compact Serializers & Sensitive Data Redaction
To keep logs readable and prevent leaking PII or raw HTTP headers:
- Custom `serializers` keep only `req: { id, method, url }` and `res: { statusCode }` (stripping verbose request/response header dumps).
- `quietReqLogger: true` prevents attaching the `req` object to business service logs.
- `customLogLevel` maps `4xx` responses to `warn` and `5xx` responses to `error`.
- Sensitive paths are redacted as defense-in-depth:
```typescript
redact: {
  paths: [
    'req.headers.authorization',
    'req.headers.cookie',
    'req.body.password',
    'req.body.new_password',
    'req.body.current_password',
    'req.body.token',
    'req.body.refresh_token',
    'req.body.otp',
  ],
  censor: '[REDACTED]',
}
```

### Feature 4: Environment-Aware Output Formatting
- **In Development (`NODE_ENV=development`)**:
  Uses `pino-pretty` to print thin, colorized single lines with `HH:MM:ss` timestamps, `[traceId:spanId]`, and concise HTTP summaries (`customSuccessMessage` / `customErrorMessage`):
  ```text
  [09:16:03] INFO: [4bf92f3577b34da6a3ce929d0e0e4736:00f067aa0ba902b7] GET /api/v1/admin/users -> 200 (12ms)
  ```
- **In Production (`NODE_ENV=production`)**:
  Emits high-performance, single-line NDJSON directly to `stdout`, ready for ingestion by Grafana Loki, ELK, Datadog, or AWS CloudWatch:
  ```json
  {"level":30,"time":1763130615123,"traceId":"4bf92f3577b34da6a3ce929d0e0e4736","spanId":"00f067aa0ba902b7","msg":"GET /api/v1/health -> 200 (12ms)","req":{"id":"...","method":"GET","url":"/api/v1/health"},"res":{"statusCode":200},"responseTime":12}
  ```

---

## 4. Developer Guide: How to Use the Logger

Always inject `Logger` from `nestjs-pino`. Do NOT use `console.log` or the default NestJS `Logger`.

### Injecting Logger into a Service
```typescript
import { Injectable, Inject } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { UsersRepository } from './users.repository.js';

@Injectable()
export class UsersService {
  constructor(
    @Inject(Logger) private readonly logger: Logger,
    @Inject(UsersRepository) private readonly repository: UsersRepository,
  ) {}

  async deactivateUser(userId: string, reason: string): Promise<void> {
    // 1. Structured logging: Pass context object as the FIRST argument, message as the SECOND argument!
    this.logger.log({ userId, reason }, 'Initiating user deactivation');

    try {
      await this.repository.markInactive(userId);
      this.logger.log({ userId }, 'User deactivation completed successfully');
    } catch (error) {
      this.logger.error({ userId, error }, 'Failed to deactivate user');
      throw error;
    }
  }
}
```

### Available Log Levels
- `logger.trace(context, message)`: Deep internal execution details, loops, or raw byte buffers.
- `logger.debug(context, message)`: Fine-grained diagnostic info useful during development.
- `logger.log(context, message)`: Informational business events (e.g. user created, payment captured).
- `logger.warn(context, message)`: Unexpected states that were handled (e.g. cache miss, rate-limit threshold near).
- `logger.error(context, message)`: Failures that require investigation (e.g. database error, third-party API timeout).
- `logger.fatal(context, message)`: Critical failures that cause process termination or service outage.
