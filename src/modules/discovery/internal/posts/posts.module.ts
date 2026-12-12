import { Module } from '@nestjs/common';
import { IdentityModule } from '../../../identity/identity.module.js';
import { PostsController } from './posts.controller.js';
import { PostsService } from './posts.service.js';
import { PostsRepository } from './posts.repository.js';

@Module({
  imports: [IdentityModule],
  controllers: [PostsController],
  providers: [PostsService, PostsRepository],
  exports: [PostsService],
})
export class PostsModule {}
