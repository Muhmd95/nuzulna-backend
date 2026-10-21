import { Controller, Inject } from '@nestjs/common';
import { AuthenticationService } from './authentication.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller('identity/authentication')
export class AuthenticationController {
  constructor(
    @Inject(AuthenticationService)
    private readonly service: AuthenticationService,
  ) {}
}
