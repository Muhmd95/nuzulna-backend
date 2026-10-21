import { Controller, Inject } from '@nestjs/common';
import { ListingsService } from './listings.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller('properties/listings')
export class ListingsController {
  constructor(
    @Inject(ListingsService) private readonly service: ListingsService,
  ) {}
}
