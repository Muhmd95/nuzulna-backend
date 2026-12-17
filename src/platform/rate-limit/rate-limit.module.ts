import { Global, Module } from '@nestjs/common';
import { AppThrottlerGuard } from './app-throttler.guard.js';

@Global()
@Module({
  providers: [AppThrottlerGuard],
  exports: [AppThrottlerGuard],
})
export class RateLimitModule {}
