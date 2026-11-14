import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { existsSync, unlinkSync } from 'node:fs';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from '../../../app.module.js';
import { setupOpenApi, writeOpenApiYaml } from './openapi.setup.js';

describe('OpenAPI Setup', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('generates a valid OpenAPI document with Swagger and security schemes', () => {
    const document = setupOpenApi(app);

    expect(document).toBeDefined();
    expect(document.openapi).toBe('3.0.0');
    expect(document.info.title).toBe('Nuzulna Backend API');
    expect(document.info.version).toBe('1.0.0');
    expect(document.components?.securitySchemes).toHaveProperty('JWT-auth');
  });

  it('serializes and writes OpenAPI document to YAML file', () => {
    const testOutputPath = 'docs/openapi.test.yml';
    const document = setupOpenApi(app);

    writeOpenApiYaml(document, testOutputPath);
    expect(existsSync(testOutputPath)).toBe(true);

    unlinkSync(testOutputPath);
  });
});
