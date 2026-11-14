import { Module } from '@nestjs/common';
import { AuthorizationController } from './authorization.controller.js';
import { AuthorizationService } from './authorization.service.js';
import { AuthorizationRepository } from './authorization.repository.js';

@Module({
  controllers: [AuthorizationController],
  providers: [AuthorizationService, AuthorizationRepository],
  exports: [AuthorizationService],
})
export class AuthorizationModule {}
