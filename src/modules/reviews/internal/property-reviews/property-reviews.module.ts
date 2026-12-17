import { Module } from '@nestjs/common';
import { IdentityModule } from '../../../identity/identity.module.js';
import { PropertiesModule } from '../../../properties/properties.module.js';
import { RentalsModule } from '../../../rentals/rentals.module.js';
import { PropertyReviewsController } from './property-reviews.controller.js';
import { PropertyReviewsRepository } from './property-reviews.repository.js';
import { PropertyReviewsService } from './property-reviews.service.js';

@Module({
  imports: [RentalsModule, PropertiesModule, IdentityModule],
  controllers: [PropertyReviewsController],
  providers: [PropertyReviewsService, PropertyReviewsRepository],
  exports: [PropertyReviewsService],
})
export class PropertyReviewsModule {}
