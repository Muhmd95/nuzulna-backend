import { Inject, Injectable } from '@nestjs/common';
import { MatchingRepository } from './matching.repository.js';

/** User and student matching for accommodation discovery. */
@Injectable()
export class MatchingService {
  constructor(
    @Inject(MatchingRepository) private readonly repository: MatchingRepository,
  ) {}
}
