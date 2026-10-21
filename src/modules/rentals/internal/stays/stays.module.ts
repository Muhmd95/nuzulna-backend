import { Module } from '@nestjs/common';
import { StaysController } from './stays.controller.js';
import { StaysService } from './stays.service.js';
import { StaysRepository } from './stays.repository.js';

@Module({
  controllers: [StaysController],
  providers: [StaysService, StaysRepository],
  exports: [StaysService],
})
export class StaysModule {}
