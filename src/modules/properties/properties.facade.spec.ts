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
    };
    const inventoryServiceMock = {
      verifyLandlordOwnsApartmentForFacade: vi.fn(),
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
  });
});
