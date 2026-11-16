import { Inject, Injectable } from '@nestjs/common';
import { AssignmentsRepository } from './assignments.repository.js';

/** Dispatches and manages STAFF_ASSIGNMENTS across verification, viewing, application, extension, maintenance. */
@Injectable()
export class AssignmentsService {
  constructor(
    @Inject(AssignmentsRepository)
    private readonly repository: AssignmentsRepository,
  ) {}
}
