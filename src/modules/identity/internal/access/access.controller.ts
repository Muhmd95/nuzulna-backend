import { Controller, Inject } from '@nestjs/common';
import { AccessService } from './access.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller('identity/access')
export class AccessController {
  constructor(@Inject(AccessService) private readonly service: AccessService) {}
}
