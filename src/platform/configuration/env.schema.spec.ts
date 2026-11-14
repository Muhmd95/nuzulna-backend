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
    expect(config.DATABASE_URL).toBe(validBase.DATABASE_URL);
  });

  it('coerces string port to number', () => {
    const config = validateEnv({
      ...validBase,
      PORT: '8080',
    });
    expect(config.PORT).toBe(8080);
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
});
