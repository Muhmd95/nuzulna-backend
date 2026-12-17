import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigurationService } from '../../src/platform/configuration/configuration.service.js';
import { PrismaService } from '../../src/platform/database/prisma.service.js';
import { PropertyReviewsRepository } from '../../src/modules/reviews/internal/property-reviews/property-reviews.repository.js';
import { unique, uniqueNationalId } from './support/db.js';

class RollbackTransactionSignal extends Error {
  constructor() {
    super('ROLLBACK_TEST_TRANSACTION');
  }
}

describe('PropertyReviewsRepository (PostgreSQL)', () => {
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

  it('enforces uniqueness, CHECK constraints, ON DELETE RESTRICT, keyset pagination, and apartments.rating trigger sync inside a rolled-back transaction', async () => {
    try {
      await prisma.$transaction(
        async (tx) => {
          const landlordSuffix = unique('pr_landlord');
          const tenant1Suffix = unique('pr_tenant1');
          const tenant2Suffix = unique('pr_tenant2');

          const landlord = await tx.users.create({
            data: {
              user_name: landlordSuffix,
              email: `${landlordSuffix}@example.test`,
              national_id: uniqueNationalId(),
              role_type: 'landlord',
              account_status: 'active',
            },
            select: { user_id: true },
          });

          await tx.landlords.create({
            data: {
              landlord_id: landlord.user_id,
              owner_type: 'individual',
              business_phone: '+201000000010',
            },
          });

          const tenant1 = await tx.users.create({
            data: {
              user_name: tenant1Suffix,
              email: `${tenant1Suffix}@example.test`,
              national_id: uniqueNationalId(),
              role_type: 'standard',
              account_status: 'active',
            },
            select: { user_id: true },
          });

          const tenant2 = await tx.users.create({
            data: {
              user_name: tenant2Suffix,
              email: `${tenant2Suffix}@example.test`,
              national_id: uniqueNationalId(),
              role_type: 'standard',
              account_status: 'active',
            },
            select: { user_id: true },
          });

          const apartment = await tx.apartments.create({
            data: {
              landlord_id: landlord.user_id,
              neighborhood: 'Maadi',
              city: 'Cairo',
              street_address: '14 Road 9',
              latitude: 29.96,
              longitude: 31.25,
              floor_number: 2,
              total_area_m2: 120,
              bedroom_count: 2,
              bathroom_count: 1,
            },
            select: { id: true, rating: true },
          });
          expect(apartment.rating).toBeNull();

          await tx.rooms.createMany({
            data: [
              { apartment_id: apartment.id, room_number: 1, area_m2: 16 },
              { apartment_id: apartment.id, room_number: 2, area_m2: 18 },
            ],
          });

          const listing1 = await tx.listings.create({
            data: {
              apartment_id: apartment.id,
              room_number: 1,
              title: 'Maadi Room 1',
              rental_mode: 'rooms',
              description: 'Private room 1',
              rent: 5000,
              deposit: 5000,
            },
            select: { id: true },
          });

          const listing2 = await tx.listings.create({
            data: {
              apartment_id: apartment.id,
              room_number: 2,
              title: 'Maadi Room 2',
              rental_mode: 'rooms',
              description: 'Private room 2',
              rent: 5500,
              deposit: 5500,
            },
            select: { id: true },
          });

          const app1 = await tx.rental_applications.create({
            data: {
              user_id: tenant1.user_id,
              listing_id: listing1.id,
              status: 'approved',
              requested_start: new Date('2026-01-01T00:00:00.000Z'),
              requested_end: new Date('2026-04-01T00:00:00.000Z'),
            },
            select: { id: true },
          });

          const app2 = await tx.rental_applications.create({
            data: {
              user_id: tenant2.user_id,
              listing_id: listing2.id,
              status: 'approved',
              requested_start: new Date('2026-02-01T00:00:00.000Z'),
              requested_end: new Date('2026-05-01T00:00:00.000Z'),
            },
            select: { id: true },
          });

          const contract1 = await tx.contracts.create({
            data: {
              rental_application_id: app1.id,
              status: 'completed',
              planned_start: new Date('2026-01-01T00:00:00.000Z'),
              planned_end: new Date('2026-04-01T00:00:00.000Z'),
              deposit_amount: 5000,
              agreed_rent: 5000,
              contract_terms: 'Completed stay 1',
            },
            select: { id: true },
          });

          const contract2 = await tx.contracts.create({
            data: {
              rental_application_id: app2.id,
              status: 'completed',
              planned_start: new Date('2026-02-01T00:00:00.000Z'),
              planned_end: new Date('2026-05-01T00:00:00.000Z'),
              deposit_amount: 5500,
              agreed_rent: 5500,
              contract_terms: 'Completed stay 2',
            },
            select: { id: true },
          });

          const repo = new PropertyReviewsRepository(
            tx as unknown as PrismaService,
          );

          const review1 = await repo.createPropertyReview({
            contractId: contract1.id,
            rating: 4.5,
            conditionRating: 5,
            accuracyRating: 4,
            cleanlinessRating: 5,
            noiseRating: 4,
            comment: 'Great first stay',
          });

          expect(review1.contracts.rental_applications.user_id).toBe(
            tenant1.user_id,
          );
          expect(review1.contracts.rental_applications.listing_id).toBe(
            listing1.id,
          );
          expect(
            review1.contracts.rental_applications.listings.apartment_id,
          ).toBe(apartment.id);

          const aptAfterFirst = await tx.apartments.findUniqueOrThrow({
            where: { id: apartment.id },
            select: { rating: true },
          });
          expect(Number(aptAfterFirst.rating)).toBe(4.5);

          const review2 = await repo.createPropertyReview({
            contractId: contract2.id,
            rating: 3.8,
            conditionRating: 4,
            accuracyRating: 4,
            cleanlinessRating: 3,
            noiseRating: 4,
            comment: 'Good second stay',
          });

          const aptAfterSecond = await tx.apartments.findUniqueOrThrow({
            where: { id: apartment.id },
            select: { rating: true },
          });
          expect(Number(aptAfterSecond.rating)).toBe(4.15);

          const summary = await repo.getApartmentRatingSummary(apartment.id);
          expect(summary).toEqual({
            average_rating: 4.15,
            review_count: 2,
            averages: {
              condition: 4.5,
              accuracy: 4,
              cleanliness: 4,
              noise: 4,
            },
          });

          // Keyset pagination on (created_at DESC, review_id DESC) across identical tx timestamps
          const page1 = await repo.findApartmentPropertyReviewsKeyset({
            apartmentId: apartment.id,
            limit: 1,
          });
          expect(page1.items.map((item) => item.review_id)).toEqual([
            review2.review_id,
          ]);
          expect(page1.nextCursor).not.toBeNull();

          const page2 = await repo.findApartmentPropertyReviewsKeyset({
            apartmentId: apartment.id,
            cursor: page1.nextCursor ?? undefined,
            limit: 1,
          });
          expect(page2.items.map((item) => item.review_id)).toEqual([
            review1.review_id,
          ]);
          expect(page2.nextCursor).toBeNull();

          // My reviews & moderation filters
          const myReviews = await repo.findMyPropertyReviewsKeyset({
            reviewerUserId: tenant1.user_id,
            apartmentId: apartment.id,
            limit: 10,
          });
          expect(myReviews.items.map((item) => item.review_id)).toEqual([
            review1.review_id,
          ]);

          const modReviews = await repo.findModerationPropertyReviewsKeyset({
            apartmentId: apartment.id,
            minRating: 4,
            maxRating: 5,
            limit: 10,
          });
          expect(modReviews.items.map((item) => item.review_id)).toEqual([
            review1.review_id,
          ]);

          // Update review2 rating and verify trigger resyncs apartments.rating
          await repo.updatePropertyReview({
            reviewId: review2.review_id,
            cleanlinessRating: 5,
            conditionRating: 5,
            accuracyRating: 5,
            noiseRating: 5,
            rating: 5.0,
            comment: null,
          });

          const aptAfterUpdate = await tx.apartments.findUniqueOrThrow({
            where: { id: apartment.id },
            select: { rating: true },
          });
          expect(Number(aptAfterUpdate.rating)).toBe(4.75);

          // Unique constraint uq_property_reviews_contract
          await tx.$executeRawUnsafe('SAVEPOINT sp_unique_contract');
          await expect(
            repo.createPropertyReview({
              contractId: contract1.id,
              rating: 4.0,
              conditionRating: 4,
              accuracyRating: 4,
              cleanlinessRating: 4,
              noiseRating: 4,
            }),
          ).rejects.toMatchObject({
            code: 'PROPERTY_REVIEW_ALREADY_EXISTS',
            category: 'CONFLICT',
          });
          await tx.$executeRawUnsafe(
            'ROLLBACK TO SAVEPOINT sp_unique_contract',
          );

          // CHECK constraints on rating and sub-ratings
          await tx.$executeRawUnsafe('SAVEPOINT sp_check_subrating');
          await expect(
            repo.updatePropertyReview({
              reviewId: review1.review_id,
              conditionRating: 6,
            }),
          ).rejects.toMatchObject({
            code: 'INVALID_CONDITION_RATING',
            category: 'VALIDATION',
          });
          await tx.$executeRawUnsafe(
            'ROLLBACK TO SAVEPOINT sp_check_subrating',
          );

          await tx.$executeRawUnsafe('SAVEPOINT sp_check_rating');
          await expect(
            repo.updatePropertyReview({
              reviewId: review1.review_id,
              rating: 5.5,
            }),
          ).rejects.toMatchObject({
            code: 'INVALID_RATING',
            category: 'VALIDATION',
          });
          await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT sp_check_rating');

          // ON DELETE RESTRICT on contracts while property_reviews exists
          await tx.$executeRawUnsafe('SAVEPOINT sp_restrict_contract');
          await expect(
            tx.contracts.delete({ where: { id: contract1.id } }),
          ).rejects.toThrow();
          await tx.$executeRawUnsafe(
            'ROLLBACK TO SAVEPOINT sp_restrict_contract',
          );

          // Deleting all reviews resets apartments.rating back to NULL
          await repo.deletePropertyReview(review1.review_id);
          await repo.deletePropertyReview(review2.review_id);

          const aptAfterDeleteAll = await tx.apartments.findUniqueOrThrow({
            where: { id: apartment.id },
            select: { rating: true },
          });
          expect(aptAfterDeleteAll.rating).toBeNull();

          throw new RollbackTransactionSignal();
        },
        { maxWait: 5000, timeout: 15000 },
      );
    } catch (error: unknown) {
      if (!(error instanceof RollbackTransactionSignal)) {
        throw error;
      }
    }
  });
});
