import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../identity/public/auth.types.js';
import type { InventoryService } from './internal/inventory/inventory.service.js';
import type { ListingsService } from './internal/listings/listings.service.js';
import { PropertiesFacade } from './properties.facade.js';

const ADMIN_ACTOR: AuthenticatedUser = {
  userId: '1',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'admin',
  roles: ['admin'],
};

describe('PropertiesFacade', () => {
  function createSut() {
    const listingsServiceMock = {
      getPublicListingSummaryForFacade: vi.fn(),
      getListingViewingDetailsForFacade: vi.fn(),
      getListingViewingDetailsByIdsForFacade: vi.fn(),
      getListingForRentalForFacade: vi.fn(),
      searchPublicListingsForFacade: vi.fn(),
      getPublicListingsByIdsForFacade: vi.fn(),
    };
    const inventoryServiceMock = {
      verifyLandlordOwnsApartmentForFacade: vi.fn(),
      verifyApartmentExistsForFacade: vi.fn(),
      createAmenity: vi.fn(),
      updateAmenity: vi.fn(),
      deleteAmenity: vi.fn(),
    };

    const facade = new PropertiesFacade(
      listingsServiceMock as unknown as ListingsService,
      inventoryServiceMock as unknown as InventoryService,
    );

    return { facade, listingsServiceMock, inventoryServiceMock };
  }

  it('delegates listing, ownership, and amenity operations to internal services', async () => {
    const { facade, listingsServiceMock, inventoryServiceMock } = createSut();

    const listingSummary = {
      listingId: '77',
      apartmentId: '50',
      roomNumber: null,
      rentalMode: 'whole' as const,
      rent: 12000,
      deposit: 12000,
      paymentFrequency: 'monthly' as const,
      listingStatus: 'published' as const,
    };
    const viewingDetails = {
      listingId: '77',
      apartmentId: '50',
      landlordId: '10',
      roomNumber: null,
      rentalMode: 'whole' as const,
      listingStatus: 'published' as const,
      city: 'Cairo',
      neighborhood: 'Maadi',
      streetAddress: '12 Nile St',
      floorNumber: 3,
    };
    const amenity = {
      amenity_id: '7',
      name: 'Wi-Fi',
      category: 'connectivity',
      created_at: '2026-12-01T10:00:00.000Z',
      updated_at: '2026-12-01T10:00:00.000Z',
    };

    listingsServiceMock.getPublicListingSummaryForFacade.mockResolvedValue(
      listingSummary,
    );
    listingsServiceMock.getListingViewingDetailsForFacade.mockResolvedValue(
      viewingDetails,
    );
    inventoryServiceMock.verifyLandlordOwnsApartmentForFacade.mockResolvedValue(
      true,
    );
    inventoryServiceMock.createAmenity.mockResolvedValue(amenity);
    inventoryServiceMock.updateAmenity.mockResolvedValue(amenity);
    inventoryServiceMock.deleteAmenity.mockResolvedValue(undefined);

    await expect(facade.getListing('77')).resolves.toEqual(listingSummary);
    expect(
      listingsServiceMock.getPublicListingSummaryForFacade,
    ).toHaveBeenCalledWith('77');

    await expect(facade.getListingViewingDetails('77')).resolves.toEqual(
      viewingDetails,
    );
    expect(
      listingsServiceMock.getListingViewingDetailsForFacade,
    ).toHaveBeenCalledWith('77');

    const viewingDetailsMap = new Map([['77', viewingDetails]]);
    listingsServiceMock.getListingViewingDetailsByIdsForFacade.mockResolvedValue(
      viewingDetailsMap,
    );
    await expect(facade.getListingViewingDetailsByIds(['77'])).resolves.toEqual(
      viewingDetailsMap,
    );
    expect(
      listingsServiceMock.getListingViewingDetailsByIdsForFacade,
    ).toHaveBeenCalledWith(['77']);

    await expect(facade.verifyLandlordOwnsApartment('10', '50')).resolves.toBe(
      true,
    );
    expect(
      inventoryServiceMock.verifyLandlordOwnsApartmentForFacade,
    ).toHaveBeenCalledWith('10', '50');

    await expect(
      facade.createAmenity(ADMIN_ACTOR, {
        name: 'Wi-Fi',
        category: 'connectivity',
      }),
    ).resolves.toEqual(amenity);
    expect(inventoryServiceMock.createAmenity).toHaveBeenCalledWith(
      ADMIN_ACTOR,
      { name: 'Wi-Fi', category: 'connectivity' },
    );

    await expect(
      facade.updateAmenity(ADMIN_ACTOR, '7', { name: 'Fiber Wi-Fi' }),
    ).resolves.toEqual(amenity);
    expect(inventoryServiceMock.updateAmenity).toHaveBeenCalledWith(
      ADMIN_ACTOR,
      '7',
      { name: 'Fiber Wi-Fi' },
    );

    await expect(
      facade.deleteAmenity(ADMIN_ACTOR, '7'),
    ).resolves.toBeUndefined();
    expect(inventoryServiceMock.deleteAmenity).toHaveBeenCalledWith(
      ADMIN_ACTOR,
      '7',
    );

    const searchPage = { items: [], nextCursor: null };
    const proposalListings = new Map([
      [
        '77',
        {
          listingId: '77',
          apartmentId: '50',
          landlordId: '10',
          roomNumber: null,
          title: 'Sunny Apartment',
          rentalMode: 'whole' as const,
          rent: 12000,
          deposit: 12000,
          paymentFrequency: 'monthly' as const,
          listingStatus: 'published' as const,
          city: 'Cairo',
          neighborhood: 'Maadi',
        },
      ],
    ]);
    listingsServiceMock.searchPublicListingsForFacade.mockResolvedValue(
      searchPage,
    );
    listingsServiceMock.getPublicListingsByIdsForFacade.mockResolvedValue(
      proposalListings,
    );

    const searchInput = { city: 'Cairo', limit: 20 };
    await expect(
      facade.searchPublicListingsKeyset(searchInput),
    ).resolves.toEqual(searchPage);
    expect(
      listingsServiceMock.searchPublicListingsForFacade,
    ).toHaveBeenCalledWith(searchInput);

    await expect(facade.getPublicListingsByIds(['77'])).resolves.toEqual(
      proposalListings,
    );
    expect(
      listingsServiceMock.getPublicListingsByIdsForFacade,
    ).toHaveBeenCalledWith(['77']);

    const rentalListing = {
      listingId: '77',
      apartmentId: '50',
      landlordId: '10',
      roomNumber: null,
      rentalMode: 'whole' as const,
      title: 'Sunny Apartment',
      rent: 12000,
      deposit: 12000,
      paymentFrequency: 'monthly' as const,
      rules: 'No smoking',
      listingStatus: 'published' as const,
      city: 'Cairo',
      neighborhood: 'Maadi',
    };
    listingsServiceMock.getListingForRentalForFacade.mockResolvedValue(
      rentalListing,
    );
    await expect(facade.getListingForRental('77')).resolves.toEqual(
      rentalListing,
    );
    expect(
      listingsServiceMock.getListingForRentalForFacade,
    ).toHaveBeenCalledWith('77');
  });

  it('delegates apartment existence verification to InventoryService', async () => {
    const { facade, inventoryServiceMock } = createSut();

    inventoryServiceMock.verifyApartmentExistsForFacade
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);

    await expect(facade.verifyApartmentExists('50')).resolves.toBe(true);
    expect(
      inventoryServiceMock.verifyApartmentExistsForFacade,
    ).toHaveBeenCalledWith('50');

    await expect(facade.verifyApartmentExists('999')).resolves.toBe(false);
    expect(
      inventoryServiceMock.verifyApartmentExistsForFacade,
    ).toHaveBeenCalledWith('999');
  });
});
