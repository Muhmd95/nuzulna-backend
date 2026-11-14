import { ConfigService } from '@nestjs/config';
import { ConfigurationService } from './configuration.service.js';
import type { EnvConfig } from './env.schema.js';

describe('ConfigurationService', () => {
  const mockEnv: EnvConfig = {
    NODE_ENV: 'development',
    PORT: 3000,
    HOST: '127.0.0.1',
    DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/nuzulna_test',
    LOG_LEVEL: 'info',
    OTEL_SERVICE_NAME: 'nuzulna-backend',
    OTEL_EXPORTER_OTLP_ENDPOINT: undefined,
  };

  const mockConfigService = {
    get: vi.fn(<T extends keyof EnvConfig>(key: T) => mockEnv[key]),
  } as unknown as ConfigService<EnvConfig, true>; // creating a mock service no need to boot the whole nestjs ioc

  const service = new ConfigurationService(mockConfigService); // anually injecting the mockconfig service

  it('exposes typed properties', () => {
    expect(service.nodeEnv).toBe('development');
    expect(service.port).toBe(3000);
    expect(service.host).toBe('127.0.0.1');
    expect(service.databaseUrl).toBe(mockEnv.DATABASE_URL);
    expect(service.logLevel).toBe('info');
    expect(service.otelServiceName).toBe('nuzulna-backend');
    expect(service.otelExporterOtlpEndpoint).toBeUndefined();
  });

  it('exposes environment status booleans', () => {
    expect(service.isDevelopment).toBe(true);
    expect(service.isProduction).toBe(false);
    expect(service.isTest).toBe(false);
  });

  it('exposes legacy environment object', () => {
    expect(service.environment).toEqual({
      nodeEnv: 'development',
      host: '127.0.0.1',
      port: 3000,
    });
  });

  it('allows generic get()', () => {
    expect(service.get('DATABASE_URL')).toBe(mockEnv.DATABASE_URL);
  });
});
