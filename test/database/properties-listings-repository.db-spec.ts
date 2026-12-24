import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigurationService } from '../../src/platform/configuration/configuration.service.js';
import { PrismaService } from '../../src/platform/database/prisma.service.js';
import { InventoryRepository } from '../../src/modules/properties/internal/inventory/inventory.repository.js';
import { ListingsRepository } from '../../src/modules/properties/internal/listings/listings.repository.js';
import { unique, uniqueNationalId } from './support/db.js';

class RollbackTransactionSignal extends Error {
  constructor() {
    super('ROLLBACK_TEST_TRANSACTION');
  }
}

describe('ListingsRepository (PostgreSQL)', () => {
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

  it('enforces verification gate, partial unique indexes, keyset feeds, and contract delete restrict inside a rolled-back transaction', async () => {
    try {
      await prisma.$transaction(
        async (tx) => {
          const suffix = unique('list_landlord');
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

          const applicantSuffix = unique('list_tenant');
          const applicantUser = await tx.users.create({
            data: {
              user_name: applicantSuffix,
              email: `${applicantSuffix}@example.test`,
              national_id: uniqueNationalId(),
              role_type: 'standard',
              account_status: 'active',
            },
            select: { user_id: true },
          });

          const txPrisma = tx as unknown as PrismaService;
          const inventoryRepo = new InventoryRepository(txPrisma);
          const listingsRepo = new ListingsRepository(txPrisma);

          const apt = await inventoryRepo.createApartment({
            landlordId: landlordUser.user_id,
            neighborhood: 'Maadi',
            city: 'Cairo',
            streetAddress: '15 Road 9',
            latitude: 29.96,
            longitude: 31.25,
            floorNumber: 2,
            totalAreaM2: 120,
            bedroomCount: 2,
            bathroomCount: 1,
            furnished: true,
          });

          const room1 = await inventoryRepo.createRoom({
            apartmentId: apt.id,
            roomNumber: 1,
            areaM2: 16,
            hasPrivateBathroom: false,
            furnished: false,
            description: 'Quiet study room',
          });

          const amenity = await inventoryRepo.createAmenity({
            name: unique('ac'),
            category: 'comfort',
          });
          await inventoryRepo.upsertApartmentAmenity({
            apartmentId: apt.id,
            amenityId: amenity.id,
            quantity: 2,
          });
          await inventoryRepo.createApartmentPhotos({
            apartmentId: apt.id,
            items: [
              {
                photoUrl: 'https://cdn.example/photo1.webp',
                publicId: 'nuzulna/apartments/test/photo1',
                caption: 'Living room',
                displayOrder: 0,
              },
            ],
          });

          // 1. Verification gate before any passed inspection
          const cancelledReq = await tx.verification_requests.create({
            data: {
              apartment_id: apt.id,
              status: 'cancelled',
              cancelled_at: new Date(),
              cancel_reason: 'Missing photos',
            },
            select: { id: true },
          });
          expect(cancelledReq.id).toBeGreaterThan(0n);
          await expect(
            listingsRepo.hasPassedVerification(apt.id),
          ).resolves.toBe(false);
          await expect(
            listingsRepo.findCreateListingPrecheck(apt.id, 1),
          ).resolves.toEqual({
            id: apt.id,
            landlord_id: landlordUser.user_id,
            has_passed_verification: false,
            room_exists: true,
          });
          await expect(
            listingsRepo.findCreateListingPrecheck(apt.id, 99),
          ).resolves.toEqual({
            id: apt.id,
            landlord_id: landlordUser.user_id,
            has_passed_verification: false,
            room_exists: false,
          });

          const passedReq = await tx.verification_requests.create({
            data: {
              apartment_id: apt.id,
              status: 'completed',
            },
            select: { id: true },
          });
          await tx.apartment_verifications.create({
            data: {
              request_id: passedReq.id,
              verification_date: new Date(),
              result: 'passed',
              findings: 'Verified on site',
            },
          });
          await expect(
            listingsRepo.hasPassedVerification(apt.id),
          ).resolves.toBe(true);
          await expect(
            listingsRepo.findCreateListingPrecheck(apt.id, 1),
          ).resolves.toEqual({
            id: apt.id,
            landlord_id: landlordUser.user_id,
            has_passed_verification: true,
            room_exists: true,
          });

          // 2. Create whole listing + verify uq_listings_active_whole
          const t1 = new Date('2026-12-01T10:00:00.000Z');
          const t2 = new Date('2026-12-02T10:00:00.000Z');

          const wholeListing = await listingsRepo.createListing({
            apartmentId: apt.id,
            title: 'Whole Maadi Flat',
            rentalMode: 'whole',
            description: 'Sunny 2BR',
            rent: 12000,
            deposit: 12000,
            paymentFrequency: 'monthly',
            rules: 'No smoking',
            publishedAt: t1,
          });
          expect(wholeListing.listing_status).toBe('published');

          await tx.$executeRawUnsafe('SAVEPOINT dup_whole');
          await expect(
            listingsRepo.createListing({
              apartmentId: apt.id,
              title: 'Duplicate Whole',
              rentalMode: 'whole',
              description: 'Should conflict',
              rent: 11000,
              deposit: 11000,
              paymentFrequency: 'monthly',
              publishedAt: t2,
            }),
          ).rejects.toMatchObject({
            code: 'LISTING_ALREADY_EXISTS',
            category: 'CONFLICT',
          });
          await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT dup_whole');

          // 3. Create room listing + verify uq_listings_active_room & fk_listings_room
          const roomListing = await listingsRepo.createListing({
            apartmentId: apt.id,
            roomNumber: room1.room_number,
            title: 'Private Room 1',
            rentalMode: 'rooms',
            description: 'Private bedroom',
            rent: 4500,
            deposit: 4500,
            paymentFrequency: 'monthly',
            publishedAt: t2,
          });
          expect(roomListing.room_number).toBe(1);

          await tx.$executeRawUnsafe('SAVEPOINT dup_room');
          await expect(
            listingsRepo.createListing({
              apartmentId: apt.id,
              roomNumber: 1,
              title: 'Duplicate Room 1',
              rentalMode: 'rooms',
              description: 'Should conflict',
              rent: 4600,
              deposit: 4600,
              paymentFrequency: 'monthly',
              publishedAt: t2,
            }),
          ).rejects.toMatchObject({
            code: 'LISTING_ALREADY_EXISTS',
            category: 'CONFLICT',
          });
          await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT dup_room');

          await tx.$executeRawUnsafe('SAVEPOINT missing_room');
          await expect(
            listingsRepo.createListing({
              apartmentId: apt.id,
              roomNumber: 99,
              title: 'Missing Room',
              rentalMode: 'rooms',
              description: 'Invalid room',
              rent: 4600,
              deposit: 4600,
              paymentFrequency: 'monthly',
              publishedAt: t2,
            }),
          ).rejects.toMatchObject({
            code: 'ROOM_NOT_FOUND',
            category: 'UNPROCESSABLE',
          });
          await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT missing_room');

          // 4. Public catalog keyset pagination & furnished mode-specific filter
          const publicPage1 = await listingsRepo.findPublicListingsKeyset({
            city: 'cairo',
            limit: 1,
          });
          expect(publicPage1.items).toHaveLength(1);
          expect(publicPage1.items[0]?.id).toBe(roomListing.id);
          expect(publicPage1.nextCursor).not.toBeNull();

          const publicPage2 = await listingsRepo.findPublicListingsKeyset({
            city: 'cairo',
            cursor: publicPage1.nextCursor ?? undefined,
            limit: 1,
          });
          expect(
            publicPage2.items.some((item) => item.id === wholeListing.id),
          ).toBe(true);

          const unfurnishedCatalog =
            await listingsRepo.findPublicListingsKeyset({
              furnished: false,
              limit: 10,
            });
          expect(
            unfurnishedCatalog.items.some((item) => item.id === roomListing.id),
          ).toBe(true);
          expect(
            unfurnishedCatalog.items.some(
              (item) => item.id === wholeListing.id,
            ),
          ).toBe(false);

          // 5. Public detail visible only while published
          const detail = await listingsRepo.findPublishedListingDetailById(
            wholeListing.id,
          );
          expect(detail?.apartments.apartment_photos).toHaveLength(1);
          expect(detail?.apartments.apartment_amenities).toHaveLength(1);

          const paused = await listingsRepo.updateListingStatus({
            listingId: roomListing.id,
            listingStatus: 'paused',
            pausedAt: new Date(),
          });
          expect(paused.paused_at).not.toBeNull();
          await expect(
            listingsRepo.findPublishedListingDetailById(roomListing.id),
          ).resolves.toBeNull();

          // Archiving frees the partial unique index for a fresh listing
          await listingsRepo.updateListingStatus({
            listingId: roomListing.id,
            listingStatus: 'archived',
          });
          const replacementRoomListing = await listingsRepo.createListing({
            apartmentId: apt.id,
            roomNumber: 1,
            title: 'Replacement Room 1',
            rentalMode: 'rooms',
            description: 'Fresh listing after archive',
            rent: 4800,
            deposit: 4800,
            paymentFrequency: 'monthly',
            publishedAt: new Date(),
          });
          expect(replacementRoomListing.listing_status).toBe('published');

          // 6. Contract restricts deletion via fk_contracts_rental_application
          const appRow = await tx.rental_applications.create({
            data: {
              user_id: applicantUser.user_id,
              listing_id: wholeListing.id,
              requested_start: new Date('2027-01-01T00:00:00.000Z'),
              requested_end: new Date('2027-06-01T00:00:00.000Z'),
              status: 'approved',
            },
            select: { id: true },
          });
          await tx.contracts.create({
            data: {
              rental_application_id: appRow.id,
              planned_start: new Date('2027-01-01T00:00:00.000Z'),
              planned_end: new Date('2027-06-01T00:00:00.000Z'),
              deposit_amount: 12000,
              agreed_rent: 12000,
              contract_terms: 'Standard residential lease terms',
            },
          });

          await tx.$executeRawUnsafe('SAVEPOINT restrict_listing_delete');
          await expect(
            listingsRepo.deleteListing(wholeListing.id),
          ).rejects.toMatchObject({
            code: 'LISTING_HAS_CONTRACTS',
            category: 'CONFLICT',
          });
          await tx.$executeRawUnsafe(
            'ROLLBACK TO SAVEPOINT restrict_listing_delete',
          );

          // Uncontracted listing deletes cleanly
          await listingsRepo.deleteListing(replacementRoomListing.id);
          await expect(
            listingsRepo.findListingAccessInfo(replacementRoomListing.id),
          ).resolves.toBeNull();

          throw new RollbackTransactionSignal();
        },
        { maxWait: 10_000, timeout: 20_000 },
      );
    } catch (error: unknown) {
      if (!(error instanceof RollbackTransactionSignal)) {
        throw error;
      }
    }
  });

  it('filters and keyset-paginates public listings by apartment rating with NULLS LAST', async () => {
    try {
      await prisma.$transaction(
        async (tx) => {
          const suffix = unique('rating_ll');
          const uniqueCity = unique('RatingCity');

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
                  business_phone: '+201000000009',
                },
              },
            },
            select: { user_id: true },
          });

          const txPrisma = tx as unknown as PrismaService;
          const listingsRepo = new ListingsRepository(txPrisma);

          const createRatedListing = async (
            label: string,
            rating: number | null,
            publishedAt: Date,
          ) => {
            const apt = await tx.apartments.create({
              data: {
                landlord_id: landlordUser.user_id,
                neighborhood: 'Maadi',
                city: uniqueCity,
                street_address: `${label} St`,
                latitude: 29.96,
                longitude: 31.25,
                floor_number: 2,
                total_area_m2: 100,
                bedroom_count: 2,
                bathroom_count: 1,
                furnished: true,
                ...(rating !== null ? { rating } : {}),
              },
              select: { id: true },
            });
            return listingsRepo.createListing({
              apartmentId: apt.id,
              title: `Listing ${label}`,
              rentalMode: 'whole',
              description: `Rated listing ${label}`,
              rent: 5000,
              deposit: 5000,
              paymentFrequency: 'monthly',
              publishedAt,
            });
          };

          const highOlder = await createRatedListing(
            'high_older',
            4.8,
            new Date('2026-12-01T10:00:00.000Z'),
          );
          const highNewer = await createRatedListing(
            'high_newer',
            4.8,
            new Date('2026-12-02T10:00:00.000Z'),
          );
          const mid = await createRatedListing(
            'mid',
            3.2,
            new Date('2026-12-03T10:00:00.000Z'),
          );
          const unrated = await createRatedListing(
            'unrated',
            null,
            new Date('2026-12-04T10:00:00.000Z'),
          );

          const minFiltered = await listingsRepo.findPublicListingsKeyset({
            city: uniqueCity,
            minRating: 4.0,
            limit: 10,
          });
          expect(
            minFiltered.items
              .map((item) => item.id)
              .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
          ).toEqual(
            [highOlder.id, highNewer.id].sort((a, b) =>
              a < b ? -1 : a > b ? 1 : 0,
            ),
          );

          const rangeFiltered = await listingsRepo.findPublicListingsKeyset({
            city: uniqueCity,
            minRating: 3.0,
            maxRating: 4.0,
            limit: 10,
          });
          expect(rangeFiltered.items.map((item) => item.id)).toEqual([mid.id]);

          const collectAllPages = async (sortDir: 'asc' | 'desc') => {
            const ids: bigint[] = [];
            let cursor:
              | {
                  readonly afterPublishedAt: Date;
                  readonly afterId: bigint;
                  readonly afterRating?: number | null | undefined;
                }
              | undefined;

            for (let i = 0; i < 10; i += 1) {
              const page = await listingsRepo.findPublicListingsKeyset({
                city: uniqueCity,
                sortBy: 'rating',
                sortDir,
                ...(cursor ? { cursor } : {}),
                limit: 1,
              });
              ids.push(...page.items.map((item) => item.id));
              if (!page.nextCursor) {
                return ids;
              }
              cursor = page.nextCursor;
            }
            throw new Error('Pagination did not terminate as expected.');
          };

          const descIds = await collectAllPages('desc');
          expect(descIds).toEqual([
            highNewer.id,
            highOlder.id,
            mid.id,
            unrated.id,
          ]);

          const ascIds = await collectAllPages('asc');
          expect(ascIds).toEqual([
            mid.id,
            highNewer.id,
            highOlder.id,
            unrated.id,
          ]);

          throw new RollbackTransactionSignal();
        },
        { maxWait: 10_000, timeout: 20_000 },
      );
    } catch (error: unknown) {
      if (!(error instanceof RollbackTransactionSignal)) {
        throw error;
      }
    }
  });
});
