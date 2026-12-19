import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { NOTIFICATION_EVENTS } from '../../../../platform/notifications/notification-events.types.js';
import { NotificationEventPublisher } from '../../../../platform/notifications/notification-event.publisher.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type {
  AuthenticatedUser,
  AuthUserRole,
} from '../../../identity/public/auth.types.js';
import { PropertiesFacade } from '../../../properties/properties.facade.js';
import type { PublicProposalListingSummary } from '../../../properties/public/properties.types.js';
import { PostsService } from '../posts/posts.service.js';
import {
  ListProposalsResponseDto,
  ProposalResponseDto,
  type CreateProposalDto,
  type ListMyProposalsQueryDto,
  type ListPostProposalsQueryDto,
  type ListPublicPostProposalsQueryDto,
} from './dto/proposals.dto.js';
import { ProposalsRepository } from './proposals.repository.js';
import type {
  ProposalKeysetCursorInput,
  ProposalRecord,
} from './proposals.types.js';

/** Manages landlord `PROPOSAL` records responding to customer housing-wanted posts. */
@Injectable()
export class ProposalsService {
  constructor(
    @Inject(ProposalsRepository)
    private readonly repository: ProposalsRepository,
    @Inject(PostsService)
    private readonly postsService: PostsService,
    @Inject(PropertiesFacade)
    private readonly propertiesFacade: PropertiesFacade,
    @Inject(Logger)
    private readonly logger: Logger,
    @Inject(NotificationEventPublisher)
    private readonly notificationEvents: NotificationEventPublisher,
  ) {}

  async createProposal(
    user: AuthenticatedUser,
    dto: CreateProposalDto,
  ): Promise<ProposalResponseDto> {
    const landlordId = assertRole(user, ['landlord']);
    const listingId = parseBigIntId(dto.listing_id, 'listing_id');

    const [post, listingsMap] = await Promise.all([
      this.postsService.getPostAccessInfoForProposals(dto.post_id),
      this.propertiesFacade.getPublicListingsByIds([dto.listing_id]),
    ]);
    if (!post) {
      throw DomainError.notFound(
        'POST_NOT_FOUND',
        'Housing-wanted post not found.',
      );
    }
    if (post.status !== 'open') {
      throw DomainError.unprocessable(
        'POST_NOT_OPEN',
        'Proposals can only be submitted to open housing-wanted posts.',
      );
    }

    const listing = listingsMap.get(dto.listing_id) ?? null;
    if (!listing) {
      throw DomainError.notFound('LISTING_NOT_FOUND', 'Listing not found.');
    }
    if (listing.listingStatus !== 'published') {
      throw DomainError.unprocessable(
        'LISTING_NOT_PUBLISHED',
        'Only published listings can be proposed.',
      );
    }
    if (listing.landlordId !== user.userId) {
      throw DomainError.forbidden(
        'LISTING_ACCESS_DENIED',
        'You can only propose listings for apartments you own.',
      );
    }

    const created = await this.repository.createProposal({
      postId: post.id,
      landlordId,
      listingId,
      ...(dto.message !== undefined ? { message: dto.message } : {}),
    });

    this.logger.log(
      {
        proposalId: created.id.toString(),
        postId: dto.post_id,
        landlordId: user.userId,
        listingId: dto.listing_id,
      },
      'Accommodation proposal submitted',
    );

    await this.notificationEvents.publish(
      NOTIFICATION_EVENTS.PROPOSAL_CREATED,
      {
        proposalId: created.id.toString(),
        postId: dto.post_id,
        postAuthorUserId: post.author_user_id.toString(),
        listingTitle: listing.title,
      },
    );

    return toProposalResponseDto(created, listing);
  }

  async listPublicPostProposals(
    postIdRaw: string,
    query: ListPublicPostProposalsQueryDto,
  ): Promise<ListProposalsResponseDto> {
    const post =
      await this.postsService.getPostAccessInfoForProposals(postIdRaw);

    if (!post || post.status !== 'open') {
      throw DomainError.notFound(
        'POST_NOT_FOUND',
        'Housing-wanted post not found.',
      );
    }

    const cursor = parseKeysetCursor(query);

    const page = await this.repository.findProposalsByPostKeyset({
      postId: post.id,
      status: 'submitted',
      cursor,
      limit: query.limit,
    });

    const listingsMap = await this.loadListingsMap(page.items);

    return ListProposalsResponseDto.create({
      items: page.items.map((item) =>
        toProposalResponseDto(
          item,
          listingsMap.get(item.listing_id.toString()) ?? null,
        ),
      ),
      next_cursor: toNextCursorDto(page.nextCursor),
      has_more: page.nextCursor !== null,
    } satisfies ListProposalsResponseDto);
  }

  async listMyPostProposals(
    user: AuthenticatedUser,
    postIdRaw: string,
    query: ListPostProposalsQueryDto,
  ): Promise<ListProposalsResponseDto> {
    const callerId = assertRole(user, ['standard']);
    const post =
      await this.postsService.getPostAccessInfoForProposals(postIdRaw);

    if (!post) {
      throw DomainError.notFound(
        'POST_NOT_FOUND',
        'Housing-wanted post not found.',
      );
    }

    if (post.author_user_id !== callerId) {
      throw DomainError.forbidden(
        'POST_ACCESS_DENIED',
        'You do not have permission to view all proposals for this post.',
      );
    }

    const cursor = parseKeysetCursor(query);

    const page = await this.repository.findProposalsByPostKeyset({
      postId: post.id,
      ...(query.status !== undefined ? { status: query.status } : {}),
      cursor,
      limit: query.limit,
    });

    const listingsMap = await this.loadListingsMap(page.items);

    return ListProposalsResponseDto.create({
      items: page.items.map((item) =>
        toProposalResponseDto(
          item,
          listingsMap.get(item.listing_id.toString()) ?? null,
        ),
      ),
      next_cursor: toNextCursorDto(page.nextCursor),
      has_more: page.nextCursor !== null,
    } satisfies ListProposalsResponseDto);
  }

  async listMyProposals(
    user: AuthenticatedUser,
    query: ListMyProposalsQueryDto,
  ): Promise<ListProposalsResponseDto> {
    const landlordId = assertRole(user, ['landlord']);
    const cursor = parseKeysetCursor(query);
    const postId =
      query.post_id !== undefined
        ? parseBigIntId(query.post_id, 'post_id')
        : undefined;

    const page = await this.repository.findProposalsByLandlordKeyset({
      landlordId,
      ...(query.status !== undefined ? { status: query.status } : {}),
      ...(postId !== undefined ? { postId } : {}),
      cursor,
      limit: query.limit,
    });

    const listingsMap = await this.loadListingsMap(page.items);

    return ListProposalsResponseDto.create({
      items: page.items.map((item) =>
        toProposalResponseDto(
          item,
          listingsMap.get(item.listing_id.toString()) ?? null,
        ),
      ),
      next_cursor: toNextCursorDto(page.nextCursor),
      has_more: page.nextCursor !== null,
    } satisfies ListProposalsResponseDto);
  }

  async withdrawProposal(
    user: AuthenticatedUser,
    proposalIdRaw: string,
  ): Promise<ProposalResponseDto> {
    const landlordId = assertRole(user, ['landlord']);
    const proposalId = parseBigIntId(proposalIdRaw, 'proposalId');

    const existing = await this.repository.findProposalById(proposalId);
    if (!existing) {
      throw DomainError.notFound(
        'PROPOSAL_NOT_FOUND',
        'Accommodation proposal not found.',
      );
    }
    if (existing.landlord_id !== landlordId) {
      throw DomainError.forbidden(
        'PROPOSAL_ACCESS_DENIED',
        'You do not have permission to withdraw this proposal.',
      );
    }
    if (existing.status !== 'submitted') {
      throw DomainError.unprocessable(
        'PROPOSAL_ALREADY_WITHDRAWN',
        'Proposal is already withdrawn.',
      );
    }

    const [updated, listingsMap, post] = await Promise.all([
      this.repository.withdrawProposal(proposalId),
      this.loadListingsMap([existing]),
      this.postsService.getPostAccessInfoForProposals(
        existing.post_id.toString(),
      ),
    ]);

    this.logger.log(
      { proposalId: proposalIdRaw, landlordId: user.userId },
      'Accommodation proposal withdrawn',
    );

    const listing = listingsMap.get(updated.listing_id.toString()) ?? null;
    if (post) {
      await this.notificationEvents.publish(
        NOTIFICATION_EVENTS.PROPOSAL_WITHDRAWN,
        {
          proposalId: updated.id.toString(),
          postId: existing.post_id.toString(),
          postAuthorUserId: post.author_user_id.toString(),
          ...(listing ? { listingTitle: listing.title } : {}),
        },
      );
    }

    return toProposalResponseDto(updated, listing);
  }

  private async loadListingsMap(
    proposals: readonly ProposalRecord[],
  ): Promise<ReadonlyMap<string, PublicProposalListingSummary>> {
    if (proposals.length === 0) {
      return new Map();
    }
    const listingIds = proposals.map((proposal) =>
      proposal.listing_id.toString(),
    );
    return this.propertiesFacade.getPublicListingsByIds(listingIds);
  }
}

function parsePositiveUserId(userId: string): bigint {
  return BigInt(userId);
}

function parseBigIntId(raw: string, fieldName: string): bigint {
  if (!/^[1-9]\d*$/.test(raw)) {
    throw DomainError.validation(
      'INVALID_ID',
      `${fieldName} must be a positive integer string.`,
      { field: fieldName },
    );
  }
  return BigInt(raw);
}

function hasAnyRole(
  user: AuthenticatedUser,
  allowedRoles: readonly AuthUserRole[],
): boolean {
  return (
    allowedRoles.includes(user.roleType) ||
    user.roles.some((role) => allowedRoles.includes(role))
  );
}

function assertRole(
  user: AuthenticatedUser,
  allowedRoles: readonly AuthUserRole[],
): bigint {
  const callerId = parsePositiveUserId(user.userId);
  if (!hasAnyRole(user, allowedRoles)) {
    throw DomainError.forbidden(
      'INSUFFICIENT_ROLE',
      'You do not have permission to perform this action.',
    );
  }
  return callerId;
}

function parseKeysetCursor(query: {
  readonly after_created_at?: string | undefined;
  readonly after_id?: string | undefined;
}): ProposalKeysetCursorInput | undefined {
  if (query.after_created_at === undefined || query.after_id === undefined) {
    return undefined;
  }
  return {
    afterCreatedAt: new Date(query.after_created_at),
    afterId: parseBigIntId(query.after_id, 'after_id'),
  };
}

function toNextCursorDto(cursor: ProposalKeysetCursorInput | null): {
  readonly after_created_at: string;
  readonly after_id: string;
} | null {
  if (!cursor) {
    return null;
  }
  return {
    after_created_at: cursor.afterCreatedAt.toISOString(),
    after_id: cursor.afterId.toString(),
  };
}

function toProposalResponseDto(
  record: ProposalRecord,
  listing: PublicProposalListingSummary | null,
): ProposalResponseDto {
  return ProposalResponseDto.create({
    proposal_id: record.id.toString(),
    post_id: record.post_id.toString(),
    landlord_id: record.landlord_id.toString(),
    listing_id: record.listing_id.toString(),
    proposed_rent: listing ? listing.rent : null,
    message: record.message,
    status: record.status,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
    listing: listing
      ? {
          listing_id: listing.listingId,
          apartment_id: listing.apartmentId,
          room_number: listing.roomNumber,
          title: listing.title,
          rental_mode: listing.rentalMode,
          rent: listing.rent,
          deposit: listing.deposit,
          payment_frequency: listing.paymentFrequency,
          listing_status: listing.listingStatus,
          city: listing.city,
          neighborhood: listing.neighborhood,
        }
      : null,
  } satisfies ProposalResponseDto);
}
