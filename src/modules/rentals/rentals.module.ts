import { Module } from '@nestjs/common';
import { RentalApplicationsModule } from './internal/applications/rental-applications.module.js';
import { ContractsModule } from './internal/contracts/contracts.module.js';
import { AvailabilityModule } from './internal/availability/availability.module.js';
import { StaysModule } from './internal/stays/stays.module.js';
import { ExtensionsModule } from './internal/extensions/extensions.module.js';
import { LandlordIntakeModule } from './internal/landlord-intake/landlord-intake.module.js';
import { RentalsFacade } from './rentals.facade.js';

@Module({
  imports: [
    RentalApplicationsModule,
    ContractsModule,
    AvailabilityModule,
    StaysModule,
    ExtensionsModule,
    LandlordIntakeModule,
  ],
  providers: [RentalsFacade],
  exports: [RentalsFacade],
})
export class RentalsModule {}
