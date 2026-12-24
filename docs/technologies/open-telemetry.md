# Technology Guide: OpenTelemetry (OTel)

## 1. What is OpenTelemetry?

[OpenTelemetry](https://opentelemetry.io/) (**OTel**) provides vendor-neutral distributed tracing. In Nuzulna Backend, it generates W3C `traceId` and `spanId` context correlated automatically into every Pino log line, with optional export to any OTLP backend.

---

## 2. How OpenTelemetry is Implemented (`src/platform/telemetry/`)

### Early Initialization (`tracer.ts`)
`initTracer()` is called in `src/main.ts` **before** NestJS initializes so Node auto-instrumentations can hook HTTP/Express lifecycles (with `@opentelemetry/instrumentation-fs` disabled).

**Early-return guard:** When `(NODE_ENV === 'test' || VERCEL === '1')` and neither `OTEL_EXPORTER_OTLP_ENDPOINT` nor `OTEL_LOG_SPANS=true` is set, `initTracer()` returns `null` without starting the SDK. This avoids monkey-patching `http.Server.listen` or retaining unbounded spans in serverless memory.

### The 3 Exporter Modes
| Mode | Condition | Exporter Used | Behavior |
|---|---|---|---|
| **Local Dev (Default)** | `OTEL_EXPORTER_OTLP_ENDPOINT` unset, `OTEL_LOG_SPANS` not `'true'` | `InMemorySpanExporter` | Generates active trace/span IDs for local Pino log correlation without an external collector |
| **Local Console Debug** | `OTEL_LOG_SPANS=true` | `ConsoleSpanExporter` | Prints completed spans directly to stdout |
| **Staging / Production** | `OTEL_EXPORTER_OTLP_ENDPOINT` set | `OTLPTraceExporter` | Exports spans over HTTP to `/v1/traces` |

---

## 3. Using `TracingService`

`TelemetryModule` (`@Global()`) exports `TracingService`.

> **Convention (`AGENTS.md`):** Do **not** add manual `TracingService` spans to simple endpoints — HTTP auto-instrumentation already creates request spans. Reserve `tracing.withSpan(...)` for genuinely complex multi-step workflows.

```typescript
import { Injectable, Inject } from '@nestjs/common';
import { TracingService } from '../../../platform/telemetry/tracing.service.js';
import { DomainError } from '../../../shared/errors/index.js';

@Injectable()
export class ExampleService {
  constructor(
    @Inject(TracingService) private readonly tracing: TracingService,
  ) {}

  async runComplexWorkflow(entityId: string) {
    return this.tracing.withSpan('ExampleService.runComplexWorkflow', async () => {
      this.tracing.setAttributes({ 'entity.id': entityId });
      // Throws DomainError.* on domain/infrastructure failures — never Nest HttpException
      if (!entityId) {
        throw DomainError.internal(
          'WORKFLOW_FAILED',
          `Workflow failed (ref: ${this.tracing.activeTraceId ?? 'n/a'}).`,
        );
      }
    });
  }
}
```
