import { Controller, Inject } from '@nestjs/common';
import { UsersService } from './users.service.js';

/** End-user account, profile, housemate discovery, and landlord self-service endpoints. */
@Controller()
export class UsersController {
  constructor(
    @Inject(UsersService)
    private readonly service: UsersService,
  ) {}
}
