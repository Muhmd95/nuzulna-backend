import { Controller, Inject } from '@nestjs/common';
import { PeopleReviewsService } from './people-reviews.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller('reviews/people-reviews')
export class PeopleReviewsController {
  constructor(
    @Inject(PeopleReviewsService)
    private readonly service: PeopleReviewsService,
  ) {}
}
