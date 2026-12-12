import { Module } from '@nestjs/common';
import { IdentityModule } from '../../../identity/identity.module.js';
import { MatchingController } from './matching.controller.js';
import { MatchingService } from './matching.service.js';
import { MatchingRepository } from './matching.repository.js';

@Module({
  imports: [IdentityModule],
  controllers: [MatchingController],
  providers: [MatchingService, MatchingRepository],
  exports: [MatchingService],
})
export class MatchingModule {}
