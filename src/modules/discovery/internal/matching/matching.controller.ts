import { Controller, Inject } from '@nestjs/common';
import { MatchingService } from './matching.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller('discovery/matching')
export class MatchingController {
  constructor(
    @Inject(MatchingService) private readonly service: MatchingService,
  ) {}
}
