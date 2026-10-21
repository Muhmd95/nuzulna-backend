import { Controller, Inject } from '@nestjs/common';
import { AccountsService } from './accounts.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller('identity/accounts')
export class AccountsController {
  constructor(
    @Inject(AccountsService) private readonly service: AccountsService,
  ) {}
}
