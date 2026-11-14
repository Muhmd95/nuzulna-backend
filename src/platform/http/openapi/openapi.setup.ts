import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import {
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
} from '@nestjs/swagger';
import * as nestjsZod from 'nestjs-zod';
import * as yaml from 'yaml';

export function setupOpenApi(app: INestApplication): OpenAPIObject {
  // Call patchNestJsSwagger if available in the installed nestjs-zod version
  const patchFn = (nestjsZod as Record<string, unknown>)[
    'patchNestJsSwagger'
  ] as (() => void) | undefined;
  if (typeof patchFn === 'function') {
    patchFn();
  }

  const config = new DocumentBuilder()
    .setTitle('Nuzulna Backend API')
    .setDescription('Modular Monolith API Specification')
    .setVersion('1.0.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Enter your JWT bearer token',
      },
      'JWT-auth',
    )
    .build();

  const rawDocument = SwaggerModule.createDocument(app, config, {
    operationIdFactory: (controllerKey: string, methodKey: string) =>
      `${controllerKey}_${methodKey}`,
  });

  const document =
    typeof nestjsZod.cleanupOpenApiDoc === 'function'
      ? nestjsZod.cleanupOpenApiDoc(rawDocument)
      : rawDocument;

  const nodeEnv = process.env.NODE_ENV || 'development';
  if (nodeEnv !== 'production') {
    SwaggerModule.setup('api/docs', app, document, {
      swaggerOptions: {
        persistAuthorization: true,
      },
    });
  }

  return document;
}

export function writeOpenApiYaml(
  document: OpenAPIObject,
  outputPath = 'docs/openapi.yml',
): void {
  const dir = dirname(outputPath);
  mkdirSync(dir, { recursive: true });

  const yamlContent = yaml.stringify(document);
  writeFileSync(outputPath, yamlContent, 'utf-8');
}
