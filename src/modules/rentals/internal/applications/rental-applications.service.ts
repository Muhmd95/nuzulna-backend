import { Inject, Injectable } from '@nestjs/common';
import { RentalApplicationsRepository } from './rental-applications.repository.js';

/** Rental applications and permitted transitions. A pending application does not reserve accommodation. */
@Injectable()
export class RentalApplicationsService {
  constructor(
    @Inject(RentalApplicationsRepository)
    private readonly repository: RentalApplicationsRepository,
  ) {}
}
