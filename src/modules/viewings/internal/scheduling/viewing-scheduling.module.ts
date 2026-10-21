import { Module } from '@nestjs/common';
import { ViewingSchedulingController } from './viewing-scheduling.controller.js';
import { ViewingSchedulingService } from './viewing-scheduling.service.js';
import { ViewingSchedulingRepository } from './viewing-scheduling.repository.js';

@Module({
  controllers: [ViewingSchedulingController],
  providers: [ViewingSchedulingService, ViewingSchedulingRepository],
  exports: [ViewingSchedulingService],
})
export class ViewingSchedulingModule {}
