import { Controller, Inject } from '@nestjs/common';
import { ContractsService } from './contracts.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller('rentals/contracts')
export class ContractsController {
  constructor(
    @Inject(ContractsService) private readonly service: ContractsService,
  ) {}
}
