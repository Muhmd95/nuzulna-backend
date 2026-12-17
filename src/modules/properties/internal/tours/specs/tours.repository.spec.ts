import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../../shared/errors/index.js';
import { ToursRepository } from '../tours.repository.js';

describe('ToursRepository', () => {
  it('queries published tour with explicit status filter and select projection', async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    const prisma = {
      apartment_tours: { findFirst },
    } as unknown as PrismaService;

    const repo = new ToursRepository(prisma);
    await repo.findPublishedTourByApartmentId(42n);

    expect(findFirst).toHaveBeenCalledWith({
      where: { apartment_id: 42n, status: 'published' },
      select: {
        apartment_id: true,
        status: true,
        start_node: true,
        nodes: true,
        created_at: true,
        updated_at: true,
      },
    });
  });

  it('maps P2003 foreign key errors on upsertTour to APARTMENT_NOT_FOUND', async () => {
    const upsert = vi.fn().mockRejectedValue({ code: 'P2003' });
    const prisma = {
      apartment_tours: { upsert },
    } as unknown as PrismaService;

    const repo = new ToursRepository(prisma);

    await expect(
      repo.upsertTour({
        apartmentId: 999n,
        status: 'draft',
        startNode: null,
        nodes: [],
      }),
    ).rejects.toMatchObject({
      code: 'APARTMENT_NOT_FOUND',
    } satisfies Partial<DomainError>);
  });

  it('maps P2025 not found errors on deleteTourAsset to TOUR_ASSET_NOT_FOUND', async () => {
    const del = vi.fn().mockRejectedValue({ code: 'P2025' });
    const prisma = {
      apartment_tour_assets: { delete: del },
    } as unknown as PrismaService;

    const repo = new ToursRepository(prisma);

    await expect(repo.deleteTourAsset(10n, 'living')).rejects.toMatchObject({
      code: 'TOUR_ASSET_NOT_FOUND',
    } satisfies Partial<DomainError>);
  });
});
