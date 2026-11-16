import { Inject, Injectable } from '@nestjs/common';
import { AcademicsRepository } from './academics.repository.js';

/** Manages universities, campuses, and student academic verification. */
@Injectable()
export class AcademicsService {
  constructor(
    @Inject(AcademicsRepository)
    private readonly repository: AcademicsRepository,
  ) {}
}
