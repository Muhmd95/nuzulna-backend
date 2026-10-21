import { Module } from '@nestjs/common';
import { AccommodationSearchModule } from './internal/accommodation-search/accommodation-search.module.js';

@Module({
  imports: [AccommodationSearchModule],
})
export class DiscoveryModule {}
