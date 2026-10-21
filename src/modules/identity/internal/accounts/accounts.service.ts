import { Inject, Injectable } from '@nestjs/common';
import { AccountsRepository } from './accounts.repository.js';

/** Account identity and lifecycle. Implement persistence and permissions before exposing account operations. */
@Injectable()
export class AccountsService {
  constructor(
    @Inject(AccountsRepository) private readonly repository: AccountsRepository,
  ) {}
}
