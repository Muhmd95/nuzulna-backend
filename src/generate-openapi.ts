import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';

if (existsSync('.env')) {
  loadEnvFile('.env');
}

if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL =
    'postgresql://postgres:postgres@localhost:5432/nuzulna_dev';
}

const { NestFactory } = await import('@nestjs/core');
const { AppModule } = await import('./app.module.js');
const { configureHttp } = await import('./platform/http/configure-http.js');
const { setupOpenApi, writeOpenApiYaml } =
  await import('./platform/http/openapi/openapi.setup.js');

async function generateOpenApi(): Promise<void> {
  const app = await NestFactory.create(AppModule, { logger: false });
  configureHttp(app);

  const document = setupOpenApi(app);
  writeOpenApiYaml(document);
  console.log(
    'OpenAPI specification successfully generated at docs/openapi.yml',
  );

  await app.close();
}

await generateOpenApi();
