import { Module } from '@nestjs/common';
import { PropertiesModule } from '../../../properties/properties.module.js';
import { ManagementController } from './management.controller.js';
import { ManagementRepository } from './management.repository.js';
import { ManagementService } from './management.service.js';

@Module({
  imports: [PropertiesModule],
  controllers: [ManagementController],
  providers: [ManagementService, ManagementRepository],
  exports: [ManagementService],
})
export class ManagementModule {}
