import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigurationService } from '../../src/platform/configuration/configuration.service.js';
import { PrismaService } from '../../src/platform/database/prisma.service.js';
import { PostsRepository } from '../../src/modules/discovery/internal/posts/posts.repository.js';
import { ProposalsRepository } from '../../src/modules/discovery/internal/proposals/proposals.repository.js';
import { InventoryRepository } from '../../src/modules/properties/internal/inventory/inventory.repository.js';
import { ListingsRepository } from '../../src/modules/properties/internal/listings/listings.repository.js';
import { unique, uniqueNationalId } from './support/db.js';

class RollbackTransactionSignal extends Error {
  constructor() {
    super('ROLLBACK_TEST_TRANSACTION');
  }
}

describe('ProposalsRepository (PostgreSQL)', () => {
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

  it('persists proposals, enforces active post-listing uniqueness & rent check, and allows re-proposing after withdrawal', async () => {
    try {
      await prisma.$transaction(
        async (tx) => {
          const landlordSuffix = unique('prop_landlord');
          const landlordUser = await tx.users.create({
            data: {
              user_name: landlordSuffix,
              email: `${landlordSuffix}@example.test`,
              national_id: uniqueNationalId(),
              role_type: 'landlord',
              account_status: 'active',
              landlords: {
                create: {
                  owner_type: 'individual',
                  business_phone: '+201000000010',
                },
              },
            },
            select: { user_id: true },
          });

          const seekerSuffix = unique('prop_seeker');
          const seekerUser = await tx.users.create({
            data: {
              user_name: seekerSuffix,
              email: `${seekerSuffix}@example.test`,
              national_id: uniqueNationalId(),
              role_type: 'standard',
              account_status: 'active',
            },
            select: { user_id: true },
          });

          const txPrisma = tx as unknown as PrismaService;
          const inventoryRepo = new InventoryRepository(txPrisma);
          const listingsRepo = new ListingsRepository(txPrisma);
          const postsRepo = new PostsRepository(txPrisma);
          const proposalsRepo = new ProposalsRepository(txPrisma);

          const apt = await inventoryRepo.createApartment({
            landlordId: landlordUser.user_id,
            neighborhood: 'Dokki',
            city: 'Giza',
            streetAddress: '10 Tahrir St',
            latitude: 30.03,
            longitude: 31.21,
            floorNumber: 4,
            totalAreaM2: 110,
            bedroomCount: 2,
            bathroomCount: 1,
            furnished: true,
          });

          const req = await tx.verification_requests.create({
            data: { apartment_id: apt.id, status: 'completed' },
            select: { id: true },
          });
          await tx.apartment_verifications.create({
            data: {
              request_id: req.id,
              verification_date: new Date(),
              result: 'passed',
            },
          });

          const listing = await listingsRepo.createListing({
            apartmentId: apt.id,
            title: 'Furnished Dokki Apartment',
            rentalMode: 'whole',
            description: 'Bright 2BR near metro',
            rent: 8000,
            deposit: 8000,
            paymentFrequency: 'monthly',
            publishedAt: new Date('2026-12-10T10:00:00.000Z'),
          });

          const post = await postsRepo.createPost({
            authorUserId: seekerUser.user_id,
            title: 'Need flat in Dokki',
            city: 'Giza',
            desiredRentalMode: 'whole',
            budgetMax: 9000,
            desiredStart: new Date('2027-01-01T00:00:00.000Z'),
          });

          const proposal = await proposalsRepo.createProposal({
            postId: post.id,
            landlordId: landlordUser.user_id,
            listingId: listing.id,
            proposedRent: 8000,
            message: 'Available for immediate move-in.',
          });
          expect(proposal.status).toBe('submitted');

          // Duplicate active proposal for same (post_id, listing_id) fails
          await tx.$executeRawUnsafe('SAVEPOINT sp_dup_proposal');
          await expect(
            proposalsRepo.createProposal({
              postId: post.id,
              landlordId: landlordUser.user_id,
              listingId: listing.id,
              proposedRent: 7800,
            }),
          ).rejects.toMatchObject({
            code: 'PROPOSAL_ALREADY_EXISTS',
            category: 'CONFLICT',
          });
          await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT sp_dup_proposal');

          // Negative proposed_rent fails check constraint
          await tx.$executeRawUnsafe('SAVEPOINT sp_neg_rent');
          await expect(
            proposalsRepo.createProposal({
              postId: post.id,
              landlordId: landlordUser.user_id,
              listingId: listing.id,
              proposedRent: -50,
            }),
          ).rejects.toMatchObject({
            code: 'INVALID_PROPOSED_RENT',
            category: 'VALIDATION',
          });
          await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT sp_neg_rent');

          // Withdraw then re-propose succeeds under partial unique index
          const withdrawn = await proposalsRepo.withdrawProposal(proposal.id);
          expect(withdrawn.status).toBe('withdrawn');

          const reProposed = await proposalsRepo.createProposal({
            postId: post.id,
            landlordId: landlordUser.user_id,
            listingId: listing.id,
            proposedRent: 7600,
            message: 'Updated lower offer',
          });
          expect(reProposed.status).toBe('submitted');

          const postProposals = await proposalsRepo.findProposalsByPostKeyset({
            postId: post.id,
            status: 'submitted',
            limit: 10,
          });
          expect(postProposals.items.map((item) => item.id)).toEqual([
            reProposed.id,
          ]);

          const landlordProposals =
            await proposalsRepo.findProposalsByLandlordKeyset({
              landlordId: landlordUser.user_id,
              limit: 10,
            });
          expect(landlordProposals.items).toHaveLength(2);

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
