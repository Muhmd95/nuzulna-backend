import { Inject, Injectable } from '@nestjs/common';
import { MaintenanceRequestsRepository } from './maintenance-requests.repository.js';

/** Manages tenant MAINTENANCE_REQUEST lifecycle: submitted -> forwarded -> completed. */
@Injectable()
export class MaintenanceRequestsService {
  constructor(
    @Inject(MaintenanceRequestsRepository)
    private readonly repository: MaintenanceRequestsRepository,
  ) {}
}
