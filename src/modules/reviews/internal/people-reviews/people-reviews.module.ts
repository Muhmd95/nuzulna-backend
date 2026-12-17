import { Module } from '@nestjs/common';
import { IdentityModule } from '../../../identity/identity.module.js';
import { RentalsModule } from '../../../rentals/rentals.module.js';
import { PeopleReviewsController } from './people-reviews.controller.js';
import { PeopleReviewsRepository } from './people-reviews.repository.js';
import { PeopleReviewsService } from './people-reviews.service.js';

@Module({
  imports: [RentalsModule, IdentityModule],
  controllers: [PeopleReviewsController],
  providers: [PeopleReviewsService, PeopleReviewsRepository],
  exports: [PeopleReviewsService],
})
export class PeopleReviewsModule {}
