import { Controller, Inject } from '@nestjs/common';
import { RentalApplicationsService } from './rental-applications.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller('rentals/applications')
export class RentalApplicationsController {
  constructor(
    @Inject(RentalApplicationsService)
    private readonly service: RentalApplicationsService,
  ) {}
}
