import { Injectable } from '@nestjs/common';
import {
  trace,
  Span,
  SpanOptions,
  SpanStatusCode,
  Tracer,
} from '@opentelemetry/api';

@Injectable()
export class TracingService {
  private readonly tracer: Tracer = trace.getTracer('nuzulna-backend');

  get activeTraceId(): string | undefined {
    return trace.getActiveSpan()?.spanContext().traceId;
  }

  get activeSpanId(): string | undefined {
    return trace.getActiveSpan()?.spanContext().spanId;
  }

  getTracer(name = 'nuzulna-backend'): Tracer {
    return trace.getTracer(name);
  }

  async withSpan<T>(
    name: string,
    fn: (span: Span) => T | Promise<T>,
    options?: SpanOptions,
  ): Promise<T> {
    return this.tracer.startActiveSpan(name, options ?? {}, async (span) => {
      try {
        const result = await fn(span);
        return result;
      } catch (error) {
        if (error instanceof Error) {
          span.recordException(error);
          span.setStatus({
            code: SpanStatusCode.ERROR,
            message: error.message,
          });
        } else {
          span.setStatus({
            code: SpanStatusCode.ERROR,
            message: String(error),
          });
        }
        throw error;
      } finally {
        span.end();
      }
    });
  }

  getCurrentSpan(): Span | undefined {
    return trace.getActiveSpan();
  }

  setAttributes(attributes: Record<string, string | number | boolean>): void {
    const span = trace.getActiveSpan();
    if (span) {
      span.setAttributes(attributes);
    }
  }
}
