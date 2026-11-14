import { Module } from '@nestjs/common';
import { SearchModule } from './internal/search/search.module.js';
import { MatchingModule } from './internal/matching/matching.module.js';

@Module({
  imports: [SearchModule, MatchingModule],
})
export class DiscoveryModule {}
