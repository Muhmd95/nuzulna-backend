import { Controller, Inject } from '@nestjs/common';
import { InventoryService } from './inventory.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller()
export class InventoryController {
  constructor(
    @Inject(InventoryService) private readonly service: InventoryService,
  ) {}
}
