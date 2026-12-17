import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '../../../../../generated/prisma/client.js';
import type { PrismaService } from '../../../../../platform/database/prisma.service.js';
import { PeopleReviewsRepository } from '../people-reviews.repository.js';

describe('PeopleReviewsRepository', () => {
  const ts = new Date('2026-12-17T00:00:00.000Z');

  it('creates, finds, updates, deletes, and aggregates person reviews with explicit select', async () => {
    const create = vi.fn().mockResolvedValue({ review_id: 1n });
    const findUnique = vi.fn().mockResolvedValue({ review_id: 1n });
    const update = vi.fn().mockResolvedValue({ review_id: 1n });
    const del = vi.fn().mockResolvedValue({ review_id: 1n });
    const aggregate = vi.fn().mockResolvedValue({
      _count: { review_id: 2 },
      _avg: {
        rating: new Prisma.Decimal('4.50'),
        communication_rating: 4.5,
        respect_rating: 4.5,
        cleanliness_rating: 4,
        rules_adherence_rating: 5,
      },
    });

    const repo = new PeopleReviewsRepository({
      person_reviews: {
        create,
        findUnique,
        update,
        delete: del,
        aggregate,
      },
    } as unknown as PrismaService);

    await repo.createPersonReview({
      reviewedUserId: 25n,
      contractId: 10n,
      rating: 4.5,
      communicationRating: 5,
      respectRating: 4,
      cleanlinessRating: 4,
      rulesAdherenceRating: 5,
      comment: 'Great roommate',
    });

    expect(create).toHaveBeenCalledWith({
      data: {
        reviewed_user_id: 25n,
        contract_id: 10n,
        rating: 4.5,
        communication_rating: 5,
        respect_rating: 4,
        cleanliness_rating: 4,
        rules_adherence_rating: 5,
        comment: 'Great roommate',
      },
      select: expect.objectContaining({
        review_id: true,
        reviewed_user_id: true,
        contract_id: true,
        contracts: {
          select: {
            rental_applications: {
              select: {
                user_id: true,
                listings: {
                  select: {
                    apartment_id: true,
                  },
                },
              },
            },
          },
        },
      }),
    });

    await repo.findPersonReviewById(1n);
    expect(findUnique).toHaveBeenCalledWith({
      where: { review_id: 1n },
      select: expect.objectContaining({ review_id: true }),
    });

    await repo.updatePersonReview({
      reviewId: 1n,
      rating: 4.8,
      comment: null,
      respectRating: 5,
    });
    expect(update).toHaveBeenCalledWith({
      where: { review_id: 1n },
      data: {
        rating: 4.8,
        comment: null,
        respect_rating: 5,
      },
      select: expect.objectContaining({ review_id: true }),
    });

    await repo.deletePersonReview(1n);
    expect(del).toHaveBeenCalledWith({ where: { review_id: 1n } });

    const summary = await repo.getUserRatingSummary(25n);
    expect(aggregate).toHaveBeenCalledWith({
      where: { reviewed_user_id: 25n },
      _count: { review_id: true },
      _avg: {
        rating: true,
        communication_rating: true,
        respect_rating: true,
        cleanliness_rating: true,
        rules_adherence_rating: true,
      },
    });
    expect(summary).toEqual({
      user_id: 25n,
      average_rating: new Prisma.Decimal('4.50'),
      review_count: 2,
      communication: 4.5,
      respect: 4.5,
      cleanliness: 4,
      rules_adherence: 5,
    });
  });

  it('queries user, my, and moderation feeds with keyset pagination and filters', async () => {
    const cursorDate = new Date('2026-12-16T00:00:00.000Z');
    const findMany = vi
      .fn()
      .mockResolvedValueOnce([
        { review_id: 20n, created_at: ts },
        { review_id: 19n, created_at: cursorDate },
      ])
      .mockResolvedValueOnce([{ review_id: 20n, created_at: ts }])
      .mockResolvedValueOnce([]);

    const repo = new PeopleReviewsRepository({
      person_reviews: { findMany },
    } as unknown as PrismaService);

    const userPage = await repo.findUserPersonReviewsKeyset({
      reviewedUserId: 25n,
      cursor: { afterCreatedAt: cursorDate, afterReviewId: 30n },
      limit: 1,
    });

    expect(findMany).toHaveBeenNthCalledWith(1, {
      where: {
        AND: [
          { reviewed_user_id: 25n },
          {
            OR: [
              { created_at: { lt: cursorDate } },
              { created_at: cursorDate, review_id: { lt: 30n } },
            ],
          },
        ],
      },
      orderBy: [{ created_at: 'desc' }, { review_id: 'desc' }],
      take: 2,
      select: expect.objectContaining({ review_id: true }),
    });
    expect(userPage.items).toHaveLength(1);
    expect(userPage.nextCursor).toEqual({
      afterCreatedAt: ts,
      afterReviewId: 20n,
    });

    await repo.findMyPersonReviewsKeyset({
      authorUserId: 42n,
      reviewedUserId: 25n,
      limit: 20,
    });
    expect(findMany).toHaveBeenNthCalledWith(2, {
      where: {
        AND: [
          { contracts: { rental_applications: { user_id: 42n } } },
          { reviewed_user_id: 25n },
        ],
      },
      orderBy: [{ created_at: 'desc' }, { review_id: 'desc' }],
      take: 21,
      select: expect.objectContaining({ review_id: true }),
    });

    await repo.findModerationPersonReviewsKeyset({
      reviewedUserId: 25n,
      reviewerUserId: 42n,
      contractId: 10n,
      minRating: 2,
      maxRating: 4.5,
      limit: 20,
    });
    expect(findMany).toHaveBeenNthCalledWith(3, {
      where: {
        AND: [
          { reviewed_user_id: 25n },
          { contracts: { rental_applications: { user_id: 42n } } },
          { contract_id: 10n },
          { rating: { gte: 2, lte: 4.5 } },
        ],
      },
      orderBy: [{ created_at: 'desc' }, { review_id: 'desc' }],
      take: 21,
      select: expect.objectContaining({ review_id: true }),
    });
  });

  it('omits where clause in moderation query when no filters are supplied', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const repo = new PeopleReviewsRepository({
      person_reviews: { findMany },
    } as unknown as PrismaService);

    await repo.findModerationPersonReviewsKeyset({ limit: 20 });

    expect(findMany).toHaveBeenCalledWith({
      orderBy: [{ created_at: 'desc' }, { review_id: 'desc' }],
      take: 21,
      select: expect.objectContaining({ review_id: true }),
    });
  });

  it('maps UNIQUE, FOREIGN_KEY, CHECK, and NOT_FOUND errors to DomainErrors', async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce({
        code: 'P2002',
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23505',
              constraint: 'uq_person_reviews_target_contract',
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
              constraint: 'fk_person_reviews_target',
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
              constraint: 'fk_person_reviews_contract',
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
              constraint: 'chk_person_reviews_communication',
            },
          },
        },
      });
    const del = vi.fn().mockRejectedValueOnce({ code: 'P2025' });

    const repo = new PeopleReviewsRepository({
      person_reviews: { create, delete: del },
    } as unknown as PrismaService);

    const baseInput = {
      reviewedUserId: 25n,
      contractId: 10n,
      rating: 4.5,
      communicationRating: 5,
      respectRating: 4,
      cleanlinessRating: 4,
      rulesAdherenceRating: 5,
    };

    await expect(repo.createPersonReview(baseInput)).rejects.toMatchObject({
      code: 'PERSON_REVIEW_ALREADY_EXISTS',
      category: 'CONFLICT',
    });

    await expect(repo.createPersonReview(baseInput)).rejects.toMatchObject({
      code: 'USER_NOT_FOUND',
      category: 'NOT_FOUND',
    });

    await expect(repo.createPersonReview(baseInput)).rejects.toMatchObject({
      code: 'CONTRACT_NOT_FOUND',
      category: 'NOT_FOUND',
    });

    await expect(repo.createPersonReview(baseInput)).rejects.toMatchObject({
      code: 'INVALID_REVIEW_RATING',
      category: 'VALIDATION',
    });

    await expect(repo.deletePersonReview(999n)).rejects.toMatchObject({
      code: 'PERSON_REVIEW_NOT_FOUND',
      category: 'NOT_FOUND',
    });
  });
});
