# Technology Guide: OpenTelemetry (OTel)

## 1. What is OpenTelemetry?

[OpenTelemetry](https://opentelemetry.io/) (often abbreviated as **OTel**) is a Cloud Native Computing Foundation (CNCF) open-source observability framework. It provides vendor-neutral APIs, SDKs, and tools to generate, collect, and export telemetry data (traces, metrics, and logs).

In Nuzulna Backend, OpenTelemetry provides **Distributed Tracing**.

---

## 2. Core Concepts: Traces and Spans

```text
Trace (Represents the entire request journey: traceId = 4bf92f3577b34da6a3ce929d0e0e4736)
├─ Span A: HTTP GET /api/v1/discovery/search [Auto-instrumented by OTel] (25ms)
│  ├─ Span B: SearchService.executeSearch [Manual span created via TracingService] (20ms)
│  │  ├─ Span C: Database Query: SELECT * FROM listings WHERE ... (15ms)
│  │  └─ Span D: Roommate Compatibility Calculation (3ms)
```

- **Trace**: The end-to-end timeline of an operation as it moves through the system. A trace is uniquely identified by a globally unique 32-hex-character **`traceId`** (W3C standard).
- **Span**: A single unit of work within a trace (e.g. an HTTP request, a database query, or a function execution). A span has a name, start time, duration, metadata attributes (key-value pairs), and a 16-hex-character **`spanId`**.
- **Context Propagation**: OpenTelemetry uses standard W3C HTTP headers (`traceparent`, `tracestate`) to carry trace identifiers across network or async boundaries using Node.js `AsyncLocalStorage`.

---

## 3. Why OpenTelemetry in a Modular Monolith?

Even in a single-service monolith:
1. **Performance Profiling**: Pinpoints the exact bottleneck in complex operations (e.g. knowing whether a 200ms delay is caused by a slow database query, image upload, or calculation).
2. **Log Correlation**: Every log emitted by Pino automatically carries the active `traceId`, allowing you to find every log line related to a single user request across multiple modules.
3. **Vendor Neutrality**: You can switch your monitoring backend (Grafana Tempo, Jaeger, Datadog, New Relic, AWS X-Ray) simply by changing `OTEL_EXPORTER_OTLP_ENDPOINT`—without changing a single line of application code.

---

## 4. How OpenTelemetry is Implemented in Nuzulna

### Layer 1: Early Initialization (`tracer.ts`)
Located in `src/platform/telemetry/tracer.ts`.

`initTracer()` runs at line 8 of `src/main.ts` **before** NestJS or Express initializes. This allows OTel to monkey-patch Node's built-in `http` and `https` modules to automatically intercept all incoming and outgoing requests.

```typescript
// src/main.ts
import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';

if (existsSync('.env')) loadEnvFile('.env');

import { initTracer } from './platform/telemetry/tracer.js';

// OpenTelemetry NodeSDK must initialize before NestFactory
initTracer();

import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
...
```

#### The 3 Exporter Modes in `tracer.ts`:
| Mode | Condition in `.env` | Exporter Used | Behavior |
|---|---|---|---|
| **Local Dev (Default)** | `OTEL_EXPORTER_OTLP_ENDPOINT` unset, `OTEL_LOG_SPANS` not `'true'` | `InMemorySpanExporter` | Traces are processed in memory and discarded. Keeps OpenTelemetry engine active so **trace IDs are generated and visible in local Pino logs** without needing external servers. |
| **Local Console Debug** | `OTEL_LOG_SPANS=true` | `ConsoleSpanExporter` | Prints the full completed JSON span objects directly into your terminal console. |
| **Production / Staging** | `OTEL_EXPORTER_OTLP_ENDPOINT` configured (e.g. `http://collector:4318`) | `OTLPTraceExporter` | Exports spans over HTTP/protobuf to an OpenTelemetry Collector, Jaeger, or Tempo. |

---

### Layer 2: Injectable Service (`TracingService`)
Located in `src/platform/telemetry/tracing.service.ts`.

Exported globally via `TelemetryModule` (`src/platform/telemetry/telemetry.module.ts`). Any service or controller in the application can inject `TracingService` to create custom spans or read the current trace ID.

---

## 5. Developer Guide: How to Use `TracingService`

### Creating a Manual Child Span with `withSpan()`
Wrap any critical business workflow with `withSpan()`:

```typescript
import { Injectable, Inject } from '@nestjs/common';
import { TracingService } from '../../../platform/telemetry/tracing.service.js';

@Injectable()
export class ContractsService {
  constructor(
    @Inject(TracingService) private readonly tracing: TracingService,
    @Inject(ContractsRepository) private readonly repository: ContractsRepository,
  ) {}

  async generateRentalContract(rentalApplicationId: string) {
    return this.tracing.withSpan('ContractsService.generateRentalContract', async (span) => {
      // 1. Add custom metadata attributes to the span
      this.tracing.setAttributes({
        'rental.applicationId': rentalApplicationId,
        'contract.template': 'standard_student_v2',
      });

      // 2. Perform the operation
      const contract = await this.repository.createContractRecord(rentalApplicationId);

      // 3. Spans automatically measure execution time.
      // If an error is thrown, withSpan automatically records the exception,
      // sets span status to ERROR, and re-throws the error!
      return contract;
    });
  }
}
```

### Accessing the Active Trace ID
Useful when returning a correlation ID in error responses to clients:

```typescript
@Injectable()
export class PaymentsService {
  constructor(@Inject(TracingService) private readonly tracing: TracingService) {}

  handleFailure() {
    const traceId = this.tracing.activeTraceId;
    throw new InternalServerErrorException({
      message: 'Payment gateway timeout',
      supportReference: traceId, // User can give this ID to support to locate the exact trace!
    });
  }
}
```
