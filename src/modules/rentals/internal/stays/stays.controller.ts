import { Controller, Inject } from '@nestjs/common';
import { StaysService } from './stays.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller('rentals/stays')
export class StaysController {
  constructor(@Inject(StaysService) private readonly service: StaysService) {}
}
