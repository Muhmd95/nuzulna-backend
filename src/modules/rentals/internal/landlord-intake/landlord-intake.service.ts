import { Inject, Injectable } from '@nestjs/common';
import { LandlordIntakeRepository } from './landlord-intake.repository.js';

/** Landlord intake view for incoming rental applications and extension requests on their properties. */
@Injectable()
export class LandlordIntakeService {
  constructor(
    @Inject(LandlordIntakeRepository)
    private readonly repository: LandlordIntakeRepository,
  ) {}
}
