import { Inject, Injectable } from '@nestjs/common';
import { UsersRepository } from './users.repository.js';

/** Manages end-user accounts, profiles, spoken languages, and landlord profiles. */
@Injectable()
export class UsersService {
  constructor(
    @Inject(UsersRepository)
    private readonly repository: UsersRepository,
  ) {}
}
