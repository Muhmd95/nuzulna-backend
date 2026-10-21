import { Inject, Injectable } from '@nestjs/common';
import { InventoryRepository } from './inventory.repository.js';

/** Apartment, room, and shared-place structure. Capacity edits must be checked against existing rental commitments through an agreed workflow. */
@Injectable()
export class InventoryService {
  constructor(
    @Inject(InventoryRepository)
    private readonly repository: InventoryRepository,
  ) {}
}
