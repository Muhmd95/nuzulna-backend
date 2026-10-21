import { Module } from '@nestjs/common';
import { RentalApplicationsController } from './rental-applications.controller.js';
import { RentalApplicationsService } from './rental-applications.service.js';
import { RentalApplicationsRepository } from './rental-applications.repository.js';

@Module({
  controllers: [RentalApplicationsController],
  providers: [RentalApplicationsService, RentalApplicationsRepository],
  exports: [RentalApplicationsService],
})
export class RentalApplicationsModule {}
