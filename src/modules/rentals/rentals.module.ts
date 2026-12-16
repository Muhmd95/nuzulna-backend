import { Module } from '@nestjs/common';
import { RentalApplicationsModule } from './internal/applications/rental-applications.module.js';
import { ContractsModule } from './internal/contracts/contracts.module.js';
import { ExtensionsModule } from './internal/extensions/extensions.module.js';
import { ViewingsModule } from './internal/viewings/viewings.module.js';
import { RentalsFacade } from './rentals.facade.js';

@Module({
  imports: [
    RentalApplicationsModule,
    ContractsModule,
    ExtensionsModule,
    ViewingsModule,
  ],
  providers: [RentalsFacade],
  exports: [RentalsFacade],
})
export class RentalsModule {}
