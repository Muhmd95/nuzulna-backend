import { Module } from '@nestjs/common';
import { AssignmentsModule } from './internal/assignments/assignments.module.js';
import { SchedulesModule } from './internal/schedules/schedules.module.js';
import { OperationsFacade } from './operations.facade.js';

@Module({
  imports: [AssignmentsModule, SchedulesModule],
  providers: [OperationsFacade],
  exports: [OperationsFacade],
})
export class OperationsModule {}
