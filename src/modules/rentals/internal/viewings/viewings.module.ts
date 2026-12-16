import { Module } from '@nestjs/common';
import { IdentityModule } from '../../../identity/identity.module.js';
import { OperationsModule } from '../../../operations/operations.module.js';
import { PropertiesModule } from '../../../properties/properties.module.js';
import { ViewingsController } from './viewings.controller.js';
import { ViewingsRepository } from './viewings.repository.js';
import { ViewingsService } from './viewings.service.js';

@Module({
  imports: [PropertiesModule, OperationsModule, IdentityModule],
  controllers: [ViewingsController],
  providers: [ViewingsService, ViewingsRepository],
  exports: [ViewingsService],
})
export class ViewingsModule {}
