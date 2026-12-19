import { validateEnv } from './env.schema.js';

describe('envSchema', () => {
  const validBase = {
    DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/nuzulna_test',
  };

  it('populates defaults with minimal valid input', () => {
    const config = validateEnv(validBase);
    expect(config.NODE_ENV).toBe('development');
    expect(config.PORT).toBe(3000);
    expect(config.HOST).toBe('127.0.0.1');
    expect(config.LOG_LEVEL).toBe('info');
    expect(config.OTEL_SERVICE_NAME).toBe('nuzulna-backend');
    expect(config.OTEL_EXPORTER_OTLP_ENDPOINT).toBeUndefined();
    expect(config.VERIFICATION_OTP_TTL_MINUTES).toBe(15);
    expect(config.DB_POOL_MAX).toBe(10);
    expect(config.DB_POOL_IDLE_TIMEOUT_MS).toBe(10000);
    expect(config.DB_POOL_CONNECTION_TIMEOUT_MS).toBe(10000);
    expect(config.DATABASE_URL).toBe(validBase.DATABASE_URL);
  });

  it('coerces string port, pool settings, and OTP TTL to numbers', () => {
    const config = validateEnv({
      ...validBase,
      PORT: '8080',
      DB_POOL_MAX: '20',
      DB_POOL_IDLE_TIMEOUT_MS: '15000',
      DB_POOL_CONNECTION_TIMEOUT_MS: '5000',
      VERIFICATION_OTP_TTL_MINUTES: '30',
    });
    expect(config.PORT).toBe(8080);
    expect(config.DB_POOL_MAX).toBe(20);
    expect(config.DB_POOL_IDLE_TIMEOUT_MS).toBe(15000);
    expect(config.DB_POOL_CONNECTION_TIMEOUT_MS).toBe(5000);
    expect(config.VERIFICATION_OTP_TTL_MINUTES).toBe(30);
  });

  it('fails fast when DATABASE_URL is missing or invalid', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
    expect(() => validateEnv({ DATABASE_URL: 'invalid-url' })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('fails fast on invalid NODE_ENV', () => {
    expect(() =>
      validateEnv({
        ...validBase,
        NODE_ENV: 'staging',
      }),
    ).toThrow(/NODE_ENV/);
  });

  it('fails fast on invalid PORT', () => {
    expect(() =>
      validateEnv({
        ...validBase,
        PORT: '70000',
      }),
    ).toThrow(/PORT/);
  });

  it('accepts optional OTEL endpoint or parses empty string as undefined', () => {
    const withEndpoint = validateEnv({
      ...validBase,
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318',
    });
    expect(withEndpoint.OTEL_EXPORTER_OTLP_ENDPOINT).toBe(
      'http://localhost:4318',
    );

    const withEmpty = validateEnv({
      ...validBase,
      OTEL_EXPORTER_OTLP_ENDPOINT: '',
    });
    expect(withEmpty.OTEL_EXPORTER_OTLP_ENDPOINT).toBeUndefined();
  });

  it('defaults CLOUDINARY_BASE_FOLDER and allows leaving Cloudinary credentials unset', () => {
    const config = validateEnv(validBase);
    expect(config.CLOUDINARY_CLOUD_NAME).toBeUndefined();
    expect(config.CLOUDINARY_API_KEY).toBeUndefined();
    expect(config.CLOUDINARY_API_SECRET).toBeUndefined();
    expect(config.CLOUDINARY_BASE_FOLDER).toBe('nuzulna');
    expect(config.UPLOAD_MAX_FILE_SIZE_MB).toBe(5);
  });

  it('rejects partial Cloudinary configuration and accepts complete configuration', () => {
    expect(() =>
      validateEnv({
        ...validBase,
        CLOUDINARY_CLOUD_NAME: 'demo-cloud',
      }),
    ).toThrow(/CLOUDINARY_API_KEY/);

    const validCloudinary = validateEnv({
      ...validBase,
      CLOUDINARY_CLOUD_NAME: 'demo-cloud',
      CLOUDINARY_API_KEY: '123456',
      CLOUDINARY_API_SECRET: 'secret-value',
      CLOUDINARY_BASE_FOLDER: 'nuzulna/prod',
    });
    expect(validCloudinary.CLOUDINARY_CLOUD_NAME).toBe('demo-cloud');
    expect(validCloudinary.CLOUDINARY_BASE_FOLDER).toBe('nuzulna/prod');
  });

  it('applies default mailer values and rejects partial SMTP auth credentials', () => {
    const parsed = validateEnv({
      ...validBase,
    });

    expect(parsed.MAIL_HOST).toBeUndefined();
    expect(parsed.MAIL_PORT).toBe(587);
    expect(parsed.MAIL_SECURE).toBe(false);
    expect(parsed.MAIL_FROM).toBe('Nuzulna <no-reply@nuzulna.local>');

    expect(() =>
      validateEnv({
        ...validBase,
        MAIL_USER: 'smtp-user',
      }),
    ).toThrow(/MAIL_PASS/);
  });

  it('requires JWT_SECRET, OAUTH_TICKET_SECRET, and MAIL_HOST in production', () => {
    expect(() =>
      validateEnv({
        ...validBase,
        NODE_ENV: 'production',
        JWT_SECRET: 'super-strong-production-jwt-secret-key-32-chars',
        OAUTH_TICKET_SECRET:
          'super-strong-production-oauth-ticket-secret-32-chars',
      }),
    ).toThrow(/MAIL_HOST/);

    expect(() =>
      validateEnv({
        ...validBase,
        NODE_ENV: 'production',
        JWT_SECRET: 'super-strong-production-jwt-secret-key-32-chars',
        MAIL_HOST: 'smtp.resend.com',
      }),
    ).toThrow(/OAUTH_TICKET_SECRET must be explicitly configured/);

    expect(() =>
      validateEnv({
        ...validBase,
        NODE_ENV: 'production',
        JWT_SECRET: 'super-strong-production-jwt-secret-key-32-chars',
        OAUTH_TICKET_SECRET: 'super-strong-production-jwt-secret-key-32-chars',
        MAIL_HOST: 'smtp.resend.com',
      }),
    ).toThrow(/OAUTH_TICKET_SECRET must be different from JWT_SECRET/);

    const prodConfig = validateEnv({
      ...validBase,
      NODE_ENV: 'production',
      JWT_SECRET: 'super-strong-production-jwt-secret-key-32-chars',
      OAUTH_TICKET_SECRET:
        'super-strong-production-oauth-ticket-secret-32-chars',
      MAIL_HOST: 'smtp.resend.com',
    });
    expect(prodConfig.MAIL_HOST).toBe('smtp.resend.com');
  });

  it('applies OAuth and pending cleanup defaults and parses GOOGLE_CLIENT_IDS', () => {
    const defaults = validateEnv(validBase);
    expect(defaults.GOOGLE_CLIENT_IDS).toEqual([]);
    expect(defaults.OAUTH_TICKET_TTL_MINUTES).toBe(10);
    expect(defaults.PENDING_ACCOUNT_TTL_DAYS).toBe(7);
    expect(defaults.OAUTH_TICKET_SECRET).toBe(
      'dev-only-insecure-oauth-ticket-secret-change-in-production',
    );

    const parsed = validateEnv({
      ...validBase,
      GOOGLE_CLIENT_IDS:
        ' web.apps.googleusercontent.com , , ios.apps.googleusercontent.com ',
      OAUTH_TICKET_TTL_MINUTES: '15',
      PENDING_ACCOUNT_TTL_DAYS: '14',
    });
    expect(parsed.GOOGLE_CLIENT_IDS).toEqual([
      'web.apps.googleusercontent.com',
      'ios.apps.googleusercontent.com',
    ]);
    expect(parsed.OAUTH_TICKET_TTL_MINUTES).toBe(15);
    expect(parsed.PENDING_ACCOUNT_TTL_DAYS).toBe(14);
  });

  it('applies default rate-limit and trust-proxy settings and parses explicit overrides', () => {
    const defaults = validateEnv(validBase);
    expect(defaults.RATE_LIMIT_ENABLED).toBeUndefined();
    expect(defaults.RATE_LIMIT_TTL_SECONDS).toBe(60);
    expect(defaults.RATE_LIMIT_LIMIT).toBe(100);
    expect(defaults.RATE_LIMIT_SHORT_TTL_SECONDS).toBe(10);
    expect(defaults.RATE_LIMIT_SHORT_LIMIT).toBe(20);
    expect(defaults.TRUST_PROXY).toBe(0);

    const enabledOverride = validateEnv({
      ...validBase,
      RATE_LIMIT_ENABLED: 'true',
      TRUST_PROXY: '1',
    });
    expect(enabledOverride.RATE_LIMIT_ENABLED).toBe(true);
    expect(enabledOverride.TRUST_PROXY).toBe(1);

    const disabledOverride = validateEnv({
      ...validBase,
      RATE_LIMIT_ENABLED: 'false',
    });
    expect(disabledOverride.RATE_LIMIT_ENABLED).toBe(false);
  });

  it('applies Ably defaults, treats empty key as undefined, and allows leaving ABLY_API_KEY unset in production', () => {
    const defaults = validateEnv(validBase);
    expect(defaults.ABLY_API_KEY).toBeUndefined();
    expect(defaults.ABLY_CHANNEL_PREFIX).toBe('nuzulna');
    expect(defaults.ABLY_TOKEN_TTL_SECONDS).toBe(3600);

    const emptyKey = validateEnv({
      ...validBase,
      ABLY_API_KEY: '',
    });
    expect(emptyKey.ABLY_API_KEY).toBeUndefined();

    const prodWithoutAbly = validateEnv({
      ...validBase,
      NODE_ENV: 'production',
      JWT_SECRET: 'super-strong-production-jwt-secret-key-32-chars',
      OAUTH_TICKET_SECRET:
        'super-strong-production-oauth-ticket-secret-32-chars',
      MAIL_HOST: 'smtp.resend.com',
    });
    expect(prodWithoutAbly.ABLY_API_KEY).toBeUndefined();

    const configured = validateEnv({
      ...validBase,
      ABLY_API_KEY: 'appId.keyId:keySecret',
      ABLY_CHANNEL_PREFIX: 'nuzulna-dev:v1',
      ABLY_TOKEN_TTL_SECONDS: '1800',
    });
    expect(configured.ABLY_API_KEY).toBe('appId.keyId:keySecret');
    expect(configured.ABLY_CHANNEL_PREFIX).toBe('nuzulna-dev:v1');
    expect(configured.ABLY_TOKEN_TTL_SECONDS).toBe(1800);

    expect(() =>
      validateEnv({
        ...validBase,
        ABLY_CHANNEL_PREFIX: 'invalid prefix!',
      }),
    ).toThrow(/ABLY_CHANNEL_PREFIX/);
    expect(() =>
      validateEnv({
        ...validBase,
        ABLY_TOKEN_TTL_SECONDS: '30',
      }),
    ).toThrow(/ABLY_TOKEN_TTL_SECONDS/);
  });
});
