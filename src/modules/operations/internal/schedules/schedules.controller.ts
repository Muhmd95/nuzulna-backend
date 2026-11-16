import { Controller, Inject } from '@nestjs/common';
import { SchedulesService } from './schedules.service.js';

/** Staff schedule routes: working hours and availability calendar slots. */
@Controller('operations/schedules')
export class SchedulesController {
  constructor(
    @Inject(SchedulesService)
    private readonly service: SchedulesService,
  ) {}
}
