import { Module } from '@nestjs/common';
import { MaintenanceRequestsController } from './maintenance-requests.controller.js';
import { MaintenanceRequestsService } from './maintenance-requests.service.js';
import { MaintenanceRequestsRepository } from './maintenance-requests.repository.js';

@Module({
  controllers: [MaintenanceRequestsController],
  providers: [MaintenanceRequestsService, MaintenanceRequestsRepository],
  exports: [MaintenanceRequestsService],
})
export class MaintenanceRequestsModule {}
