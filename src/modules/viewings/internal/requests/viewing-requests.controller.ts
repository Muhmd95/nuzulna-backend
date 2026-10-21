import { Controller, Inject } from '@nestjs/common';
import { ViewingRequestsService } from './viewing-requests.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller('viewings/requests')
export class ViewingRequestsController {
  constructor(
    @Inject(ViewingRequestsService)
    private readonly service: ViewingRequestsService,
  ) {}
}
