import { Inject, Injectable } from '@nestjs/common';
import { PostsRepository } from './posts.repository.js';

/** Manages customer housing-wanted POST records. */
@Injectable()
export class PostsService {
  constructor(
    @Inject(PostsRepository)
    private readonly repository: PostsRepository,
  ) {}
}
