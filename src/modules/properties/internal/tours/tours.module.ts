import { Module } from '@nestjs/common';
import { ToursController } from './tours.controller.js';
import { ToursRepository } from './tours.repository.js';
import { ToursService } from './tours.service.js';

@Module({
  controllers: [ToursController],
  providers: [ToursService, ToursRepository],
  exports: [ToursService],
})
export class ToursModule {}
