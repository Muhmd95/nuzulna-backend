import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { ConfigurationService } from './platform/configuration/configuration.service.js';
import { configureHttp } from './platform/http/configure-http.js';

async function bootstrap() {
  if (existsSync('.env')) loadEnvFile('.env');
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigurationService);
  configureHttp(app);
  app.enableShutdownHooks();
  await app.listen(config.environment.port, config.environment.host);
}

await bootstrap();
