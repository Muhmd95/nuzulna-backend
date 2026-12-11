import { Module } from '@nestjs/common';
import { OperationsModule } from '../../../operations/operations.module.js';
import { VerificationController } from './verification.controller.js';
import { VerificationService } from './verification.service.js';
import { VerificationRepository } from './verification.repository.js';

@Module({
  imports: [OperationsModule],
  controllers: [VerificationController],
  providers: [VerificationService, VerificationRepository],
  exports: [VerificationService],
})
export class VerificationModule {}
