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

          // Add a photo without public_id and virtual tour assets on apt1
          await tx.apartment_photos.create({
            data: {
              apartment_id: apt1.id,
              photo_url: 'https://cdn.example/no-public-id.webp',
              public_id: null,
              display_order: 2,
            },
          });
          await tx.apartment_tour_assets.createMany({
            data: [
              {
                apartment_id: apt1.id,
                node_id: 'living',
                panorama_url: 'https://cdn.example/pano_living.webp',
                panorama_public_id: 'nuzulna/apartments/1/tour/pano_living',
                thumbnail_url: 'https://cdn.example/thumb_living.webp',
                thumbnail_public_id: 'nuzulna/apartments/1/tour/thumb_living',
                width: 4096,
                height: 2048,
              },
              {
                apartment_id: apt1.id,
                node_id: 'kitchen',
                panorama_url: 'https://cdn.example/pano_kitchen.webp',
                panorama_public_id: 'nuzulna/apartments/1/tour/pano_kitchen',
                thumbnail_url: 'https://cdn.example/pano_kitchen.webp',
                thumbnail_public_id: null,
                width: 4096,
                height: 2048,
              },
            ],
          });

          // Contract restriction: deleting apt2 with an active contract must fail 409 and keep apt2 + photos
          await repository.createApartmentPhotos({
            apartmentId: apt2.id,
            items: [
              {
                photoUrl: 'https://cdn.example/apt2.webp',
                publicId: 'nuzulna/apartments/2/apt2_a',
                displayOrder: 0,
              },
            ],
          });
          const apt2Listing = await tx.listings.create({
            data: {
              apartment_id: apt2.id,
              title: 'Contracted apt',
              rental_mode: 'whole',
              description: 'Test',
              rent: 5000,
              deposit: 5000,
            },
            select: { id: true },
          });
          const tenantSuffix = unique('inv_tenant');
          const tenantUser = await tx.users.create({
            data: {
              user_name: tenantSuffix,
              email: `${tenantSuffix}@example.test`,
              national_id: uniqueNationalId(),
              role_type: 'standard',
              account_status: 'active',
            },
            select: { user_id: true },
          });
          const application = await tx.rental_applications.create({
            data: {
              user_id: tenantUser.user_id,
              listing_id: apt2Listing.id,
              status: 'approved',
              requested_start: new Date('2026-12-10T00:00:00.000Z'),
              requested_end: new Date('2027-06-10T00:00:00.000Z'),
            },
            select: { id: true },
          });
          await tx.contracts.create({
            data: {
              rental_application_id: application.id,
              planned_start: new Date('2026-12-10T00:00:00.000Z'),
              planned_end: new Date('2027-06-10T00:00:00.000Z'),
              deposit_amount: 5000,
              agreed_rent: 5000,
              contract_terms: 'Standard lease',
            },
          });

          await tx.$executeRawUnsafe('SAVEPOINT delete_contracted_apt');
          await expect(
            repository.deleteApartment(apt2.id),
          ).rejects.toMatchObject({
            code: 'RESOURCE_HAS_ACTIVE_CONTRACTS',
            category: 'CONFLICT',
          });
          await tx.$executeRawUnsafe(
            'ROLLBACK TO SAVEPOINT delete_contracted_apt',
          );
          expect(await repository.findApartmentPhotos(apt2.id)).toHaveLength(1);

          // Deleting apt1 succeeds, cascades child rows, and returns all unique non-null public_ids
          const deletedApt1 = await repository.deleteApartment(apt1.id);
          expect([...deletedApt1.public_ids].sort()).toEqual(
            [
              'nuzulna/apartments/1/a',
              'nuzulna/apartments/1/b',
              'nuzulna/apartments/1/tour/pano_kitchen',
              'nuzulna/apartments/1/tour/pano_living',
              'nuzulna/apartments/1/tour/thumb_living',
            ].sort(),
          );
          expect(await repository.apartmentExists(apt1.id)).toBe(false);
          expect(await repository.findApartmentPhotos(apt1.id)).toEqual([]);
          expect(
            await tx.apartment_tour_assets.findMany({
              where: { apartment_id: apt1.id },
            }),
          ).toEqual([]);

          await expect(
            repository.deleteApartment(apt1.id),
          ).rejects.toMatchObject({
            code: 'APARTMENT_NOT_FOUND',
            category: 'NOT_FOUND',
          });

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
