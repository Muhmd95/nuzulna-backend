import { Controller, Inject } from '@nestjs/common';
import { AvailabilityService } from './availability.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller('rentals/availability')
export class AvailabilityController {
  constructor(
    @Inject(AvailabilityService) private readonly service: AvailabilityService,
  ) {}
}
