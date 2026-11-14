import { Controller, Inject } from '@nestjs/common';
import { AuthorizationService } from './authorization.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller('identity/authorization')
export class AuthorizationController {
  constructor(
    @Inject(AuthorizationService)
    private readonly service: AuthorizationService,
  ) {}
}
