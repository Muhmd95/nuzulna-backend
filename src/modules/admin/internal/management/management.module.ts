import { Module } from '@nestjs/common';
import { ManagementController } from './management.controller.js';
import { ManagementRepository } from './management.repository.js';
import { ManagementService } from './management.service.js';

@Module({
  controllers: [ManagementController],
  providers: [ManagementService, ManagementRepository],
  exports: [ManagementService],
})
export class ManagementModule {}
