import { Inject, Injectable } from '@nestjs/common';
import { VerificationRepository } from './verification.repository.js';

/** Staff inspection findings and prerequisites for listing publication. */
@Injectable()
export class VerificationService {
  constructor(
    @Inject(VerificationRepository)
    private readonly repository: VerificationRepository,
  ) {}
}
