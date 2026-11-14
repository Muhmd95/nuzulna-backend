import { Inject, Injectable } from '@nestjs/common';
import { PropertyApplicationsRepository } from './property-applications.repository.js';

/** Property-scoped rental and extension application intake. Landlord view of applications for their properties. */
@Injectable()
export class PropertyApplicationsService {
  constructor(
    @Inject(PropertyApplicationsRepository)
    private readonly repository: PropertyApplicationsRepository,
  ) {}
}
