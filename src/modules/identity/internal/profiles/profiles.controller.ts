import { Controller, Inject } from '@nestjs/common';
import { ProfilesService } from './profiles.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller('identity/profiles')
export class ProfilesController {
  constructor(
    @Inject(ProfilesService) private readonly service: ProfilesService,
  ) {}
}
