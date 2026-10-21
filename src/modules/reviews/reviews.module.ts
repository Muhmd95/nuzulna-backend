import { Module } from '@nestjs/common';
import { PropertyReviewsModule } from './internal/property-reviews/property-reviews.module.js';
import { PeopleReviewsModule } from './internal/people-reviews/people-reviews.module.js';
import { ReviewsFacade } from './reviews.facade.js';

@Module({
  imports: [PropertyReviewsModule, PeopleReviewsModule],
  providers: [ReviewsFacade],
  exports: [ReviewsFacade],
})
export class ReviewsModule {}
