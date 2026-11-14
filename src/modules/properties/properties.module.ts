import { Module } from '@nestjs/common';
import { InventoryModule } from './internal/inventory/inventory.module.js';
import { ListingsModule } from './internal/listings/listings.module.js';
import { VerificationModule } from './internal/verification/verification.module.js';
import { PropertyApplicationsModule } from './internal/applications/property-applications.module.js';
import { PropertiesFacade } from './properties.facade.js';

@Module({
  imports: [
    InventoryModule,
    ListingsModule,
    VerificationModule,
    PropertyApplicationsModule,
  ],
  providers: [PropertiesFacade],
  exports: [PropertiesFacade],
})
export class PropertiesModule {}
