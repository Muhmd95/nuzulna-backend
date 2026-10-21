import { Inject, Injectable } from '@nestjs/common';
import { ContractsRepository } from './contracts.repository.js';

/** Agreed terms, required acceptances, confirmation, cancellation, and historical snapshots. */
@Injectable()
export class ContractsService {
  constructor(
    @Inject(ContractsRepository)
    private readonly repository: ContractsRepository,
  ) {}
}
