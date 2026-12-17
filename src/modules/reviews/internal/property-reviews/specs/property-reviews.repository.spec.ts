import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../../../../../generated/prisma/client.js';
import type { PrismaService } from '../../../../../platform/database/prisma.service.js';
import {
  PROPERTY_REVIEW_SELECT,
  PropertyReviewsRepository,
} from '../property-reviews.repository.js';

describe('PropertyReviewsRepository', () => {
  const ts = new Date('2026-12-17T10:00:00.000Z');

  it('creates, finds, updates, aggregates, and deletes property reviews with explicit select', async () => {
    const create = vi.fn().mockResolvedValue({ review_id: 55n });
    const findUnique = vi.fn().mockResolvedValue({ review_id: 55n });
    const update = vi.fn().mockResolvedValue({ review_id: 55n });
    const del = vi.fn().mockResolvedValue({ review_id: 55n });
    const aggregate = vi.fn().mockResolvedValue({
      _count: { _all: 2 },
      _avg: {
        rating: new Prisma.Decimal('4.375'),
        condition_rating: 4.5,
        accuracy_rating: 4.25,
        cleanliness_rating: 5,
        noise_rating: 3.75,
      },
    });

    const repo = new PropertyReviewsRepository({
      property_reviews: {
        create,
        findUnique,
        update,
        delete: del,
        aggregate,
      },
    } as unknown as PrismaService);

    await repo.createPropertyReview({
      contractId: 101n,
      rating: 4.5,
      conditionRating: 5,
      accuracyRating: 4,
      cleanlinessRating: 5,
      noiseRating: 4,
      comment: 'Quiet flat',
    });

    expect(create).toHaveBeenCalledWith({
      data: {
        contract_id: 101n,
        rating: 4.5,
        condition_rating: 5,
        accuracy_rating: 4,
        cleanliness_rating: 5,
        noise_rating: 4,
        comment: 'Quiet flat',
      },
      select: PROPERTY_REVIEW_SELECT,
    });

    await repo.findPropertyReviewById(55n);
    expect(findUnique).toHaveBeenCalledWith({
      where: { review_id: 55n },
      select: PROPERTY_REVIEW_SELECT,
    });

    await repo.updatePropertyReview({
      reviewId: 55n,
      comment: null,
      conditionRating: 4,
      rating: 4.3,
    });
    expect(update).toHaveBeenCalledWith({
      where: { review_id: 55n },
      data: {
        comment: null,
        condition_rating: 4,
        rating: 4.3,
      },
      select: PROPERTY_REVIEW_SELECT,
    });

    const summary = await repo.getApartmentRatingSummary(15n);
    expect(aggregate).toHaveBeenCalledWith({
      where: {
        contracts: {
          rental_applications: {
            listings: {
              apartment_id: 15n,
            },
          },
        },
      },
      _count: { _all: true },
      _avg: {
        rating: true,
        condition_rating: true,
        accuracy_rating: true,
        cleanliness_rating: true,
        noise_rating: true,
      },
    });
    expect(summary).toEqual({
      average_rating: 4.38,
      review_count: 2,
      averages: {
        condition: 4.5,
        accuracy: 4.25,
        cleanliness: 5,
        noise: 3.75,
      },
    });

    await repo.deletePropertyReview(55n);
    expect(del).toHaveBeenCalledWith({ where: { review_id: 55n } });
  });

  it('runs apartment, my, and moderation keyset queries with proper ordering, cursor, and omitted empty where', async () => {
    const cursorDate = new Date('2026-12-16T10:00:00.000Z');
    const findMany = vi
      .fn()
      .mockResolvedValueOnce([
        { review_id: 20n, created_at: ts },
        { review_id: 19n, created_at: cursorDate },
      ])
      .mockResolvedValueOnce([{ review_id: 20n, created_at: ts }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const repo = new PropertyReviewsRepository({
      property_reviews: { findMany },
    } as unknown as PrismaService);

    const aptPage = await repo.findApartmentPropertyReviewsKeyset({
      apartmentId: 15n,
      cursor: { afterCreatedAt: cursorDate, afterReviewId: 25n },
      limit: 1,
    });

    expect(findMany).toHaveBeenNthCalledWith(1, {
      where: {
        AND: [
          {
            contracts: {
              rental_applications: {
                listings: { apartment_id: 15n },
              },
            },
          },
          {
            OR: [
              { created_at: { lt: cursorDate } },
              { created_at: cursorDate, review_id: { lt: 25n } },
            ],
          },
        ],
      },
      orderBy: [{ created_at: 'desc' }, { review_id: 'desc' }],
      take: 2,
      select: PROPERTY_REVIEW_SELECT,
    });
    expect(aptPage.items).toHaveLength(1);
    expect(aptPage.nextCursor).toEqual({
      afterCreatedAt: ts,
      afterReviewId: 20n,
    });

    await repo.findMyPropertyReviewsKeyset({
      reviewerUserId: 42n,
      apartmentId: 15n,
      limit: 10,
    });
    expect(findMany).toHaveBeenNthCalledWith(2, {
      where: {
        AND: [
          {
            contracts: {
              rental_applications: { user_id: 42n },
            },
          },
          {
            contracts: {
              rental_applications: { listings: { apartment_id: 15n } },
            },
          },
        ],
      },
      orderBy: [{ created_at: 'desc' }, { review_id: 'desc' }],
      take: 11,
      select: PROPERTY_REVIEW_SELECT,
    });

    await repo.findModerationPropertyReviewsKeyset({ limit: 20 });
    expect(findMany).toHaveBeenNthCalledWith(3, {
      orderBy: [{ created_at: 'desc' }, { review_id: 'desc' }],
      take: 21,
      select: PROPERTY_REVIEW_SELECT,
    });

    await repo.findModerationPropertyReviewsKeyset({
      apartmentId: 15n,
      reviewerUserId: 42n,
      contractId: 101n,
      minRating: 3,
      maxRating: 4.5,
      limit: 20,
    });
    expect(findMany).toHaveBeenNthCalledWith(4, {
      where: {
        AND: [
          {
            contracts: {
              rental_applications: { listings: { apartment_id: 15n } },
            },
          },
          {
            contracts: {
              rental_applications: { user_id: 42n },
            },
          },
          { contract_id: 101n },
          { rating: { gte: 3, lte: 4.5 } },
        ],
      },
      orderBy: [{ created_at: 'desc' }, { review_id: 'desc' }],
      take: 21,
      select: PROPERTY_REVIEW_SELECT,
    });
  });

  it('maps UNIQUE, FOREIGN_KEY, CHECK, and NOT_FOUND Prisma errors to DomainErrors', async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce({
        code: 'P2002',
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23505',
              constraint: 'uq_property_reviews_contract',
            },
          },
        },
      })
      .mockRejectedValueOnce({
        code: 'P2003',
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23503',
              constraint: 'fk_property_reviews_contract',
            },
          },
        },
      })
      .mockRejectedValueOnce({
        code: 'P2000',
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23514',
              constraint: 'chk_property_reviews_condition',
            },
          },
        },
      });
    const update = vi.fn().mockRejectedValueOnce({ code: 'P2025' });

    const repo = new PropertyReviewsRepository({
      property_reviews: { create, update },
    } as unknown as PrismaService);

    await expect(
      repo.createPropertyReview({
        contractId: 101n,
        rating: 4.5,
        conditionRating: 5,
        accuracyRating: 4,
        cleanlinessRating: 5,
        noiseRating: 4,
      }),
    ).rejects.toMatchObject({
      code: 'PROPERTY_REVIEW_ALREADY_EXISTS',
      category: 'CONFLICT',
    });

    await expect(
      repo.createPropertyReview({
        contractId: 999n,
        rating: 4.5,
        conditionRating: 5,
        accuracyRating: 4,
        cleanlinessRating: 5,
        noiseRating: 4,
      }),
    ).rejects.toMatchObject({
      code: 'CONTRACT_NOT_FOUND',
      category: 'NOT_FOUND',
    });

    await expect(
      repo.createPropertyReview({
        contractId: 101n,
        rating: 4.5,
        conditionRating: 6,
        accuracyRating: 4,
        cleanlinessRating: 5,
        noiseRating: 4,
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_CONDITION_RATING',
      category: 'VALIDATION',
    });

    await expect(
      repo.updatePropertyReview({ reviewId: 999n, comment: 'Nope' }),
    ).rejects.toMatchObject({
      code: 'PROPERTY_REVIEW_NOT_FOUND',
      category: 'NOT_FOUND',
    });
  });
});
