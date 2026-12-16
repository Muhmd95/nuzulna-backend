import { Module } from '@nestjs/common';
import { IdentityModule } from '../../../identity/identity.module.js';
import { OperationsModule } from '../../../operations/operations.module.js';
import { PropertiesModule } from '../../../properties/properties.module.js';
import { ContractsModule } from '../contracts/contracts.module.js';
import { ViewingsModule } from '../viewings/viewings.module.js';
import { RentalApplicationsController } from './rental-applications.controller.js';
import { RentalApplicationsRepository } from './rental-applications.repository.js';
import { RentalApplicationsService } from './rental-applications.service.js';

@Module({
  imports: [
    ContractsModule,
    PropertiesModule,
    OperationsModule,
    IdentityModule,
    ViewingsModule,
  ],
  controllers: [RentalApplicationsController],
  providers: [RentalApplicationsService, RentalApplicationsRepository],
  exports: [RentalApplicationsService],
})
export class RentalApplicationsModule {}
