import { Controller, Inject } from '@nestjs/common';
import { ProposalsService } from './proposals.service.js';

/** Landlord proposals routes: submit proposal, view proposals for post, accept/decline. */
@Controller('discovery/proposals')
export class ProposalsController {
  constructor(
    @Inject(ProposalsService)
    private readonly service: ProposalsService,
  ) {}
}
