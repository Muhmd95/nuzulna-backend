import { Controller, Inject } from '@nestjs/common';
import { SearchService } from './search.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller('discovery/search')
export class SearchController {
  constructor(
    @Inject(SearchService)
    private readonly service: SearchService,
  ) {}
}
