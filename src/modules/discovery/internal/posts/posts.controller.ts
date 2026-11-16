import { Controller, Inject } from '@nestjs/common';
import { PostsService } from './posts.service.js';

/** Customer housing-wanted posts routes: create, list, manage personal posts. */
@Controller('discovery/posts')
export class PostsController {
  constructor(
    @Inject(PostsService)
    private readonly service: PostsService,
  ) {}
}
