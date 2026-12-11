import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type {
  CreateListingDto,
  ListApartmentListingsQueryDto,
  ListModerationListingsQueryDto,
  ListMyListingsQueryDto,
  ListPublicListingsQueryDto,
  UpdateListingDto,
  UpdateListingStatusDto,
} from '../dto/listings.dto.js';
import { ListingsController } from '../listings.controller.js';
import type { ListingsService } from '../listings.service.js';

const LANDLORD: AuthenticatedUser = {
  userId: '10',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'landlord',
  roles: ['landlord'],
};

const MODERATOR: AuthenticatedUser = {
  userId: '2',
  sessionId: '22222222-2222-4222-8222-222222222222',
  roleType: 'moderator',
  roles: ['moderator'],
};

function createSut() {
  const serviceMock = {
    createListing: vi.fn(),
    listMyListings: vi.fn(),
    updateListing: vi.fn(),
    updateListingStatus: vi.fn(),
    deleteListing: vi.fn(),
    listPublicListings: vi.fn(),
    listApartmentListings: vi.fn(),
    getPublicListingById: vi.fn(),
    listModerationListings: vi.fn(),
  };

  return {
    controller: new ListingsController(
      serviceMock as unknown as ListingsService,
    ),
    serviceMock,
  };
}

describe('ListingsController', () => {
  it('delegates landlord management and mutation endpoints', async () => {
    const { controller, serviceMock } = createSut();
    const createDto = {
      apartment_id: '50',
      rental_mode: 'whole',
    } as CreateListingDto;
    const myQuery = { limit: 25 } as ListMyListingsQueryDto;
    const updateDto = { rent: 5500 } as UpdateListingDto;
    const statusDto = { listing_status: 'paused' } as UpdateListingStatusDto;

    await controller.createListing(LANDLORD, createDto);
    await controller.listMyListings(LANDLORD, myQuery);
    await controller.updateListing(LANDLORD, { listingId: '77' }, updateDto);
    await controller.updateListingStatus(
      MODERATOR,
      { listingId: '77' },
      statusDto,
    );
    await controller.deleteListing(LANDLORD, { listingId: '77' });

    expect(serviceMock.createListing).toHaveBeenCalledWith(LANDLORD, createDto);
    expect(serviceMock.listMyListings).toHaveBeenCalledWith(LANDLORD, myQuery);
    expect(serviceMock.updateListing).toHaveBeenCalledWith(
      LANDLORD,
      '77',
      updateDto,
    );
    expect(serviceMock.updateListingStatus).toHaveBeenCalledWith(
      MODERATOR,
      '77',
      statusDto,
    );
    expect(serviceMock.deleteListing).toHaveBeenCalledWith(LANDLORD, '77');
  });

  it('delegates public catalog, apartment listings, detail, and moderation reads', async () => {
    const { controller, serviceMock } = createSut();
    const publicQuery = {
      city: 'Cairo',
      limit: 25,
    } as ListPublicListingsQueryDto;
    const aptQuery = { limit: 10 } as ListApartmentListingsQueryDto;
    const modQuery = {
      listing_status: 'paused',
      limit: 25,
    } as ListModerationListingsQueryDto;

    await controller.listPublicListings(publicQuery);
    await controller.listApartmentListings({ apartmentId: '50' }, aptQuery);
    await controller.getPublicListingById({ listingId: '77' });
    await controller.listModerationListings(MODERATOR, modQuery);

    expect(serviceMock.listPublicListings).toHaveBeenCalledWith(publicQuery);
    expect(serviceMock.listApartmentListings).toHaveBeenCalledWith(
      '50',
      aptQuery,
    );
    expect(serviceMock.getPublicListingById).toHaveBeenCalledWith('77');
    expect(serviceMock.listModerationListings).toHaveBeenCalledWith(
      MODERATOR,
      modQuery,
    );
  });
});
