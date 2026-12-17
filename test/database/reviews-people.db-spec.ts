import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigurationService } from '../../src/platform/configuration/configuration.service.js';
import { PrismaService } from '../../src/platform/database/prisma.service.js';
import { PeopleReviewsRepository } from '../../src/modules/reviews/internal/people-reviews/people-reviews.repository.js';
import { unique, uniqueNationalId } from './support/db.js';

class RollbackTransactionSignal extends Error {
  constructor() {
    super('ROLLBACK_TEST_TRANSACTION');
  }
}

describe('PeopleReviewsRepository (PostgreSQL)', () => {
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

  it('persists person_reviews, syncs profiles.rating_value via trigger, enforces constraints, and paginates via keyset inside a rolled-back transaction', async () => {
    try {
      await prisma.$transaction(
        async (tx) => {
          const landlordSuffix = unique('pr_landlord');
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

          const createStandardUser = async (prefix: string, name: string) => {
            const suffix = unique(prefix);
            const user = await tx.users.create({
              data: {
                user_name: suffix,
                email: `${suffix}@example.test`,
                national_id: uniqueNationalId(),
                role_type: 'standard',
                account_status: 'active',
              },
              select: { user_id: true },
            });
            await tx.profiles.create({
              data: {
                user_id: user.user_id,
                display_name: name,
              },
            });
            return user.user_id;
          };

          const reviewerAId = await createStandardUser(
            'pr_rev_a',
            'Reviewer A',
          );
          const reviewerBId = await createStandardUser(
            'pr_rev_b',
            'Reviewer B',
          );
          const reviewedUserId = await createStandardUser(
            'pr_target',
            'Reviewed User',
          );

          const apartment = await tx.apartments.create({
            data: {
              landlord_id: landlord.user_id,
              neighborhood: 'Maadi',
              city: 'Cairo',
              street_address: '15 Degla St',
              latitude: 29.96,
              longitude: 31.25,
              floor_number: 2,
              total_area_m2: 120,
              bedroom_count: 3,
              bathroom_count: 2,
            },
            select: { id: true },
          });

          await tx.rooms.createMany({
            data: [
              { apartment_id: apartment.id, room_number: 1, area_m2: 15 },
              { apartment_id: apartment.id, room_number: 2, area_m2: 16 },
              { apartment_id: apartment.id, room_number: 3, area_m2: 17 },
            ],
          });

          const listing1 = await tx.listings.create({
            data: {
              apartment_id: apartment.id,
              room_number: 1,
              title: 'Room 1',
              rental_mode: 'rooms',
              description: 'Room 1 desc',
              rent: 4000,
              deposit: 4000,
            },
            select: { id: true },
          });

          const listing2 = await tx.listings.create({
            data: {
              apartment_id: apartment.id,
              room_number: 2,
              title: 'Room 2',
              rental_mode: 'rooms',
              description: 'Room 2 desc',
              rent: 4200,
              deposit: 4200,
            },
            select: { id: true },
          });

          const listing3 = await tx.listings.create({
            data: {
              apartment_id: apartment.id,
              room_number: 3,
              title: 'Room 3',
              rental_mode: 'rooms',
              description: 'Room 3 desc',
              rent: 4500,
              deposit: 4500,
            },
            select: { id: true },
          });

          const createCompletedContract = async (
            userId: bigint,
            listingId: bigint,
            startIso: string,
            endIso: string,
          ) => {
            const app = await tx.rental_applications.create({
              data: {
                user_id: userId,
                listing_id: listingId,
                status: 'approved',
                requested_start: new Date(startIso),
                requested_end: new Date(endIso),
              },
              select: { id: true },
            });
            const contract = await tx.contracts.create({
              data: {
                rental_application_id: app.id,
                status: 'completed',
                planned_start: new Date(startIso),
                planned_end: new Date(endIso),
                deposit_amount: 4000,
                agreed_rent: 4000,
                contract_terms: 'Standard co-living terms',
              },
              select: { id: true },
            });
            return contract.id;
          };

          const contractA1 = await createCompletedContract(
            reviewerAId,
            listing1.id,
            '2026-01-01T00:00:00.000Z',
            '2026-04-01T00:00:00.000Z',
          );
          const contractA2 = await createCompletedContract(
            reviewerAId,
            listing3.id,
            '2026-05-01T00:00:00.000Z',
            '2026-08-01T00:00:00.000Z',
          );
          const contractB1 = await createCompletedContract(
            reviewerBId,
            listing2.id,
            '2026-01-15T00:00:00.000Z',
            '2026-03-15T00:00:00.000Z',
          );

          const repo = new PeopleReviewsRepository(
            tx as unknown as PrismaService,
          );

          // 1. Create first review (rating 4.5) and verify derived ownership + profile trigger sync
          const review1 = await repo.createPersonReview({
            reviewedUserId,
            contractId: contractA1,
            rating: 4.5,
            communicationRating: 5,
            respectRating: 4,
            cleanlinessRating: 4,
            rulesAdherenceRating: 5,
            comment: 'Great roommate in Q1.',
          });
          expect(review1.contracts.rental_applications.user_id).toBe(
            reviewerAId,
          );
          expect(
            review1.contracts.rental_applications.listings.apartment_id,
          ).toBe(apartment.id);

          const profileAfterOne = await tx.profiles.findUniqueOrThrow({
            where: { user_id: reviewedUserId },
            select: { rating_value: true },
          });
          expect(Number(profileAfterOne.rating_value)).toBe(4.5);

          // 2. Create second review (rating 3.5) and verify average sync (4.00)
          const review2 = await repo.createPersonReview({
            reviewedUserId,
            contractId: contractB1,
            rating: 3.5,
            communicationRating: 3,
            respectRating: 4,
            cleanlinessRating: 3,
            rulesAdherenceRating: 4,
            comment: 'Decent stay.',
          });

          const profileAfterTwo = await tx.profiles.findUniqueOrThrow({
            where: { user_id: reviewedUserId },
            select: { rating_value: true },
          });
          expect(Number(profileAfterTwo.rating_value)).toBe(4);

          // 3. Create third review by reviewerA on contractA2 for keyset & my-reviews testing
          const review3 = await repo.createPersonReview({
            reviewedUserId,
            contractId: contractA2,
            rating: 4.0,
            communicationRating: 4,
            respectRating: 4,
            cleanlinessRating: 4,
            rulesAdherenceRating: 4,
          });

          // 4. Enforce uq_person_reviews_target_contract (SAVEPOINT)
          await tx.$executeRawUnsafe('SAVEPOINT sp_unique_target_contract');
          await expect(
            repo.createPersonReview({
              reviewedUserId,
              contractId: contractA1,
              rating: 5.0,
              communicationRating: 5,
              respectRating: 5,
              cleanlinessRating: 5,
              rulesAdherenceRating: 5,
            }),
          ).rejects.toMatchObject({
            code: 'PERSON_REVIEW_ALREADY_EXISTS',
            category: 'CONFLICT',
          });
          await tx.$executeRawUnsafe(
            'ROLLBACK TO SAVEPOINT sp_unique_target_contract',
          );

          // 5. Enforce CHECK constraints on sub-ratings and overall rating (SAVEPOINT)
          await tx.$executeRawUnsafe('SAVEPOINT sp_check_subrating');
          await expect(
            repo.createPersonReview({
              reviewedUserId,
              contractId: contractB1,
              rating: 4.0,
              communicationRating: 6,
              respectRating: 4,
              cleanlinessRating: 4,
              rulesAdherenceRating: 4,
            }),
          ).rejects.toMatchObject({
            code: 'INVALID_REVIEW_RATING',
            category: 'VALIDATION',
          });
          await tx.$executeRawUnsafe(
            'ROLLBACK TO SAVEPOINT sp_check_subrating',
          );

          await tx.$executeRawUnsafe('SAVEPOINT sp_check_overall_rating');
          await expect(
            repo.createPersonReview({
              reviewedUserId,
              contractId: contractB1,
              rating: 5.5,
              communicationRating: 5,
              respectRating: 5,
              cleanlinessRating: 5,
              rulesAdherenceRating: 5,
            }),
          ).rejects.toMatchObject({
            code: 'INVALID_REVIEW_RATING',
            category: 'VALIDATION',
          });
          await tx.$executeRawUnsafe(
            'ROLLBACK TO SAVEPOINT sp_check_overall_rating',
          );

          // 6. Enforce ON DELETE RESTRICT on contracts (SAVEPOINT)
          await tx.$executeRawUnsafe('SAVEPOINT sp_contract_restrict');
          await expect(
            tx.contracts.delete({ where: { id: contractA1 } }),
          ).rejects.toThrow();
          await tx.$executeRawUnsafe(
            'ROLLBACK TO SAVEPOINT sp_contract_restrict',
          );

          // 7. Keyset pagination (same created_at inside transaction -> review_id DESC tie-breaker)
          const page1 = await repo.findUserPersonReviewsKeyset({
            reviewedUserId,
            limit: 2,
          });
          expect(page1.items.map((r) => r.review_id)).toEqual([
            review3.review_id,
            review2.review_id,
          ]);
          expect(page1.nextCursor).not.toBeNull();

          const page2 = await repo.findUserPersonReviewsKeyset({
            reviewedUserId,
            cursor: page1.nextCursor ?? undefined,
            limit: 2,
          });
          expect(page2.items.map((r) => r.review_id)).toEqual([
            review1.review_id,
          ]);
          expect(page2.nextCursor).toBeNull();

          // 8. My reviews and Moderation filters
          const myReviews = await repo.findMyPersonReviewsKeyset({
            authorUserId: reviewerAId,
            reviewedUserId,
            limit: 10,
          });
          expect(myReviews.items.map((r) => r.review_id)).toEqual([
            review3.review_id,
            review1.review_id,
          ]);

          const modFiltered = await repo.findModerationPersonReviewsKeyset({
            reviewerUserId: reviewerBId,
            minRating: 3.0,
            maxRating: 3.8,
            limit: 10,
          });
          expect(modFiltered.items.map((r) => r.review_id)).toEqual([
            review2.review_id,
          ]);

          // 9. Aggregate summary check
          const summary = await repo.getUserRatingSummary(reviewedUserId);
          expect(summary.review_count).toBe(3);
          expect(Number(summary.average_rating)).toBe(4);

          // 10. Update review rating and verify profile trigger resyncs
          await repo.updatePersonReview({
            reviewId: review2.review_id,
            rating: 5.0,
            communicationRating: 5,
            respectRating: 5,
            cleanlinessRating: 5,
            rulesAdherenceRating: 5,
          });
          const profileAfterUpdate = await tx.profiles.findUniqueOrThrow({
            where: { user_id: reviewedUserId },
            select: { rating_value: true },
          });
          // (4.5 + 5.0 + 4.0) / 3 = 4.50
          expect(Number(profileAfterUpdate.rating_value)).toBe(4.5);

          // 11. Delete all reviews and verify profile trigger resets rating_value to NULL
          await repo.deletePersonReview(review1.review_id);
          await repo.deletePersonReview(review2.review_id);
          await repo.deletePersonReview(review3.review_id);

          const profileAfterDeleteAll = await tx.profiles.findUniqueOrThrow({
            where: { user_id: reviewedUserId },
            select: { rating_value: true },
          });
          expect(profileAfterDeleteAll.rating_value).toBeNull();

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
