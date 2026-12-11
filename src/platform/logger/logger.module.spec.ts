import { describe, it, expect } from 'vitest';
import { Test } from '@nestjs/testing';
import { Logger } from 'nestjs-pino';
import { AppLoggerModule, sanitizeLogPayload } from './logger.module.js';
import { ConfigurationModule } from '../configuration/configuration.module.js';

describe('AppLoggerModule', () => {
  it('compiles and provides Logger', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ConfigurationModule, AppLoggerModule],
    }).compile();

    const logger = moduleRef.get(Logger);
    expect(logger).toBeDefined();
    expect(typeof logger.log).toBe('function');
  });

  it('redacts passwords and api_key while keeping tokens and otp visible', () => {
    const original = {
      email: 'user@example.com',
      password: 'plain-password',
      api_key: 'secret-api-key',
      nested: {
        access_token: 'jwt-token',
        otp: '123456',
      },
    };

    const sanitized = sanitizeLogPayload(original) as Record<string, unknown>;

    expect(sanitized['email']).toBe('user@example.com');
    expect(sanitized['password']).toBe('[REDACTED]');
    expect(sanitized['api_key']).toBe('[REDACTED]');
    expect(sanitized['nested']).toEqual({
      access_token: 'jwt-token',
      otp: '123456',
    });
    expect(original.password).toBe('plain-password');
  });

  it('truncates long strings and caps long arrays', () => {
    const longString = 'a'.repeat(350);
    const longArray = [1, 2, 3, 4, 5, 6, 7];

    const sanitized = sanitizeLogPayload({
      text: longString,
      items: longArray,
    }) as { text: string; items: unknown[] };

    expect(sanitized.text.endsWith('...[truncated]')).toBe(true);
    expect(sanitized.text.length).toBeLessThan(longString.length);
    expect(sanitized.items).toEqual([1, 2, 3, 4, 5, '... (+2 more)']);
  });
});
