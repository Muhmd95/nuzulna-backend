import { Controller, Inject } from '@nestjs/common';
import { InventoryService } from './inventory.service.js';
import { ApiTags } from '@nestjs/swagger';

@ApiTags('Properties - Inventory')
@Controller()
export class InventoryController {
  constructor(
    @Inject(InventoryService) private readonly service: InventoryService,
  ) {}
}
