import { Module } from '@nestjs/common';
import { PropertiesModule } from '../../../properties/properties.module.js';
import { PostsModule } from '../posts/posts.module.js';
import { ProposalsController } from './proposals.controller.js';
import { ProposalsService } from './proposals.service.js';
import { ProposalsRepository } from './proposals.repository.js';

@Module({
  imports: [PostsModule, PropertiesModule],
  controllers: [ProposalsController],
  providers: [ProposalsService, ProposalsRepository],
  exports: [ProposalsService],
})
export class ProposalsModule {}
