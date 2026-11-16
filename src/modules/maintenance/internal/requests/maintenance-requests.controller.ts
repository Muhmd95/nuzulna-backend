import { Controller, Inject } from '@nestjs/common';
import { MaintenanceRequestsService } from './maintenance-requests.service.js';

/** Maintenance requests endpoints: file request, list requests for active contract, update status. */
@Controller('maintenance/requests')
export class MaintenanceRequestsController {
  constructor(
    @Inject(MaintenanceRequestsService)
    private readonly service: MaintenanceRequestsService,
  ) {}
}
