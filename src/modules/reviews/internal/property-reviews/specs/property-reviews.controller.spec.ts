import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type {
  CreatePropertyReviewDto,
  ListApartmentPropertyReviewsQueryDto,
  ListModerationPropertyReviewsQueryDto,
  ListMyPropertyReviewsQueryDto,
  UpdatePropertyReviewDto,
} from '../dto/property-reviews.dto.js';
import { PropertyReviewsController } from '../property-reviews.controller.js';
import type { PropertyReviewsService } from '../property-reviews.service.js';

const STANDARD_USER: AuthenticatedUser = {
  userId: '42',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'standard',
  roles: ['standard'],
};

const MODERATOR_USER: AuthenticatedUser = {
  userId: '7',
  sessionId: '22222222-2222-4222-8222-222222222222',
  roleType: 'moderator',
  roles: ['moderator'],
};

describe('PropertyReviewsController', () => {
  it('delegates all 8 property-review endpoints to PropertyReviewsService', async () => {
    const serviceMock = {
      createPropertyReview: vi.fn(),
      listMyPropertyReviews: vi.fn(),
      getApartmentRatingSummary: vi.fn(),
      listApartmentPropertyReviews: vi.fn(),
      listModerationPropertyReviews: vi.fn(),
      getPropertyReviewById: vi.fn(),
      updatePropertyReview: vi.fn(),
      deletePropertyReview: vi.fn(),
    };
    const controller = new PropertyReviewsController(
      serviceMock as unknown as PropertyReviewsService,
    );

    const createDto = {
      contract_id: '101',
      condition_rating: 5,
      accuracy_rating: 4,
      cleanliness_rating: 5,
      noise_rating: 4,
      comment: 'Quiet and clean',
    } as CreatePropertyReviewDto;
    const myQuery = {
      apartment_id: '10',
      limit: 20,
    } as ListMyPropertyReviewsQueryDto;
    const apartmentQuery = {
      limit: 20,
    } as ListApartmentPropertyReviewsQueryDto;
    const moderationQuery = {
      min_rating: 3,
      limit: 20,
    } as ListModerationPropertyReviewsQueryDto;
    const updateDto = { comment: null } as UpdatePropertyReviewDto;

    await controller.createPropertyReview(STANDARD_USER, createDto);
    await controller.listMyPropertyReviews(STANDARD_USER, myQuery);
    await controller.getApartmentRatingSummary({ apartmentId: '10' });
    await controller.listApartmentPropertyReviews(
      { apartmentId: '10' },
      apartmentQuery,
    );
    await controller.listModerationPropertyReviews(
      MODERATOR_USER,
      moderationQuery,
    );
    await controller.getPropertyReviewById({ reviewId: '55' });
    await controller.updatePropertyReview(
      STANDARD_USER,
      { reviewId: '55' },
      updateDto,
    );
    await controller.deletePropertyReview(STANDARD_USER, { reviewId: '55' });

    expect(serviceMock.createPropertyReview).toHaveBeenCalledWith(
      STANDARD_USER,
      createDto,
    );
    expect(serviceMock.listMyPropertyReviews).toHaveBeenCalledWith(
      STANDARD_USER,
      myQuery,
    );
    expect(serviceMock.getApartmentRatingSummary).toHaveBeenCalledWith('10');
    expect(serviceMock.listApartmentPropertyReviews).toHaveBeenCalledWith(
      '10',
      apartmentQuery,
    );
    expect(serviceMock.listModerationPropertyReviews).toHaveBeenCalledWith(
      MODERATOR_USER,
      moderationQuery,
    );
    expect(serviceMock.getPropertyReviewById).toHaveBeenCalledWith('55');
    expect(serviceMock.updatePropertyReview).toHaveBeenCalledWith(
      STANDARD_USER,
      '55',
      updateDto,
    );
    expect(serviceMock.deletePropertyReview).toHaveBeenCalledWith(
      STANDARD_USER,
      '55',
    );
  });
});
