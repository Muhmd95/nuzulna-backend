import { Module } from '@nestjs/common';
import { PropertyApplicationsController } from './property-applications.controller.js';
import { PropertyApplicationsService } from './property-applications.service.js';
import { PropertyApplicationsRepository } from './property-applications.repository.js';

@Module({
  controllers: [PropertyApplicationsController],
  providers: [PropertyApplicationsService, PropertyApplicationsRepository],
  exports: [PropertyApplicationsService],
})
export class PropertyApplicationsModule {}
