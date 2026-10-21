import { Module } from '@nestjs/common';
import { PropertyReviewsController } from './property-reviews.controller.js';
import { PropertyReviewsService } from './property-reviews.service.js';
import { PropertyReviewsRepository } from './property-reviews.repository.js';

@Module({
  controllers: [PropertyReviewsController],
  providers: [PropertyReviewsService, PropertyReviewsRepository],
  exports: [PropertyReviewsService],
})
export class PropertyReviewsModule {}
