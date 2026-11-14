import { Inject, Injectable } from '@nestjs/common';
import { AuthorizationRepository } from './authorization.repository.js';

/** Permission checks, ownership verification, and access control enforcement. */
@Injectable()
export class AuthorizationService {
  constructor(
    @Inject(AuthorizationRepository)
    private readonly repository: AuthorizationRepository,
  ) {}
}
