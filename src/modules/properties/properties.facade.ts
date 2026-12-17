import { Inject, Injectable } from '@nestjs/common';
import type { AuthenticatedUser } from '../identity/public/auth.types.js';
import { InventoryService } from './internal/inventory/inventory.service.js';
import { ListingsService } from './internal/listings/listings.service.js';
import type {
  AmenityResponseDto,
  CreateAmenityDto,
  UpdateAmenityDto,
} from './public/amenities.dto.js';
import type {
  PublicListingCatalogPage,
  PublicListingSummary,
  PublicListingViewingDetails,
  PublicProposalListingSummary,
  PublicRentalListingSummary,
  SearchPublicListingsInput,
} from './public/properties.types.js';

/** Public module entry point for cross-module property and listing queries. */
@Injectable()
export class PropertiesFacade {
  constructor(
    @Inject(ListingsService)
    private readonly listingsService: ListingsService,
    @Inject(InventoryService)
    private readonly inventoryService: InventoryService,
  ) {}

  async getListing(listingId: string): Promise<PublicListingSummary | null> {
    return this.listingsService.getPublicListingSummaryForFacade(listingId);
  }

  async getListingViewingDetails(
    listingId: string,
  ): Promise<PublicListingViewingDetails | null> {
    return this.listingsService.getListingViewingDetailsForFacade(listingId);
  }

  async getListingViewingDetailsByIds(
    listingIds: readonly string[],
  ): Promise<ReadonlyMap<string, PublicListingViewingDetails>> {
    return this.listingsService.getListingViewingDetailsByIdsForFacade(
      listingIds,
    );
  }

  async getListingForRental(
    listingId: string,
  ): Promise<PublicRentalListingSummary | null> {
    return this.listingsService.getListingForRentalForFacade(listingId);
  }

  async searchPublicListingsKeyset(
    input: SearchPublicListingsInput,
  ): Promise<PublicListingCatalogPage> {
    return this.listingsService.searchPublicListingsForFacade(input);
  }

  async getPublicListingsByIds(
    listingIds: readonly string[],
  ): Promise<ReadonlyMap<string, PublicProposalListingSummary>> {
    return this.listingsService.getPublicListingsByIdsForFacade(listingIds);
  }

  async verifyLandlordOwnsApartment(
    landlordId: string,
    apartmentId: string,
  ): Promise<boolean> {
    return this.inventoryService.verifyLandlordOwnsApartmentForFacade(
      landlordId,
      apartmentId,
    );
  }

  async verifyApartmentExists(apartmentId: string): Promise<boolean> {
    return this.inventoryService.verifyApartmentExistsForFacade(apartmentId);
  }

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
