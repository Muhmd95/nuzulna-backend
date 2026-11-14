import { describe, it, expect } from 'vitest';
import { Test } from '@nestjs/testing';
import { Logger } from 'nestjs-pino';
import { AppLoggerModule } from './logger.module.js';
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
});
