import { validateEnvironment } from './environment.validation.js';

describe('environment validation', () => {
  it('starts locally without a database connection', () => {
    expect(validateEnvironment({})).toEqual({
      nodeEnv: 'development',
      host: '127.0.0.1',
      port: 3000,
    });
  });

  it('accepts an explicit host, port, and environment', () => {
    expect(
      validateEnvironment({
        NODE_ENV: 'production',
        HOST: '0.0.0.0',
        PORT: '8080',
      }),
    ).toEqual({ nodeEnv: 'production', host: '0.0.0.0', port: 8080 });
  });

  it.each(['', '0', '-1', '65536', '3000.5', '3000abc', 'NaN'])(
    'rejects invalid PORT %j',
    (port) => {
      expect(() => validateEnvironment({ PORT: port })).toThrow('PORT');
    },
  );

  it('rejects an unknown environment', () => {
    expect(() => validateEnvironment({ NODE_ENV: 'prod' })).toThrow('NODE_ENV');
  });

  it('rejects a blank host', () => {
    expect(() => validateEnvironment({ HOST: '  ' })).toThrow('HOST');
  });
});
