import { Controller, Inject } from '@nestjs/common';
import { RolesService } from './roles.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller('identity/roles')
export class RolesController {
  constructor(@Inject(RolesService) private readonly service: RolesService) {}
}
