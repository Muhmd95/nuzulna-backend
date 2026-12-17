import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../../../platform/database/prisma.service.js';
import { InventoryRepository } from '../inventory.repository.js';

describe('InventoryRepository', () => {
  const now = new Date('2026-12-01T10:00:00.000Z');

  it('lists amenities with keyset pagination and computes nextCursor when extra row exists', async () => {
    const findMany = vi.fn().mockResolvedValue([
      {
        id: 10n,
        name: 'Wi-Fi',
        category: 'connectivity',
        created_at: new Date('2026-12-02T10:00:00.000Z'),
        updated_at: now,
      },
      {
        id: 9n,
        name: 'AC',
        category: 'comfort',
        created_at: new Date('2026-12-01T10:00:00.000Z'),
        updated_at: now,
      },
    ]);
    const repo = new InventoryRepository({
      amenities: { findMany },
    } as unknown as PrismaService);

    const page = await repo.findAmenities({
      name: 'wi',
      limit: 1,
      cursor: { afterCreatedAt: now, afterId: 20n },
    });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        take: 2,
      }),
    );
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toEqual({
      afterCreatedAt: new Date('2026-12-02T10:00:00.000Z'),
      afterId: 10n,
    });
  });

  it('maps duplicate amenity name and restricting FK on deleteAmenity to DomainError.conflict', async () => {
    const create = vi.fn().mockRejectedValue({
      code: 'P2002',
      meta: { target: ['uq_amenities_name'] },
    });
    const del = vi.fn().mockRejectedValue({
      code: 'P2003',
      meta: {
        driverAdapterError: {
          cause: {
            originalCode: '23503',
            constraint: 'fk_apartment_amenities_amenity',
          },
        },
      },
    });
    const repo = new InventoryRepository({
      amenities: { create, delete: del },
    } as unknown as PrismaService);

    await expect(repo.createAmenity({ name: 'Wi-Fi' })).rejects.toMatchObject({
      code: 'AMENITY_ALREADY_EXISTS',
      category: 'CONFLICT',
    });

    await expect(repo.deleteAmenity(5n)).rejects.toMatchObject({
      code: 'AMENITY_IN_USE',
      category: 'CONFLICT',
    });
  });

  it('creates rooms with capacity=1, maps pk_rooms conflict, and checks active listings', async () => {
    const create = vi.fn().mockRejectedValue({
      code: 'P2002',
      meta: {
        driverAdapterError: {
          cause: { originalCode: '23505', constraint: 'pk_rooms' },
        },
      },
    });
    const count = vi.fn().mockResolvedValue(1);
    const del = vi.fn().mockRejectedValue({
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
    const repo = new InventoryRepository({
      rooms: { create, delete: del },
      listings: { count },
    } as unknown as PrismaService);

    await expect(
      repo.createRoom({
        apartmentId: 1n,
        roomNumber: 1,
        hasPrivateBathroom: true,
        furnished: true,
      }),
    ).rejects.toMatchObject({
      code: 'ROOM_ALREADY_EXISTS',
      category: 'CONFLICT',
    });

    await expect(
      repo.hasActiveListingForRoom({ apartmentId: 1n, roomNumber: 1 }),
    ).resolves.toBe(true);
    expect(count).toHaveBeenCalledWith({
      where: {
        apartment_id: 1n,
        room_number: 1,
        listing_status: { in: ['published', 'paused'] },
      },
    });

    await expect(
      repo.deleteRoom({ apartmentId: 1n, roomNumber: 1 }),
    ).rejects.toMatchObject({
      code: 'RESOURCE_HAS_ACTIVE_CONTRACTS',
      category: 'CONFLICT',
    });
  });

  it('replaces apartment amenities without transaction and maps missing amenity_id FK to 404', async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const createMany = vi.fn().mockResolvedValue({ count: 2 });
    const findMany = vi.fn().mockResolvedValue([
      {
        apartment_id: 3n,
        amenity_id: 7n,
        quantity: 2,
        amenities: { id: 7n, name: 'AC', category: 'comfort' },
      },
    ]);
    const repo = new InventoryRepository({
      apartment_amenities: { deleteMany, createMany, findMany },
    } as unknown as PrismaService);

    const rows = await repo.replaceApartmentAmenities({
      apartmentId: 3n,
      items: [{ amenityId: 7n, quantity: 2 }],
    });

    expect(deleteMany).toHaveBeenCalledWith({ where: { apartment_id: 3n } });
    expect(createMany).toHaveBeenCalledWith({
      data: [{ apartment_id: 3n, amenity_id: 7n, quantity: 2 }],
    });
    expect(rows).toHaveLength(1);

    const update = vi.fn().mockRejectedValue({ code: 'P2025' });
    const repoNotFound = new InventoryRepository({
      apartment_amenities: { update },
    } as unknown as PrismaService);

    await expect(
      repoNotFound.updateApartmentAmenity({
        apartmentId: 3n,
        amenityId: 99n,
        quantity: 4,
      }),
    ).rejects.toMatchObject({
      code: 'RESOURCE_NOT_FOUND',
      category: 'NOT_FOUND',
    });
  });

  it('creates apartment photos in one createManyAndReturn batch and short-circuits empty input', async () => {
    const createManyAndReturn = vi.fn().mockResolvedValue([
      {
        id: 1n,
        apartment_id: 5n,
        photo_url: 'https://cdn.example/1.webp',
        public_id: 'nuzulna/apartments/5/apt_1',
        caption: 'Living room',
        display_order: 0,
        created_at: now,
        updated_at: now,
      },
    ]);
    const repo = new InventoryRepository({
      apartment_photos: { createManyAndReturn },
    } as unknown as PrismaService);

    await expect(
      repo.createApartmentPhotos({ apartmentId: 5n, items: [] }),
    ).resolves.toEqual([]);
    expect(createManyAndReturn).not.toHaveBeenCalled();

    const created = await repo.createApartmentPhotos({
      apartmentId: 5n,
      items: [
        {
          photoUrl: 'https://cdn.example/1.webp',
          publicId: 'nuzulna/apartments/5/apt_1',
          caption: 'Living room',
          displayOrder: 0,
        },
      ],
    });
    expect(createManyAndReturn).toHaveBeenCalledTimes(1);
    expect(created).toHaveLength(1);
  });

  it('reorders apartment photos atomically via CTE and throws PHOTO_NOT_FOUND on mismatched IDs', async () => {
    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([{ matched_count: 1, updated_count: 0 }]);
    const findMany = vi.fn();
    const repo = new InventoryRepository({
      $queryRaw: queryRaw,
      apartment_photos: { findMany },
    } as unknown as PrismaService);

    await expect(
      repo.reorderApartmentPhotos({
        apartmentId: 5n,
        items: [
          { photoId: 1n, displayOrder: 0 },
          { photoId: 2n, displayOrder: 1 },
        ],
      }),
    ).rejects.toMatchObject({
      code: 'PHOTO_NOT_FOUND',
      category: 'NOT_FOUND',
    });
    expect(findMany).not.toHaveBeenCalled();

    const ordered = [
      {
        id: 2n,
        apartment_id: 5n,
        photo_url: 'https://cdn.example/2.webp',
        public_id: 'nuzulna/apartments/5/apt_2',
        caption: null,
        display_order: 0,
        created_at: now,
        updated_at: now,
      },
    ];
    queryRaw.mockResolvedValueOnce([{ matched_count: 2, updated_count: 2 }]);
    findMany.mockResolvedValueOnce(ordered);

    const result = await repo.reorderApartmentPhotos({
      apartmentId: 5n,
      items: [
        { photoId: 2n, displayOrder: 0 },
        { photoId: 1n, displayOrder: 1 },
      ],
    });

    expect(queryRaw).toHaveBeenCalledTimes(2);
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(result).toEqual(ordered);
  });

  it('checks apartment existence using findUnique with select { id: true }', async () => {
    const findUnique = vi
      .fn()
      .mockResolvedValueOnce({ id: 50n })
      .mockResolvedValueOnce(null);
    const repo = new InventoryRepository({
      apartments: { findUnique },
    } as unknown as PrismaService);

    await expect(repo.apartmentExists(50n)).resolves.toBe(true);
    expect(findUnique).toHaveBeenNthCalledWith(1, {
      where: { id: 50n },
      select: { id: true },
    });

    await expect(repo.apartmentExists(999n)).resolves.toBe(false);
    expect(findUnique).toHaveBeenNthCalledWith(2, {
      where: { id: 999n },
      select: { id: true },
    });
  });

  it('deletes an apartment, returns collected public_ids, and maps missing/contract errors', async () => {
    const findPhotos = vi
      .fn()
      .mockResolvedValueOnce([
        { public_id: 'nuzulna/apartments/50/apt_1' },
        { public_id: '  ' },
        { public_id: 'nuzulna/apartments/50/apt_1' },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ public_id: 'nuzulna/apartments/51/apt_1' }]);
    const findTourAssets = vi
      .fn()
      .mockResolvedValueOnce([
        {
          panorama_public_id: 'nuzulna/apartments/50/tour/pano_1',
          thumbnail_public_id: 'nuzulna/apartments/50/tour/thumb_1',
        },
        {
          panorama_public_id: 'nuzulna/apartments/50/tour/pano_2',
          thumbnail_public_id: null,
        },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    const del = vi
      .fn()
      .mockResolvedValueOnce({ id: 50n })
      .mockRejectedValueOnce({ code: 'P2025' })
      .mockRejectedValueOnce({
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

    const repo = new InventoryRepository({
      apartment_photos: { findMany: findPhotos },
      apartment_tour_assets: { findMany: findTourAssets },
      apartments: { delete: del },
    } as unknown as PrismaService);

    await expect(repo.deleteApartment(50n)).resolves.toEqual({
      public_ids: [
        'nuzulna/apartments/50/apt_1',
        'nuzulna/apartments/50/tour/pano_1',
        'nuzulna/apartments/50/tour/thumb_1',
        'nuzulna/apartments/50/tour/pano_2',
      ],
    });
    expect(del).toHaveBeenNthCalledWith(1, { where: { id: 50n } });

    await expect(repo.deleteApartment(999n)).rejects.toMatchObject({
      code: 'APARTMENT_NOT_FOUND',
      category: 'NOT_FOUND',
    });

    await expect(repo.deleteApartment(51n)).rejects.toMatchObject({
      code: 'RESOURCE_HAS_ACTIVE_CONTRACTS',
      category: 'CONFLICT',
    });
  });
});
