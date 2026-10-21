import { Module } from '@nestjs/common';
import { PeopleReviewsController } from './people-reviews.controller.js';
import { PeopleReviewsService } from './people-reviews.service.js';
import { PeopleReviewsRepository } from './people-reviews.repository.js';

@Module({
  controllers: [PeopleReviewsController],
  providers: [PeopleReviewsService, PeopleReviewsRepository],
  exports: [PeopleReviewsService],
})
export class PeopleReviewsModule {}
