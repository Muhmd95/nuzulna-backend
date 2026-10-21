import { Inject, Injectable } from '@nestjs/common';
import { StaysRepository } from './stays.repository.js';

/** Actual occupants and recorded move-in/out dates, kept separate from planned contract dates. Provide occupancy facts to Reviews. */
@Injectable()
export class StaysService {
  constructor(
    @Inject(StaysRepository) private readonly repository: StaysRepository,
  ) {}
}
