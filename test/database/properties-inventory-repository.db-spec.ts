import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigurationService } from '../../src/platform/configuration/configuration.service.js';
import { PrismaService } from '../../src/platform/database/prisma.service.js';
import { InventoryRepository } from '../../src/modules/properties/internal/inventory/inventory.repository.js';
import { unique, uniqueNationalId } from './support/db.js';

class RollbackTransactionSignal extends Error {
  constructor() {
    super('ROLLBACK_TEST_TRANSACTION');
  }
}

describe('InventoryRepository (PostgreSQL)', () => {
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

  it('persists amenities, apartments, rooms, apartment amenities, and photos inside a rolled-back transaction', async () => {
    try {
      await prisma.$transaction(
        async (tx) => {
          const suffix = unique('inv_landlord');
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
                  business_phone: '+201000000001',
                },
              },
            },
            select: { user_id: true },
          });

          const repository = new InventoryRepository(
            tx as unknown as PrismaService,
          );

          const amenity = await repository.createAmenity({
            name: unique('wifi'),
            category: 'connectivity',
          });
          expect(amenity.category).toBe('connectivity');

          await tx.$executeRawUnsafe('SAVEPOINT dup_amenity');
          await expect(
            repository.createAmenity({ name: amenity.name }),
          ).rejects.toMatchObject({
            code: 'AMENITY_ALREADY_EXISTS',
            category: 'CONFLICT',
          });
          await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT dup_amenity');

          const apt1 = await repository.createApartment({
            landlordId: landlordUser.user_id,
            neighborhood: 'Maadi',
            city: 'Cairo',
            streetAddress: '10 Nile St',
            latitude: 29.96,
            longitude: 31.25,
            floorNumber: 2,
            totalAreaM2: 110,
            bedroomCount: 2,
            bathroomCount: 1,
            furnished: true,
          });

          const apt2 = await repository.createApartment({
            landlordId: landlordUser.user_id,
            neighborhood: 'Zamalek',
            city: 'Cairo',
            streetAddress: '20 Gezira St',
            latitude: 30.06,
            longitude: 31.22,
            floorNumber: 4,
            totalAreaM2: 140,
            bedroomCount: 3,
            bathroomCount: 2,
            furnished: true,
          });

          const page1 = await repository.findLandlordApartmentsKeyset({
            landlordId: landlordUser.user_id,
            limit: 1,
          });
          expect(page1.items).toHaveLength(1);
          expect(page1.nextCursor).not.toBeNull();

          const room = await repository.createRoom({
            apartmentId: apt1.id,
            roomNumber: 1,
            areaM2: 18.5,
            hasPrivateBathroom: true,
            furnished: true,
            description: 'Master bedroom',
          });
          expect(room.capacity).toBe(1);

          await repository.upsertApartmentAmenity({
            apartmentId: apt1.id,
            amenityId: amenity.id,
            quantity: 2,
          });
          const updatedAmenity = await repository.updateApartmentAmenity({
            apartmentId: apt1.id,
            amenityId: amenity.id,
            quantity: 4,
          });
          expect(updatedAmenity.quantity).toBe(4);

          await tx.$executeRawUnsafe('SAVEPOINT restrict_amenity');
          await expect(
            repository.deleteAmenity(amenity.id),
          ).rejects.toMatchObject({
            code: 'AMENITY_IN_USE',
            category: 'CONFLICT',
          });
          await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT restrict_amenity');

          const photos = await repository.createApartmentPhotos({
            apartmentId: apt1.id,
            items: [
              {
                photoUrl: 'https://cdn.example/a.webp',
                publicId: 'nuzulna/apartments/1/a',
                caption: 'A',
                displayOrder: 0,
              },
              {
                photoUrl: 'https://cdn.example/b.webp',
                publicId: 'nuzulna/apartments/1/b',
                caption: 'B',
                displayOrder: 1,
              },
            ],
          });
          expect(photos).toHaveLength(2);

          const reordered = await repository.reorderApartmentPhotos({
            apartmentId: apt1.id,
            items: [
              { photoId: photos[1]!.id, displayOrder: 0 },
              { photoId: photos[0]!.id, displayOrder: 1 },
            ],
          });
          expect(reordered[0]?.id).toBe(photos[1]?.id);

          // Atomicity proof: mismatched/missing photoId rejects with 404 and leaves existing order intact.
          await tx.$executeRawUnsafe('SAVEPOINT reorder_missing_photo');
          await expect(
            repository.reorderApartmentPhotos({
              apartmentId: apt1.id,
              items: [
                { photoId: photos[0]!.id, displayOrder: 0 },
                { photoId: 999999999n, displayOrder: 1 },
              ],
            }),
          ).rejects.toMatchObject({
            code: 'PHOTO_NOT_FOUND',
            category: 'NOT_FOUND',
          });
          await tx.$executeRawUnsafe(
            'ROLLBACK TO SAVEPOINT reorder_missing_photo',
          );
          const afterFailedReorder = await repository.findApartmentPhotos(
            apt1.id,
          );
          expect(afterFailedReorder[0]?.id).toBe(photos[1]?.id);

          const detail = await repository.findApartmentDetailById(apt1.id);
          expect(detail?.rooms).toHaveLength(1);
          expect(detail?.apartment_amenities).toHaveLength(1);
          expect(detail?.apartment_photos).toHaveLength(2);
          expect(apt2.id).toBeGreaterThan(apt1.id);

          throw new RollbackTransactionSignal();
        },
        { maxWait: 10_000, timeout: 30_000 },
      );
    } catch (error: unknown) {
      if (!(error instanceof RollbackTransactionSignal)) {
        throw error;
      }
    }
  });
});
