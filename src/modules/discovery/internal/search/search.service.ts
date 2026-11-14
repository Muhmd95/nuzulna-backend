import { Inject, Injectable } from '@nestjs/common';
import { SearchRepository } from './search.repository.js';

/** Compose published property results with rental availability through public module interfaces. Properties must not import Rentals for search. */
@Injectable()
export class SearchService {
  constructor(
    @Inject(SearchRepository)
    private readonly repository: SearchRepository,
  ) {}
}
