import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type {
  CreatePersonReviewDto,
  ListModerationPersonReviewsQueryDto,
  ListMyPersonReviewsQueryDto,
  ListUserPersonReviewsQueryDto,
  UpdatePersonReviewDto,
} from '../dto/people-reviews.dto.js';
import { PeopleReviewsController } from '../people-reviews.controller.js';
import type { PeopleReviewsService } from '../people-reviews.service.js';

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

describe('PeopleReviewsController', () => {
  it('delegates all 8 people-reviews endpoints to PeopleReviewsService', async () => {
    const serviceMock = {
      createPersonReview: vi.fn().mockResolvedValue({ review_id: '1' }),
      listMyPersonReviews: vi.fn().mockResolvedValue({ items: [] }),
      getUserRatingSummary: vi.fn().mockResolvedValue({ user_id: '25' }),
      listUserPersonReviews: vi.fn().mockResolvedValue({ items: [] }),
      listModerationPersonReviews: vi.fn().mockResolvedValue({ items: [] }),
      getPersonReviewById: vi.fn().mockResolvedValue({ review_id: '1' }),
      updatePersonReview: vi.fn().mockResolvedValue({ review_id: '1' }),
      deletePersonReview: vi.fn().mockResolvedValue(undefined),
    };
    const controller = new PeopleReviewsController(
      serviceMock as unknown as PeopleReviewsService,
    );

    const createDto = {
      contract_id: '10',
      reviewed_user_id: '25',
      communication_rating: 5,
      respect_rating: 4,
      cleanliness_rating: 4,
      rules_adherence_rating: 5,
    } as CreatePersonReviewDto;
    const myQuery = { limit: 20 } as ListMyPersonReviewsQueryDto;
    const userQuery = { limit: 10 } as ListUserPersonReviewsQueryDto;
    const modQuery = {
      min_rating: 1,
      max_rating: 5,
      limit: 20,
    } as ListModerationPersonReviewsQueryDto;
    const updateDto = { respect_rating: 5 } as UpdatePersonReviewDto;

    await expect(
      controller.createPersonReview(STANDARD_USER, createDto),
    ).resolves.toEqual({ review_id: '1' });
    await controller.listMyPersonReviews(STANDARD_USER, myQuery);
    await controller.getUserRatingSummary({ userId: '25' });
    await controller.listUserPersonReviews({ userId: '25' }, userQuery);
    await controller.listModerationPersonReviews(MODERATOR_USER, modQuery);
    await controller.getPersonReviewById({ reviewId: '1' });
    await controller.updatePersonReview(
      STANDARD_USER,
      { reviewId: '1' },
      updateDto,
    );
    await controller.deletePersonReview(MODERATOR_USER, { reviewId: '1' });

    expect(serviceMock.createPersonReview).toHaveBeenCalledWith(
      STANDARD_USER,
      createDto,
    );
    expect(serviceMock.listMyPersonReviews).toHaveBeenCalledWith(
      STANDARD_USER,
      myQuery,
    );
    expect(serviceMock.getUserRatingSummary).toHaveBeenCalledWith('25');
    expect(serviceMock.listUserPersonReviews).toHaveBeenCalledWith(
      '25',
      userQuery,
    );
    expect(serviceMock.listModerationPersonReviews).toHaveBeenCalledWith(
      MODERATOR_USER,
      modQuery,
    );
    expect(serviceMock.getPersonReviewById).toHaveBeenCalledWith('1');
    expect(serviceMock.updatePersonReview).toHaveBeenCalledWith(
      STANDARD_USER,
      '1',
      updateDto,
    );
    expect(serviceMock.deletePersonReview).toHaveBeenCalledWith(
      MODERATOR_USER,
      '1',
    );
  });
});
