import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';

if (existsSync('.env')) loadEnvFile('.env');

import { initTracer } from './platform/telemetry/tracer.js';

initTracer();

import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { ConfigurationService } from './platform/configuration/configuration.service.js';
import { configureHttp } from './platform/http/configure-http.js';
import {
  setupOpenApi,
  writeOpenApiYaml,
} from './platform/http/openapi/openapi.setup.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  const config = app.get(ConfigurationService);
  configureHttp(app);

  if (!config.isProduction) {
    const document = setupOpenApi(app);
    if (config.isDevelopment) {
      writeOpenApiYaml(document);
    }
  }

  app.enableShutdownHooks();
  if (process.env.VERCEL === '1') {
    await app.listen(config.port);
  } else {
    await app.listen(config.port, config.host);
  }
}

void bootstrap().catch((error: unknown) => {
  console.error('Failed to bootstrap NestJS application:', error);
  process.exit(1);
});
