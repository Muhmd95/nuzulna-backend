import { Controller, Get, Inject } from '@nestjs/common';
import { AppService } from './app.service.js';
import { Public } from './modules/identity/public/auth.decorators.js';
import { SkipRateLimit } from './platform/rate-limit/rate-limit.decorators.js';

@Controller('health')
export class AppController {
  constructor(@Inject(AppService) private readonly appService: AppService) {}

  @Public()
  @SkipRateLimit()
  @Get()
  getHealth() {
    return this.appService.getHealth();
  }
}
