import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigurationService } from '../../src/platform/configuration/configuration.service.js';
import { PrismaService } from '../../src/platform/database/prisma.service.js';
import { ToursRepository } from '../../src/modules/properties/internal/tours/tours.repository.js';
import { unique, uniqueNationalId } from './support/db.js';

class RollbackTransactionSignal extends Error {
  constructor() {
    super('ROLLBACK_TEST_TRANSACTION');
  }
}

describe('ToursRepository (PostgreSQL)', () => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL must be set to run database tests.');
  }

  const prisma = new PrismaService({
    databaseUrl,
    dbPoolMax: 5,
    dbPoolIdleTimeoutMs: 10_000,
    dbPoolConnectionTimeoutMs: 10_000,
  } as ConfigurationService);

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    await prisma.onModuleDestroy();
  });

  it('persists tour assets and virtual tours, enforces published visibility, and cascades on apartment delete', async () => {
    try {
      await prisma.$transaction(async (tx) => {
        const suffix = unique('tour_landlord');
        const landlordUser = await tx.users.create({
          data: {
            user_name: suffix,
            email: `${suffix}@example.test`,
            national_id: uniqueNationalId(),
            role_type: 'landlord',
            account_status: 'active',
            landlords: {
              create: {
                owner_type: 'individual',
                business_phone: '+201000000002',
              },
            },
          },
          select: { user_id: true },
        });

        const apartment = await tx.apartments.create({
          data: {
            landlord_id: landlordUser.user_id,
            neighborhood: 'Zamalek',
            city: 'Cairo',
            street_address: '10 Brazil St',
            latitude: 30.06,
            longitude: 31.22,
            floor_number: 2,
            total_area_m2: 110,
            bedroom_count: 2,
            bathroom_count: 1,
            furnished: true,
          },
          select: { id: true },
        });

        const repo = new ToursRepository(tx as unknown as PrismaService);

        const asset = await repo.upsertTourAsset({
          apartmentId: apartment.id,
          nodeId: 'living',
          panoramaUrl: 'https://cdn.example.test/living.webp',
          panoramaPublicId: 'nuzulna/apartments/1/tour/pano_living',
          thumbnailUrl: 'https://cdn.example.test/living-thumb.webp',
          thumbnailPublicId: 'nuzulna/apartments/1/tour/thumb_living',
          width: 4096,
          height: 2048,
        });
        expect(asset.node_id).toBe('living');

        const draft = await repo.upsertTour({
          apartmentId: apartment.id,
          status: 'draft',
          startNode: 'living',
          nodes: [
            {
              id: 'living',
              name: 'Living Room',
              panorama: asset.panorama_url,
              thumbnail: asset.thumbnail_url,
              width: 4096,
              height: 2048,
              initial_view: { yaw: 0, pitch: 0 },
              links: [],
            },
          ],
        });
        expect(draft.status).toBe('draft');
        expect(
          await repo.findPublishedTourByApartmentId(apartment.id),
        ).toBeNull();

        const published = await repo.upsertTour({
          apartmentId: apartment.id,
          status: 'published',
          startNode: 'living',
          nodes: [
            {
              id: 'living',
              name: 'Living Room',
              panorama: asset.panorama_url,
              thumbnail: asset.thumbnail_url,
              width: 4096,
              height: 2048,
              initial_view: { yaw: 0, pitch: 0 },
              links: [],
            },
          ],
        });
        expect(published.status).toBe('published');
        expect(
          await repo.findPublishedTourByApartmentId(apartment.id),
        ).not.toBeNull();

        await tx.apartments.delete({ where: { id: apartment.id } });
        expect(await repo.findTourByApartmentId(apartment.id)).toBeNull();
        expect(await repo.findAssetsByApartmentId(apartment.id)).toEqual([]);

        throw new RollbackTransactionSignal();
      });
    } catch (error: unknown) {
      if (!(error instanceof RollbackTransactionSignal)) {
        throw error;
      }
    }
  });
});
