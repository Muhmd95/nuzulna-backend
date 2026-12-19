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
    DB_POOL_MAX: 10,
    DB_POOL_IDLE_TIMEOUT_MS: 10000,
    DB_POOL_CONNECTION_TIMEOUT_MS: 10000,
    VERIFICATION_OTP_TTL_MINUTES: 15,
    JWT_SECRET: 'dev-only-insecure-jwt-secret-change-in-production',
    JWT_ACCESS_TTL_MINUTES: 15,
    SESSION_TTL_DAYS: 30,
    LOGIN_MAX_FAILED_ATTEMPTS: 5,
    LOGIN_LOCK_MINUTES: 15,
    GOOGLE_CLIENT_IDS: [],
    OAUTH_TICKET_SECRET:
      'dev-only-insecure-oauth-ticket-secret-change-in-production',
    OAUTH_TICKET_TTL_MINUTES: 10,
    PENDING_ACCOUNT_TTL_DAYS: 7,
    CRON_SECRET: undefined,
    FRONTEND_URL: 'http://localhost:5173',
    CLOUDINARY_CLOUD_NAME: undefined,
    CLOUDINARY_API_KEY: undefined,
    CLOUDINARY_API_SECRET: undefined,
    CLOUDINARY_BASE_FOLDER: 'nuzulna',
    UPLOAD_MAX_FILE_SIZE_MB: 5,
    MAIL_PORT: 587,
    MAIL_SECURE: false,
    MAIL_FROM: 'Nuzulna <no-reply@nuzulna.local>',
    ABLY_API_KEY: undefined,
    ABLY_CHANNEL_PREFIX: 'nuzulna',
    ABLY_TOKEN_TTL_SECONDS: 3600,
    RATE_LIMIT_ENABLED: undefined,
    RATE_LIMIT_TTL_SECONDS: 60,
    RATE_LIMIT_LIMIT: 100,
    RATE_LIMIT_SHORT_TTL_SECONDS: 10,
    RATE_LIMIT_SHORT_LIMIT: 20,
    TRUST_PROXY: 0,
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
    expect(service.dbPoolMax).toBe(10);
    expect(service.dbPoolIdleTimeoutMs).toBe(10000);
    expect(service.dbPoolConnectionTimeoutMs).toBe(10000);
    expect(service.logLevel).toBe('info');
    expect(service.otelServiceName).toBe('nuzulna-backend');
    expect(service.otelExporterOtlpEndpoint).toBeUndefined();
    expect(service.verificationOtpTtlMinutes).toBe(15);
    expect(service.googleClientIds).toEqual([]);
    expect(service.isGoogleOAuthConfigured).toBe(false);
    expect(service.oauthTicketSecret).toBe(mockEnv.OAUTH_TICKET_SECRET);
    expect(service.oauthTicketTtlMinutes).toBe(10);
    expect(service.pendingAccountTtlDays).toBe(7);
    expect(service.cronSecret).toBeUndefined();
    expect(service.ablyApiKey).toBeUndefined();
    expect(service.ablyChannelPrefix).toBe('nuzulna');
    expect(service.ablyTokenTtlSeconds).toBe(3600);
    expect(service.ablyTokenTtlMs).toBe(3_600_000);
    expect(service.isAblyConfigured).toBe(false);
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
