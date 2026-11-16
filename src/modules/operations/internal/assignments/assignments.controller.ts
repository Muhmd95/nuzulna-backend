import { Controller, Inject } from '@nestjs/common';
import { AssignmentsService } from './assignments.service.js';

/** Staff assignment routes: Moderator dispatch, Staff queue management. */
@Controller('operations/assignments')
export class AssignmentsController {
  constructor(
    @Inject(AssignmentsService)
    private readonly service: AssignmentsService,
  ) {}
}
