import { Module } from '@nestjs/common';
import { SearchModule } from './internal/search/search.module.js';
import { MatchingModule } from './internal/matching/matching.module.js';
import { PostsModule } from './internal/posts/posts.module.js';
import { ProposalsModule } from './internal/proposals/proposals.module.js';

@Module({
  imports: [SearchModule, MatchingModule, PostsModule, ProposalsModule],
})
export class DiscoveryModule {}
