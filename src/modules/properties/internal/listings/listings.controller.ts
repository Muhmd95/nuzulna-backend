import { Controller, Inject } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ListingsService } from './listings.service.js';

@ApiTags('Properties - Listings')
@Controller()
export class ListingsController {
  constructor(
    @Inject(ListingsService) private readonly service: ListingsService,
  ) {}
}
