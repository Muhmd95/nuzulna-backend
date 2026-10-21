import { Controller, Inject } from '@nestjs/common';
import { ViewingSchedulingService } from './viewing-scheduling.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller('viewings/scheduling')
export class ViewingSchedulingController {
  constructor(
    @Inject(ViewingSchedulingService)
    private readonly service: ViewingSchedulingService,
  ) {}
}
