import { Inject, Injectable } from '@nestjs/common';
import { SchedulesRepository } from './schedules.repository.js';

/** Manages staff working hours, scheduled availability slots, and conflict resolution. */
@Injectable()
export class SchedulesService {
  constructor(
    @Inject(SchedulesRepository)
    private readonly repository: SchedulesRepository,
  ) {}
}
