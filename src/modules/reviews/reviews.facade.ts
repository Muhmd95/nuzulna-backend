import { Inject, Injectable } from '@nestjs/common';
import { PeopleReviewsService } from './internal/people-reviews/people-reviews.service.js';
import { PropertyReviewsService } from './internal/property-reviews/property-reviews.service.js';
import type {
  PublicPropertyRatingSummary,
  PublicUserRatingSummary,
} from './public/reviews.types.js';

/** Public module entry point for cross-module property and user rating queries. */
@Injectable()
export class ReviewsFacade {
  constructor(
    @Inject(PropertyReviewsService)
    private readonly propertyReviewsService: PropertyReviewsService,
    @Inject(PeopleReviewsService)
    private readonly peopleReviewsService: PeopleReviewsService,
  ) {}

  async getApartmentRatingSummary(
    apartmentId: string,
  ): Promise<PublicPropertyRatingSummary> {
    return this.propertyReviewsService.getApartmentRatingSummaryForFacade(
      apartmentId,
    );
  }

  async getUserRatingSummary(userId: string): Promise<PublicUserRatingSummary> {
    return this.peopleReviewsService.getUserRatingSummaryForFacade(userId);
  }
}
