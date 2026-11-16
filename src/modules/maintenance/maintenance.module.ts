import { Module } from '@nestjs/common';
import { MaintenanceRequestsModule } from './internal/requests/maintenance-requests.module.js';
import { MaintenanceFacade } from './maintenance.facade.js';

@Module({
  imports: [MaintenanceRequestsModule],
  providers: [MaintenanceFacade],
  exports: [MaintenanceFacade],
})
export class MaintenanceModule {}
