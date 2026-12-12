import type {
  Prisma,
  proposal_status,
} from '../../../../generated/prisma/client.js';

export interface ProposalKeysetCursorInput {
  readonly afterCreatedAt: Date;
  readonly afterId: bigint;
}

export interface ProposalKeysetPageResult<TRecord> {
  readonly items: readonly TRecord[];
  readonly nextCursor: ProposalKeysetCursorInput | null;
}

// =========================================================
// Repository Inputs (camelCase)
// =========================================================

export interface CreateProposalInput {
  readonly postId: bigint;
  readonly landlordId: bigint;
  readonly listingId: bigint;
  readonly proposedRent: number;
  readonly message?: string | undefined;
}

export interface ListPostProposalsInput {
  readonly postId: bigint;
  readonly status?: proposal_status | undefined;
  readonly cursor?: ProposalKeysetCursorInput | undefined;
  readonly limit: number;
}

export interface ListLandlordProposalsInput {
  readonly landlordId: bigint;
  readonly status?: proposal_status | undefined;
  readonly postId?: bigint | undefined;
  readonly cursor?: ProposalKeysetCursorInput | undefined;
  readonly limit: number;
}

// =========================================================
// Repository Projected Records (snake_case)
// =========================================================

export interface ProposalRecord {
  readonly id: bigint;
  readonly post_id: bigint;
  readonly landlord_id: bigint;
  readonly listing_id: bigint;
  readonly proposed_rent: Prisma.Decimal;
  readonly message: string | null;
  readonly status: proposal_status;
  readonly created_at: Date;
  readonly updated_at: Date;
}
