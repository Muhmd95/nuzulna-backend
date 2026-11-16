import { Inject, Injectable } from '@nestjs/common';
import { ProposalsRepository } from './proposals.repository.js';

/** Manages landlord PROPOSALS to customer posts, staff mediation, and customer responses. */
@Injectable()
export class ProposalsService {
  constructor(
    @Inject(ProposalsRepository)
    private readonly repository: ProposalsRepository,
  ) {}
}
