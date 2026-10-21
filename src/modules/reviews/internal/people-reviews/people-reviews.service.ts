import { Inject, Injectable } from '@nestjs/common';
import { PeopleReviewsRepository } from './people-reviews.repository.js';

/** People review eligibility based on actual shared occupancy, self-review checks, and duplicate limits. */
@Injectable()
export class PeopleReviewsService {
  constructor(
    @Inject(PeopleReviewsRepository)
    private readonly repository: PeopleReviewsRepository,
  ) {}
}
