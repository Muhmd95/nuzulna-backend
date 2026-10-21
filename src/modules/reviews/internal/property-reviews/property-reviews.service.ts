import { Inject, Injectable } from '@nestjs/common';
import { PropertyReviewsRepository } from './property-reviews.repository.js';

/** Property review eligibility, submission, duplicate limits, and publication. Obtain authoritative stay facts from Rentals. */
@Injectable()
export class PropertyReviewsService {
  constructor(
    @Inject(PropertyReviewsRepository)
    private readonly repository: PropertyReviewsRepository,
  ) {}
}
