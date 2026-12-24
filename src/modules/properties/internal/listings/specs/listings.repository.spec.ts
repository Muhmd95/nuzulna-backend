import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../../../platform/database/prisma.service.js';
import { ListingsRepository } from '../listings.repository.js';

describe('ListingsRepository', () => {
  const ts = new Date('2026-12-01T10:00:00.000Z');

  it('checks passed verification via apartment_verifications joined to verification_requests', async () => {
    const findFirst = vi.fn().mockResolvedValue({ request_id: 5n });
    const repo = new ListingsRepository({
      apartment_verifications: { findFirst },
    } as unknown as PrismaService);

    await expect(repo.hasPassedVerification(50n)).resolves.toBe(true);
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        result: 'passed',
        verification_requests: {
          apartment_id: 50n,
        },
      },
      select: { request_id: true },
    });
  });

  it('loads ownership, verification status, and room existence in findCreateListingPrecheck', async () => {
    const precheckRow = {
      id: 50n,
      landlord_id: 10n,
      has_passed_verification: true,
      room_exists: true,
    };
    const $queryRaw = vi
      .fn()
      .mockResolvedValueOnce([precheckRow])
      .mockResolvedValueOnce([]);
    const repo = new ListingsRepository({
      $queryRaw,
    } as unknown as PrismaService);

    await expect(repo.findCreateListingPrecheck(50n, 2)).resolves.toEqual(
      precheckRow,
    );
    expect($queryRaw).toHaveBeenCalledTimes(1);

    await expect(repo.findCreateListingPrecheck(999n)).resolves.toBeNull();
    expect($queryRaw).toHaveBeenCalledTimes(2);
  });

  it('maps unique partial index conflicts and FK errors in mapListingsPersistenceError', async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce({
        code: 'P2002',
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23505',
              constraint: 'uq_listings_active_whole',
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
              constraint: 'fk_listings_room',
            },
          },
        },
      });

    const del = vi.fn().mockRejectedValueOnce({
      code: 'P2003',
      meta: {
        driverAdapterError: {
          cause: {
            originalCode: '23503',
            constraint: 'fk_contracts_rental_application',
          },
        },
      },
    });

    const repo = new ListingsRepository({
      listings: { create, delete: del },
    } as unknown as PrismaService);

    await expect(
      repo.createListing({
        apartmentId: 50n,
        title: 'Test',
        rentalMode: 'whole',
        description: 'Desc',
        rent: 5000,
        deposit: 5000,
        paymentFrequency: 'monthly',
        publishedAt: ts,
      }),
    ).rejects.toMatchObject({
      code: 'LISTING_ALREADY_EXISTS',
      category: 'CONFLICT',
    });

    await expect(
      repo.createListing({
        apartmentId: 50n,
        roomNumber: 9,
        title: 'Test Room',
        rentalMode: 'rooms',
        description: 'Desc',
        rent: 2500,
        deposit: 2500,
        paymentFrequency: 'monthly',
        publishedAt: ts,
      }),
    ).rejects.toMatchObject({
      code: 'ROOM_NOT_FOUND',
      category: 'UNPROCESSABLE',
    });

    await expect(repo.deleteListing(77n)).rejects.toMatchObject({
      code: 'LISTING_HAS_CONTRACTS',
      category: 'CONFLICT',
    });
  });

  it('paginates public listings by (published_at DESC, id DESC) and computes nextCursor', async () => {
    const findMany = vi.fn().mockResolvedValue([
      {
        id: 20n,
        published_at: new Date('2026-12-02T10:00:00.000Z'),
        created_at: ts,
      },
      {
        id: 19n,
        published_at: new Date('2026-12-01T10:00:00.000Z'),
        created_at: ts,
      },
    ]);

    const repo = new ListingsRepository({
      listings: { findMany },
    } as unknown as PrismaService);

    const page = await repo.findPublicListingsKeyset({
      city: 'Cairo',
      furnished: true,
      limit: 1,
      cursor: {
        afterPublishedAt: new Date('2026-12-03T10:00:00.000Z'),
        afterId: 50n,
      },
    });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ published_at: 'desc' }, { id: 'desc' }],
        take: 2,
      }),
    );
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toEqual({
      afterPublishedAt: new Date('2026-12-02T10:00:00.000Z'),
      afterId: 20n,
    });
  });

  it('queries published-only listing detail and created_at keyset pagination', async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    const findMany = vi.fn().mockResolvedValue([
      { id: 30n, created_at: new Date('2026-12-02T10:00:00.000Z') },
      { id: 29n, created_at: ts },
    ]);

    const repo = new ListingsRepository({
      listings: { findFirst, findMany },
    } as unknown as PrismaService);

    await repo.findPublishedListingDetailById(77n);
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 77n, listing_status: 'published' },
      }),
    );

    const page = await repo.findMyListingsKeyset({
      landlordId: 10n,
      limit: 1,
    });
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toEqual({
      afterCreatedAt: new Date('2026-12-02T10:00:00.000Z'),
      afterId: 30n,
    });
  });

  it('filters public search by amenities, room features, and query text, and batch-loads facade listings', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const repo = new ListingsRepository({
      listings: { findMany },
    } as unknown as PrismaService);

    await repo.findPublicListingsKeyset({
      amenityIds: [1n, 2n],
      hasPrivateBathroom: true,
      minBedrooms: 2,
      minBathrooms: 1,
      query: 'Maadi',
      limit: 10,
    });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: expect.arrayContaining([
            { listing_status: 'published' },
            { published_at: { not: null } },
            { apartments: { is: { bedroom_count: { gte: 2 } } } },
            { apartments: { is: { bathroom_count: { gte: 1 } } } },
            {
              apartments: {
                is: { apartment_amenities: { some: { amenity_id: 1n } } },
              },
            },
            {
              apartments: {
                is: { apartment_amenities: { some: { amenity_id: 2n } } },
              },
            },
            {
              rental_mode: 'rooms',
              rooms: { is: { has_private_bathroom: true } },
            },
          ]),
        },
      }),
    );

    findMany.mockClear();
    await expect(repo.findFacadeListingsByIds([])).resolves.toEqual([]);
    expect(findMany).not.toHaveBeenCalled();

    await repo.findFacadeListingsByIds([77n]);
    expect(findMany).toHaveBeenCalledWith({
      where: { id: { in: [77n] } },
      select: expect.objectContaining({
        title: true,
        apartments: {
          select: { landlord_id: true, city: true, neighborhood: true },
        },
      }),
    });
  });

  it('filters and sorts public listings by rating with NULLS LAST and keyset cursor', async () => {
    const findMany = vi.fn();
    const repo = new ListingsRepository({
      listings: { findMany },
    } as unknown as PrismaService);

    findMany.mockResolvedValueOnce([
      {
        id: 20n,
        published_at: new Date('2026-12-02T10:00:00.000Z'),
        apartments: { rating: 4.8 },
      },
      {
        id: 19n,
        published_at: new Date('2026-12-01T10:00:00.000Z'),
        apartments: { rating: null },
      },
    ]);

    const firstPage = await repo.findPublicListingsKeyset({
      minRating: 0,
      maxRating: 5,
      sortBy: 'rating',
      sortDir: 'desc',
      limit: 1,
    });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: expect.arrayContaining([
            { apartments: { is: { rating: { gte: 0, lte: 5 } } } },
          ]),
        },
        orderBy: [
          { apartments: { rating: { sort: 'desc', nulls: 'last' } } },
          { published_at: 'desc' },
          { id: 'desc' },
        ],
        take: 2,
      }),
    );
    expect(firstPage.nextCursor).toEqual({
      afterPublishedAt: new Date('2026-12-02T10:00:00.000Z'),
      afterId: 20n,
      afterRating: 4.8,
    });

    findMany.mockResolvedValueOnce([]);
    await repo.findPublicListingsKeyset({
      sortBy: 'rating',
      sortDir: 'asc',
      cursor: {
        afterPublishedAt: new Date('2026-12-02T10:00:00.000Z'),
        afterId: 20n,
        afterRating: 0,
      },
      limit: 10,
    });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          AND: expect.arrayContaining([
            {
              OR: [
                { apartments: { is: { rating: null } } },
                { apartments: { is: { rating: { gt: 0 } } } },
                {
                  apartments: { is: { rating: 0 } },
                  published_at: {
                    lt: new Date('2026-12-02T10:00:00.000Z'),
                  },
                },
                {
                  apartments: { is: { rating: 0 } },
                  published_at: new Date('2026-12-02T10:00:00.000Z'),
                  id: { lt: 20n },
                },
              ],
            },
          ]),
        },
        orderBy: [
          { apartments: { rating: { sort: 'asc', nulls: 'last' } } },
          { published_at: 'desc' },
          { id: 'desc' },
        ],
      }),
    );

    findMany.mockResolvedValueOnce([]);
    await repo.findPublicListingsKeyset({
      sortBy: 'rating',
      sortDir: 'desc',
      cursor: {
        afterPublishedAt: new Date('2026-12-01T10:00:00.000Z'),
        afterId: 19n,
        afterRating: null,
      },
      limit: 10,
    });
    expect(findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          AND: expect.arrayContaining([
            {
              AND: [
                { apartments: { is: { rating: null } } },
                {
                  OR: [
                    {
                      published_at: {
                        lt: new Date('2026-12-01T10:00:00.000Z'),
                      },
                    },
                    {
                      published_at: new Date('2026-12-01T10:00:00.000Z'),
                      id: { lt: 19n },
                    },
                  ],
                },
              ],
            },
          ]),
        },
      }),
    );

    await expect(
      repo.findPublicListingsKeyset({
        sortBy: 'rating',
        cursor: {
          afterPublishedAt: new Date('2026-12-01T10:00:00.000Z'),
          afterId: 19n,
        },
        limit: 10,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_CURSOR', category: 'VALIDATION' });
  });
});
