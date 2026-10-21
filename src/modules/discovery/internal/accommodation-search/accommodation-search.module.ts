import { Module } from '@nestjs/common';
import { AccommodationSearchController } from './accommodation-search.controller.js';
import { AccommodationSearchService } from './accommodation-search.service.js';
import { AccommodationSearchRepository } from './accommodation-search.repository.js';

@Module({
  controllers: [AccommodationSearchController],
  providers: [AccommodationSearchService, AccommodationSearchRepository],
  exports: [AccommodationSearchService],
})
export class AccommodationSearchModule {}
