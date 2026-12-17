import type { INestApplication } from '@nestjs/common';
import { ConfigurationService } from '../configuration/configuration.service.js';

/** Configures global HTTP prefix, proxy trust, and credentialed CORS for browser clients. */
export function configureHttp(app: INestApplication): void {
  const config = resolveConfiguration(app);
  const trustProxy = config?.trustProxy ?? 0;
  const httpInstance = app.getHttpAdapter().getInstance() as {
    set?: (setting: string, val: unknown) => void;
  };
  if (trustProxy > 0 && typeof httpInstance.set === 'function') {
    httpInstance.set('trust proxy', trustProxy);
  }

  app.enableCors({
    origin: (config?.frontendUrl ?? 'http://localhost:5173').replace(
      /\/+$/,
      '',
    ),
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    exposedHeaders: [
      'X-Request-Id',
      'Retry-After',
      'X-RateLimit-Limit',
      'X-RateLimit-Remaining',
      'X-RateLimit-Reset',
    ],
  });
  app.setGlobalPrefix('api/v1');
}

function resolveConfiguration(
  app: INestApplication,
): ConfigurationService | undefined {
  try {
    return app.get(ConfigurationService, { strict: false });
  } catch {
    return undefined;
  }
}
