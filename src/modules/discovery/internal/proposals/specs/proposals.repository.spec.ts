import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../../../platform/database/prisma.service.js';
import { ProposalsRepository } from '../proposals.repository.js';

describe('ProposalsRepository', () => {
  it('creates, queries by post/landlord with keyset cursors, and withdraws proposals', async () => {
    const cursorDate = new Date('2026-12-12T10:00:00.000Z');
    const create = vi.fn().mockResolvedValue({ id: 33n });
    const findUnique = vi.fn().mockResolvedValue({ id: 33n });
    const findMany = vi.fn().mockResolvedValue([
      { id: 33n, created_at: new Date('2026-12-12T09:00:00.000Z') },
      { id: 32n, created_at: new Date('2026-12-12T08:00:00.000Z') },
    ]);
    const update = vi.fn().mockResolvedValue({ id: 33n, status: 'withdrawn' });

    const repo = new ProposalsRepository({
      accommodation_proposals: { create, findUnique, findMany, update },
    } as unknown as PrismaService);

    await repo.createProposal({
      postId: 15n,
      landlordId: 10n,
      listingId: 77n,
      proposedRent: 4500,
      message: 'Near metro',
    });
    expect(create).toHaveBeenCalledWith({
      data: {
        post_id: 15n,
        landlord_id: 10n,
        listing_id: 77n,
        proposed_rent: 4500,
        message: 'Near metro',
      },
      select: expect.objectContaining({ id: true, status: true }),
    });

    await repo.findProposalById(33n);
    expect(findUnique).toHaveBeenCalledWith({
      where: { id: 33n },
      select: expect.objectContaining({ id: true, post_id: true }),
    });

    const postPage = await repo.findProposalsByPostKeyset({
      postId: 15n,
      status: 'submitted',
      cursor: { afterCreatedAt: cursorDate, afterId: 40n },
      limit: 1,
    });
    expect(findMany).toHaveBeenCalledWith({
      where: {
        AND: [
          { post_id: 15n },
          { status: 'submitted' },
          {
            OR: [
              { created_at: { lt: cursorDate } },
              { created_at: cursorDate, id: { lt: 40n } },
            ],
          },
        ],
      },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: 2,
      select: expect.objectContaining({ listing_id: true }),
    });
    expect(postPage.items).toHaveLength(1);
    expect(postPage.nextCursor).toEqual({
      afterCreatedAt: new Date('2026-12-12T09:00:00.000Z'),
      afterId: 33n,
    });

    await repo.findProposalsByLandlordKeyset({
      landlordId: 10n,
      postId: 15n,
      limit: 20,
    });
    expect(findMany).toHaveBeenLastCalledWith({
      where: {
        AND: [{ landlord_id: 10n }, { post_id: 15n }],
      },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: 21,
      select: expect.objectContaining({ landlord_id: true }),
    });

    await repo.withdrawProposal(33n);
    expect(update).toHaveBeenCalledWith({
      where: { id: 33n },
      data: { status: 'withdrawn' },
      select: expect.objectContaining({ status: true }),
    });
  });

  it('maps partial unique, foreign key, check, and not-found errors to DomainErrors', async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce({
        code: 'P2002',
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23505',
              constraint: 'uq_accommodation_proposals_active_post_listing',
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
              constraint: 'fk_accommodation_proposals_listing',
            },
          },
        },
      })
      .mockRejectedValueOnce({
        code: 'P2000',
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23514',
              constraint: 'chk_accommodation_proposals_rent',
            },
          },
        },
      });
    const update = vi.fn().mockRejectedValueOnce({ code: 'P2025' });

    const repo = new ProposalsRepository({
      accommodation_proposals: { create, update },
    } as unknown as PrismaService);

    await expect(
      repo.createProposal({
        postId: 15n,
        landlordId: 10n,
        listingId: 77n,
        proposedRent: 4500,
      }),
    ).rejects.toMatchObject({
      code: 'PROPOSAL_ALREADY_EXISTS',
      category: 'CONFLICT',
    });

    await expect(
      repo.createProposal({
        postId: 15n,
        landlordId: 10n,
        listingId: 999n,
        proposedRent: 4500,
      }),
    ).rejects.toMatchObject({
      code: 'LISTING_NOT_FOUND',
      category: 'NOT_FOUND',
    });

    await expect(
      repo.createProposal({
        postId: 15n,
        landlordId: 10n,
        listingId: 77n,
        proposedRent: -1,
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_PROPOSED_RENT',
      category: 'VALIDATION',
    });

    await expect(repo.withdrawProposal(999n)).rejects.toMatchObject({
      code: 'PROPOSAL_NOT_FOUND',
      category: 'NOT_FOUND',
    });
  });
});
