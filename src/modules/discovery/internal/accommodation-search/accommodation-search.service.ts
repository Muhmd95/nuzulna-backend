import { Inject, Injectable } from '@nestjs/common';
import { AccommodationSearchRepository } from './accommodation-search.repository.js';

/** Compose published property results with rental availability through public module interfaces. Properties must not import Rentals for search. */
@Injectable()
export class AccommodationSearchService {
  constructor(
    @Inject(AccommodationSearchRepository)
    private readonly repository: AccommodationSearchRepository,
  ) {}
}
