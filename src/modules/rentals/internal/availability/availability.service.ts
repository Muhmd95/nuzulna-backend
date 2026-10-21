import { Inject, Injectable } from '@nestjs/common';
import { AvailabilityRepository } from './availability.repository.js';

/** Authoritative reservations, rental blocks, overlap checks, and calendar queries. All allocation-changing paths must share the locking strategy. */
@Injectable()
export class AvailabilityService {
  constructor(
    @Inject(AvailabilityRepository)
    private readonly repository: AvailabilityRepository,
  ) {}
}
