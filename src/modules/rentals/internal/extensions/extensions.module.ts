import { Module } from '@nestjs/common';
import { IdentityModule } from '../../../identity/identity.module.js';
import { ContractsModule } from '../contracts/contracts.module.js';
import { ExtensionsController } from './extensions.controller.js';
import { ExtensionsRepository } from './extensions.repository.js';
import { ExtensionsService } from './extensions.service.js';

@Module({
  imports: [ContractsModule, IdentityModule],
  controllers: [ExtensionsController],
  providers: [ExtensionsService, ExtensionsRepository],
  exports: [ExtensionsService],
})
export class ExtensionsModule {}
