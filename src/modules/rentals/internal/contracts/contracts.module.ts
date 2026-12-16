import { Module } from '@nestjs/common';
import { IdentityModule } from '../../../identity/identity.module.js';
import { OperationsModule } from '../../../operations/operations.module.js';
import { PropertiesModule } from '../../../properties/properties.module.js';
import { ContractsController } from './contracts.controller.js';
import { ContractsRepository } from './contracts.repository.js';
import { ContractsService } from './contracts.service.js';

@Module({
  imports: [PropertiesModule, OperationsModule, IdentityModule],
  controllers: [ContractsController],
  providers: [ContractsService, ContractsRepository],
  exports: [ContractsService],
})
export class ContractsModule {}
