import { Controller, Inject } from '@nestjs/common';
import { ExtensionsService } from './extensions.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller('rentals/extensions')
export class ExtensionsController {
  constructor(
    @Inject(ExtensionsService) private readonly service: ExtensionsService,
  ) {}
}
