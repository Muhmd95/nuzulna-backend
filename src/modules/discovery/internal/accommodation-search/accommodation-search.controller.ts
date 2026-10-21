import { Controller, Inject } from '@nestjs/common';
import { AccommodationSearchService } from './accommodation-search.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller('discovery/accommodation-search')
export class AccommodationSearchController {
  constructor(
    @Inject(AccommodationSearchService)
    private readonly service: AccommodationSearchService,
  ) {}
}
