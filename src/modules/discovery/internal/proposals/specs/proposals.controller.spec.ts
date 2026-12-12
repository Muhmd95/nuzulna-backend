import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type {
  CreateProposalDto,
  ListMyProposalsQueryDto,
  ListPostProposalsQueryDto,
} from '../dto/proposals.dto.js';
import { ProposalsController } from '../proposals.controller.js';
import type { ProposalsService } from '../proposals.service.js';

const LANDLORD: AuthenticatedUser = {
  userId: '10',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'landlord',
  roles: ['landlord'],
};

const USER: AuthenticatedUser = {
  userId: '42',
  sessionId: '22222222-2222-4222-8222-222222222222',
  roleType: 'standard',
  roles: ['standard'],
};

describe('ProposalsController', () => {
  it('delegates create, listMy, listPost, and withdraw endpoints to ProposalsService', async () => {
    const serviceMock = {
      createProposal: vi.fn(),
      listMyProposals: vi.fn(),
      listPostProposals: vi.fn(),
      withdrawProposal: vi.fn(),
    };
    const controller = new ProposalsController(
      serviceMock as unknown as ProposalsService,
    );

    const createDto = {
      post_id: '15',
      listing_id: '77',
      proposed_rent: 4500,
    } as CreateProposalDto;
    const myQuery = {
      status: 'submitted',
      limit: 20,
    } as ListMyProposalsQueryDto;
    const postQuery = { limit: 20 } as ListPostProposalsQueryDto;

    await controller.createProposal(LANDLORD, createDto);
    await controller.listMyProposals(LANDLORD, myQuery);
    await controller.listPostProposals(USER, { postId: '15' }, postQuery);
    await controller.withdrawProposal(LANDLORD, { proposalId: '33' });

    expect(serviceMock.createProposal).toHaveBeenCalledWith(
      LANDLORD,
      createDto,
    );
    expect(serviceMock.listMyProposals).toHaveBeenCalledWith(LANDLORD, myQuery);
    expect(serviceMock.listPostProposals).toHaveBeenCalledWith(
      USER,
      '15',
      postQuery,
    );
    expect(serviceMock.withdrawProposal).toHaveBeenCalledWith(LANDLORD, '33');
  });
});
