import { Module } from '@nestjs/common';
import { LandlordIntakeController } from './landlord-intake.controller.js';
import { LandlordIntakeService } from './landlord-intake.service.js';
import { LandlordIntakeRepository } from './landlord-intake.repository.js';

@Module({
  controllers: [LandlordIntakeController],
  providers: [LandlordIntakeService, LandlordIntakeRepository],
  exports: [LandlordIntakeService],
})
export class LandlordIntakeModule {}
