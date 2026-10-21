import { Inject, Injectable } from '@nestjs/common';
import { ViewingSchedulingRepository } from './viewing-scheduling.repository.js';

/** Appointments, rescheduling history, staff availability, and outcomes. */
@Injectable()
export class ViewingSchedulingService {
  constructor(
    @Inject(ViewingSchedulingRepository)
    private readonly repository: ViewingSchedulingRepository,
  ) {}
}
