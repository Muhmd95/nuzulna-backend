import { Global, Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { ConfigurationService } from '../configuration/configuration.service.js';
import { AppThrottlerGuard } from './app-throttler.guard.js';

@Global()
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [ConfigurationService],
      useFactory: (config: ConfigurationService) => ({
        throttlers: [
          {
            name: 'short',
            ttl: config.rateLimitShortTtlMs,
            limit: config.rateLimitShortLimit,
          },
          {
            name: 'default',
            ttl: config.rateLimitTtlMs,
            limit: config.rateLimitLimit,
          },
        ],
        skipIf: () => !config.rateLimitEnabled,
      }),
    }),
  ],
  providers: [AppThrottlerGuard],
  exports: [AppThrottlerGuard, ThrottlerModule],
})
export class RateLimitModule {}
