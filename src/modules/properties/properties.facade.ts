import { Inject, Injectable } from '@nestjs/common';
import type { AuthenticatedUser } from '../identity/public/auth.types.js';
import { InventoryService } from './internal/inventory/inventory.service.js';
import type {
  AmenityResponseDto,
  CreateAmenityDto,
  UpdateAmenityDto,
} from './public/amenities.dto.js';

/** Public module entry point for cross-module property operations. */
@Injectable()
export class PropertiesFacade {
  constructor(
    @Inject(InventoryService)
    private readonly inventoryService: InventoryService,
  ) {}

  async createAmenity(
    actor: AuthenticatedUser,
    dto: CreateAmenityDto,
  ): Promise<AmenityResponseDto> {
    return this.inventoryService.createAmenity(actor, dto);
  }

  async updateAmenity(
    actor: AuthenticatedUser,
    amenityId: string,
    dto: UpdateAmenityDto,
  ): Promise<AmenityResponseDto> {
    return this.inventoryService.updateAmenity(actor, amenityId, dto);
  }

  async deleteAmenity(
    actor: AuthenticatedUser,
    amenityId: string,
  ): Promise<void> {
    return this.inventoryService.deleteAmenity(actor, amenityId);
  }
}
