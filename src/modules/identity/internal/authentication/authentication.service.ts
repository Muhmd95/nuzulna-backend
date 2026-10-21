import { Inject, Injectable } from '@nestjs/common';
import { AuthenticationRepository } from './authentication.repository.js';

/** Authentication strategy is undecided. No login, password, token, or session implementation is included. */
@Injectable()
export class AuthenticationService {
  constructor(
    @Inject(AuthenticationRepository)
    private readonly repository: AuthenticationRepository,
  ) {}
}
