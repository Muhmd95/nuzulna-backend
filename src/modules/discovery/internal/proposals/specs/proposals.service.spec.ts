import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import type { NotificationEventPublisher } from '../../../../../platform/notifications/notification-event.publisher.js';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type { PropertiesFacade } from '../../../../properties/properties.facade.js';
import type { PostsService } from '../../posts/posts.service.js';
import type { ProposalsRepository } from '../proposals.repository.js';
import { ProposalsService } from '../proposals.service.js';
import type { ProposalRecord } from '../proposals.types.js';

const LANDLORD: AuthenticatedUser = {
  userId: '10',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'landlord',
  roles: ['landlord'],
};

const OTHER_LANDLORD: AuthenticatedUser = {
  userId: '99',
  sessionId: '22222222-2222-4222-8222-222222222222',
  roleType: 'landlord',
  roles: ['landlord'],
};

const POST_OWNER: AuthenticatedUser = {
  userId: '42',
  sessionId: '33333333-3333-4333-8333-333333333333',
  roleType: 'standard',
  roles: ['standard'],
};

const OTHER_USER: AuthenticatedUser = {
  userId: '55',
  sessionId: '44444444-4444-4444-8444-444444444444',
  roleType: 'standard',
  roles: ['standard'],
};

function proposalRecord(
  overrides: Partial<ProposalRecord> = {},
): ProposalRecord {
  const ts = new Date('2026-12-12T10:00:00.000Z');
  return {
    id: 33n,
    post_id: 15n,
    landlord_id: 10n,
    listing_id: 77n,
    message: 'Close to metro',
    status: 'submitted',
    created_at: ts,
    updated_at: ts,
    ...overrides,
  };
}

function createSut() {
  const repositoryMock = {
    createProposal: vi.fn(),
    findProposalById: vi.fn(),
    findProposalsByPostKeyset: vi.fn(),
    findProposalsByLandlordKeyset: vi.fn(),
    withdrawProposal: vi.fn(),
  };
  const postsServiceMock = {
    getPostAccessInfoForProposals: vi.fn(),
  };
  const propertiesFacadeMock = {
    getPublicListingsByIds: vi.fn(),
  };
  const log = vi.fn();
  const logger = { log } as unknown as Logger;
  const notificationEventsMock = {
    publish: vi.fn().mockResolvedValue(undefined),
  };

  const service = new ProposalsService(
    repositoryMock as unknown as ProposalsRepository,
    postsServiceMock as unknown as PostsService,
    propertiesFacadeMock as unknown as PropertiesFacade,
    logger,
    notificationEventsMock as unknown as NotificationEventPublisher,
  );

  return {
    service,
    repositoryMock,
    postsServiceMock,
    propertiesFacadeMock,
    log,
    notificationEventsMock,
  };
}

describe('ProposalsService', () => {
  it('validates post status, listing publication, and apartment ownership before creating proposal', async () => {
    const {
      service,
      repositoryMock,
      postsServiceMock,
      propertiesFacadeMock,
      log,
    } = createSut();

    postsServiceMock.getPostAccessInfoForProposals.mockResolvedValueOnce({
      id: 15n,
      author_user_id: 42n,
      status: 'fulfilled',
    });
    propertiesFacadeMock.getPublicListingsByIds.mockResolvedValueOnce(
      new Map(),
    );
    await expect(
      service.createProposal(LANDLORD, {
        post_id: '15',
        listing_id: '77',
      }),
    ).rejects.toMatchObject({
      code: 'POST_NOT_OPEN',
      category: 'UNPROCESSABLE',
    });

    postsServiceMock.getPostAccessInfoForProposals.mockResolvedValueOnce({
      id: 15n,
      author_user_id: 42n,
      status: 'open',
    });
    propertiesFacadeMock.getPublicListingsByIds.mockResolvedValueOnce(
      new Map([
        [
          '77',
          {
            listingId: '77',
            apartmentId: '50',
            landlordId: '10',
            roomNumber: 2,
            title: 'Private Room in Dokki',
            rentalMode: 'rooms',
            rent: 4800,
            deposit: 4800,
            paymentFrequency: 'monthly',
            listingStatus: 'paused',
            city: 'Giza',
            neighborhood: 'Dokki',
          },
        ],
      ]),
    );
    await expect(
      service.createProposal(LANDLORD, {
        post_id: '15',
        listing_id: '77',
      }),
    ).rejects.toMatchObject({
      code: 'LISTING_NOT_PUBLISHED',
      category: 'UNPROCESSABLE',
    });

    postsServiceMock.getPostAccessInfoForProposals.mockResolvedValueOnce({
      id: 15n,
      author_user_id: 42n,
      status: 'open',
    });
    propertiesFacadeMock.getPublicListingsByIds.mockResolvedValueOnce(
      new Map([
        [
          '77',
          {
            listingId: '77',
            apartmentId: '50',
            landlordId: '99',
            roomNumber: 2,
            title: 'Private Room in Dokki',
            rentalMode: 'rooms',
            rent: 4800,
            deposit: 4800,
            paymentFrequency: 'monthly',
            listingStatus: 'published',
            city: 'Giza',
            neighborhood: 'Dokki',
          },
        ],
      ]),
    );
    await expect(
      service.createProposal(LANDLORD, {
        post_id: '15',
        listing_id: '77',
      }),
    ).rejects.toMatchObject({
      code: 'LISTING_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    postsServiceMock.getPostAccessInfoForProposals.mockResolvedValueOnce({
      id: 15n,
      author_user_id: 42n,
      status: 'open',
    });
    repositoryMock.createProposal.mockResolvedValueOnce(proposalRecord());
    propertiesFacadeMock.getPublicListingsByIds.mockClear();
    propertiesFacadeMock.getPublicListingsByIds.mockResolvedValueOnce(
      new Map([
        [
          '77',
          {
            listingId: '77',
            apartmentId: '50',
            landlordId: '10',
            roomNumber: 2,
            title: 'Private Room in Dokki',
            rentalMode: 'rooms',
            rent: 4800,
            deposit: 4800,
            paymentFrequency: 'monthly',
            listingStatus: 'published',
            city: 'Giza',
            neighborhood: 'Dokki',
          },
        ],
      ]),
    );

    const created = await service.createProposal(LANDLORD, {
      post_id: '15',
      listing_id: '77',
      message: 'Close to metro',
    });
    expect(propertiesFacadeMock.getPublicListingsByIds).toHaveBeenCalledTimes(
      1,
    );
    expect(created).toMatchObject({
      proposal_id: '33',
      post_id: '15',
      listing_id: '77',
      proposed_rent: 4800,
      status: 'submitted',
      listing: {
        listing_id: '77',
        title: 'Private Room in Dokki',
        city: 'Giza',
      },
    });
    expect(log).toHaveBeenCalledWith(
      { proposalId: '33', postId: '15', landlordId: '10', listingId: '77' },
      'Accommodation proposal submitted',
    );
  });

  it('exposes submitted proposals on open posts publicly and all proposals on own posts via listMyPostProposals', async () => {
    const { service, repositoryMock, postsServiceMock, propertiesFacadeMock } =
      createSut();

    postsServiceMock.getPostAccessInfoForProposals.mockResolvedValue({
      id: 15n,
      author_user_id: 42n,
      status: 'open',
    });
    repositoryMock.findProposalsByPostKeyset.mockResolvedValue({
      items: [proposalRecord()],
      nextCursor: null,
    });
    propertiesFacadeMock.getPublicListingsByIds.mockResolvedValue(new Map());

    await service.listPublicPostProposals('15', {
      limit: 20,
    });
    expect(repositoryMock.findProposalsByPostKeyset).toHaveBeenCalledWith({
      postId: 15n,
      status: 'submitted',
      limit: 20,
    });

    await service.listMyPostProposals(POST_OWNER, '15', { limit: 20 });
    expect(repositoryMock.findProposalsByPostKeyset).toHaveBeenLastCalledWith({
      postId: 15n,
      limit: 20,
    });

    await expect(
      service.listMyPostProposals(OTHER_USER, '15', { limit: 20 }),
    ).rejects.toMatchObject({
      code: 'POST_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    postsServiceMock.getPostAccessInfoForProposals.mockResolvedValueOnce({
      id: 15n,
      author_user_id: 42n,
      status: 'fulfilled',
    });
    await expect(
      service.listPublicPostProposals('15', { limit: 20 }),
    ).rejects.toMatchObject({
      code: 'POST_NOT_FOUND',
      category: 'NOT_FOUND',
    });
  });

  it('enforces landlord ownership and submitted state on withdrawProposal', async () => {
    const { service, repositoryMock, propertiesFacadeMock } = createSut();

    repositoryMock.findProposalById.mockResolvedValueOnce(proposalRecord());
    await expect(
      service.withdrawProposal(OTHER_LANDLORD, '33'),
    ).rejects.toMatchObject({
      code: 'PROPOSAL_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    repositoryMock.findProposalById.mockResolvedValueOnce(
      proposalRecord({ status: 'withdrawn' }),
    );
    await expect(
      service.withdrawProposal(LANDLORD, '33'),
    ).rejects.toMatchObject({
      code: 'PROPOSAL_ALREADY_WITHDRAWN',
      category: 'UNPROCESSABLE',
    });

    repositoryMock.findProposalById.mockResolvedValueOnce(proposalRecord());
    repositoryMock.withdrawProposal.mockResolvedValueOnce(
      proposalRecord({ status: 'withdrawn' }),
    );
    propertiesFacadeMock.getPublicListingsByIds.mockResolvedValueOnce(
      new Map(),
    );

    const withdrawn = await service.withdrawProposal(LANDLORD, '33');
    expect(withdrawn.status).toBe('withdrawn');
  });
});
