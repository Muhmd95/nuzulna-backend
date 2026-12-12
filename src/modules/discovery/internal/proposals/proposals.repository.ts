import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { parsePrismaError } from '../../../../platform/database/prisma-error.mapper.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type {
  CreateProposalInput,
  ListLandlordProposalsInput,
  ListPostProposalsInput,
  ProposalKeysetCursorInput,
  ProposalKeysetPageResult,
  ProposalRecord,
} from './proposals.types.js';

const PROPOSAL_SELECT = {
  id: true,
  post_id: true,
  landlord_id: true,
  listing_id: true,
  proposed_rent: true,
  message: true,
  status: true,
  created_at: true,
  updated_at: true,
} as const satisfies Prisma.accommodation_proposalsSelect;

/** Persistence layer for `accommodation_proposals`. */
@Injectable()
export class ProposalsRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  async createProposal(input: CreateProposalInput): Promise<ProposalRecord> {
    try {
      return await this.prisma.accommodation_proposals.create({
        data: {
          post_id: input.postId,
          landlord_id: input.landlordId,
          listing_id: input.listingId,
          proposed_rent: input.proposedRent,
          ...(input.message !== undefined ? { message: input.message } : {}),
        },
        select: PROPOSAL_SELECT,
      });
    } catch (error: unknown) {
      mapProposalsPersistenceError(error);
    }
  }

  async findProposalById(proposalId: bigint): Promise<ProposalRecord | null> {
    try {
      return await this.prisma.accommodation_proposals.findUnique({
        where: { id: proposalId },
        select: PROPOSAL_SELECT,
      });
    } catch (error: unknown) {
      mapProposalsPersistenceError(error);
    }
  }

  async findProposalsByPostKeyset(
    input: ListPostProposalsInput,
  ): Promise<ProposalKeysetPageResult<ProposalRecord>> {
    try {
      const filters: Prisma.accommodation_proposalsWhereInput[] = [
        { post_id: input.postId },
      ];

      if (input.status !== undefined) {
        filters.push({ status: input.status });
      }
      if (input.cursor) {
        filters.push(buildCreatedAtKeysetWhere(input.cursor));
      }

      const rows = await this.prisma.accommodation_proposals.findMany({
        where: { AND: filters },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        take: input.limit + 1,
        select: PROPOSAL_SELECT,
      });

      return toCreatedAtKeysetPageResult(rows, input.limit);
    } catch (error: unknown) {
      mapProposalsPersistenceError(error);
    }
  }

  async findProposalsByLandlordKeyset(
    input: ListLandlordProposalsInput,
  ): Promise<ProposalKeysetPageResult<ProposalRecord>> {
    try {
      const filters: Prisma.accommodation_proposalsWhereInput[] = [
        { landlord_id: input.landlordId },
      ];

      if (input.status !== undefined) {
        filters.push({ status: input.status });
      }
      if (input.postId !== undefined) {
        filters.push({ post_id: input.postId });
      }
      if (input.cursor) {
        filters.push(buildCreatedAtKeysetWhere(input.cursor));
      }

      const rows = await this.prisma.accommodation_proposals.findMany({
        where: { AND: filters },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        take: input.limit + 1,
        select: PROPOSAL_SELECT,
      });

      return toCreatedAtKeysetPageResult(rows, input.limit);
    } catch (error: unknown) {
      mapProposalsPersistenceError(error);
    }
  }

  async withdrawProposal(proposalId: bigint): Promise<ProposalRecord> {
    try {
      return await this.prisma.accommodation_proposals.update({
        where: { id: proposalId },
        data: { status: 'withdrawn' },
        select: PROPOSAL_SELECT,
      });
    } catch (error: unknown) {
      mapProposalsPersistenceError(error);
    }
  }
}

function buildCreatedAtKeysetWhere(cursor: ProposalKeysetCursorInput): {
  readonly OR: [
    { readonly created_at: { readonly lt: Date } },
    { readonly created_at: Date; readonly id: { readonly lt: bigint } },
  ];
} {
  return {
    OR: [
      { created_at: { lt: cursor.afterCreatedAt } },
      {
        created_at: cursor.afterCreatedAt,
        id: { lt: cursor.afterId },
      },
    ],
  };
}

function toCreatedAtKeysetPageResult<
  TRecord extends { readonly created_at: Date; readonly id: bigint },
>(rows: readonly TRecord[], limit: number): ProposalKeysetPageResult<TRecord> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const lastItem = items[items.length - 1];

  return {
    items,
    nextCursor:
      hasMore && lastItem
        ? { afterCreatedAt: lastItem.created_at, afterId: lastItem.id }
        : null,
  };
}

function mapProposalsPersistenceError(error: unknown): never {
  if (error instanceof DomainError) {
    throw error;
  }

  const dbError = parsePrismaError(error);
  if (!dbError) {
    throw error;
  }

  if (dbError.kind === 'NOT_FOUND') {
    throw DomainError.notFound(
      'PROPOSAL_NOT_FOUND',
      'Accommodation proposal not found.',
    );
  }

  if (dbError.kind === 'UNIQUE') {
    if (
      dbError.target.includes('uq_accommodation_proposals_active_post_listing')
    ) {
      throw DomainError.conflict(
        'PROPOSAL_ALREADY_EXISTS',
        'An active proposal for this listing already exists on this post.',
        { field: 'listing_id' },
      );
    }
    throw DomainError.conflict(
      'PROPOSAL_CONFLICT',
      'Proposal conflicts with an existing record.',
    );
  }

  if (dbError.kind === 'FOREIGN_KEY') {
    if (dbError.target.includes('fk_accommodation_proposals_post')) {
      throw DomainError.notFound(
        'POST_NOT_FOUND',
        'Housing-wanted post not found.',
      );
    }
    if (dbError.target.includes('fk_accommodation_proposals_landlord')) {
      throw DomainError.notFound(
        'LANDLORD_NOT_FOUND',
        'Landlord profile not found.',
      );
    }
    if (dbError.target.includes('fk_accommodation_proposals_listing')) {
      throw DomainError.notFound('LISTING_NOT_FOUND', 'Listing not found.');
    }
    throw DomainError.notFound(
      'RESOURCE_NOT_FOUND',
      'Referenced record was not found.',
    );
  }

  if (dbError.kind === 'CHECK') {
    if (dbError.target.includes('chk_accommodation_proposals_rent')) {
      throw DomainError.validation(
        'INVALID_PROPOSED_RENT',
        'proposed_rent cannot be negative.',
        { field: 'proposed_rent' },
      );
    }
    throw DomainError.validation(
      'CONSTRAINT_VIOLATION',
      'Input violates database constraints.',
    );
  }

  throw error;
}
