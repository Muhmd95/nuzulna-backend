import { describe, expect, it } from 'vitest';
import {
  CreateProposalSchema,
  ListMyProposalsQuerySchema,
  ListPostProposalsQuerySchema,
  ListProposalsResponseSchema,
  ListPublicPostProposalsQuerySchema,
  ProposalIdParamSchema,
  ProposalPostIdParamSchema,
} from './proposals.dto.js';

describe('Proposals DTO schemas', () => {
  it('validates route param schemas', () => {
    expect(
      ProposalIdParamSchema.safeParse({ proposalId: ' 9 ' }),
    ).toMatchObject({
      success: true,
      data: { proposalId: '9' },
    });
    expect(
      ProposalPostIdParamSchema.safeParse({ postId: ' 15 ' }),
    ).toMatchObject({
      success: true,
      data: { postId: '15' },
    });
    expect(ProposalIdParamSchema.safeParse({ proposalId: '0' }).success).toBe(
      false,
    );
    expect(ProposalPostIdParamSchema.safeParse({ postId: 'abc' }).success).toBe(
      false,
    );
  });

  it('validates CreateProposalSchema fields and bounds', () => {
    expect(
      CreateProposalSchema.safeParse({
        post_id: ' 15 ',
        listing_id: ' 77 ',
        message: ' Available starting January ',
      }),
    ).toMatchObject({
      success: true,
      data: {
        post_id: '15',
        listing_id: '77',
        message: 'Available starting January',
      },
    });

    expect(
      CreateProposalSchema.safeParse({
        post_id: '15',
        listing_id: '77',
        message: '   ',
      }).success,
    ).toBe(false);

    expect(
      CreateProposalSchema.safeParse({
        post_id: '0',
        listing_id: '77',
      }).success,
    ).toBe(false);
  });

  it('validates proposal query cursors, status enum, and response DTO shape', () => {
    expect(ListPublicPostProposalsQuerySchema.safeParse({})).toMatchObject({
      success: true,
      data: { limit: 20 },
    });
    expect(
      ListPublicPostProposalsQuerySchema.safeParse({
        after_created_at: '2026-12-12T10:00:00.000Z',
      }).success,
    ).toBe(false);
    expect(
      ListPublicPostProposalsQuerySchema.safeParse({ status: 'withdrawn' })
        .data,
    ).not.toHaveProperty('status');

    expect(ListPostProposalsQuerySchema.safeParse({})).toMatchObject({
      success: true,
      data: { limit: 20 },
    });
    expect(
      ListPostProposalsQuerySchema.safeParse({
        after_created_at: '2026-12-12T10:00:00.000Z',
      }).success,
    ).toBe(false);
    expect(
      ListPostProposalsQuerySchema.safeParse({ status: 'interested' }).success,
    ).toBe(false);

    expect(
      ListMyProposalsQuerySchema.safeParse({
        status: 'submitted',
        post_id: '15',
        limit: '10',
      }),
    ).toMatchObject({
      success: true,
      data: { status: 'submitted', post_id: '15', limit: 10 },
    });

    expect(
      ListProposalsResponseSchema.safeParse({
        items: [
          {
            proposal_id: '33',
            post_id: '15',
            landlord_id: '10',
            listing_id: '77',
            proposed_rent: 4500,
            message: 'Close to metro',
            status: 'submitted',
            created_at: '2026-12-12T10:00:00.000Z',
            updated_at: '2026-12-12T10:00:00.000Z',
            listing: {
              listing_id: '77',
              apartment_id: '50',
              room_number: 2,
              title: 'Private Room in Dokki',
              rental_mode: 'rooms',
              rent: 4800,
              deposit: 4800,
              payment_frequency: 'monthly',
              listing_status: 'published',
              city: 'Giza',
              neighborhood: 'Dokki',
            },
          },
        ],
        next_cursor: null,
        has_more: false,
      }).success,
    ).toBe(true);
  });
});
