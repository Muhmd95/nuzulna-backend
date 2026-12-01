import type { INestApplication } from '@nestjs/common';
import { ConfigurationService } from '../configuration/configuration.service.js';

/** Configures global HTTP prefix and credentialed CORS for browser clients. */
export function configureHttp(app: INestApplication): void {
  app.enableCors({
    origin: resolveFrontendOrigin(app),
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id'],
  });
  app.setGlobalPrefix('api/v1');
}

function resolveFrontendOrigin(app: INestApplication): string {
  try {
    const config = app.get(ConfigurationService, { strict: false });
    return config.frontendUrl.replace(/\/+$/, '');
  } catch {
    return 'http://localhost:5173';
  }
}
