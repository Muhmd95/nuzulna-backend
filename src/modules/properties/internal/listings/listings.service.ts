import { Inject, Injectable } from '@nestjs/common';
import { ListingsRepository } from './listings.repository.js';

/** Listing descriptions, advertised terms, and publication state. A published listing is not proof of date availability. */
@Injectable()
export class ListingsService {
  constructor(
    @Inject(ListingsRepository) private readonly repository: ListingsRepository,
  ) {}
}
