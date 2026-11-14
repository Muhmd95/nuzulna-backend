import { Controller, Inject } from '@nestjs/common';
import { PropertyApplicationsService } from './property-applications.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller('properties/applications')
export class PropertyApplicationsController {
  constructor(
    @Inject(PropertyApplicationsService)
    private readonly service: PropertyApplicationsService,
  ) {}
}
