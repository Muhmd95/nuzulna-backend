import { NodeSDK } from '@opentelemetry/sdk-node';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import {
  SimpleSpanProcessor,
  InMemorySpanExporter,
  ConsoleSpanExporter,
} from '@opentelemetry/sdk-trace';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions';

let sdk: NodeSDK | null = null;

export function initTracer(): NodeSDK | null {
  if (sdk) return sdk;

  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  const serviceName = process.env.OTEL_SERVICE_NAME || 'nuzulna-backend';
  const nodeEnv = process.env.NODE_ENV || 'development';
  const logSpansToConsole = process.env.OTEL_LOG_SPANS === 'true';

  // Do not export telemetry in test environment, or on Vercel when no exporter is configured
  // (avoids monkey-patching http.Server.listen and holding unbounded spans in serverless memory).
  if (
    (nodeEnv === 'test' || process.env.VERCEL === '1') &&
    !endpoint &&
    !logSpansToConsole
  ) {
    return null;
  }

  // Configure trace processor:
  // 1. If an external endpoint is configured, export to OTLP collector.
  // 2. If OTEL_LOG_SPANS is true, output finished spans to the terminal console.
  // 3. Otherwise in local development without an external collector, use InMemorySpanExporter
  //    so that spans and W3C trace IDs are fully generated and correlated with logs locally.
  const spanProcessors = [];
  if (endpoint) {
    spanProcessors.push(
      new SimpleSpanProcessor({
        exporter: new OTLPTraceExporter({
          url: endpoint.endsWith('/v1/traces')
            ? endpoint
            : `${endpoint}/v1/traces`,
        }),
      }),
    );
  } else if (logSpansToConsole) {
    spanProcessors.push(
      new SimpleSpanProcessor({
        exporter: new ConsoleSpanExporter(),
      }),
    );
  } else {
    spanProcessors.push(
      new SimpleSpanProcessor({
        exporter: new InMemorySpanExporter(),
      }),
    );
  }

  sdk = new NodeSDK({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: serviceName,
    }),
    spanProcessors,
    instrumentations: [
      getNodeAutoInstrumentations({
        '@opentelemetry/instrumentation-fs': { enabled: false },
      }),
    ],
  });

  try {
    sdk.start();
  } catch (error) {
    console.error('Failed to initialize OpenTelemetry SDK:', error);
  }

  process.on('SIGTERM', () => {
    sdk
      ?.shutdown()
      .catch((err) => console.error('Error shutting down tracer:', err));
  });

  return sdk;
}
