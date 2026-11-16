import { Module } from '@nestjs/common';
import { AcademicsController } from './academics.controller.js';
import { AcademicsService } from './academics.service.js';
import { AcademicsRepository } from './academics.repository.js';

@Module({
  controllers: [AcademicsController],
  providers: [AcademicsService, AcademicsRepository],
  exports: [AcademicsService],
})
export class AcademicsModule {}
