import { Controller, Inject } from '@nestjs/common';
import { PropertyReviewsService } from './property-reviews.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller('reviews/property-reviews')
export class PropertyReviewsController {
  constructor(
    @Inject(PropertyReviewsService)
    private readonly service: PropertyReviewsService,
  ) {}
}
