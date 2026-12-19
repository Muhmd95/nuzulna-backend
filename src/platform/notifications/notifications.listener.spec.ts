import { describe, expect, it, vi } from 'vitest';
import { NotificationsListener } from './notifications.listener.js';
import type { NotificationsService } from './notifications.service.js';

describe('NotificationsListener', () => {
  function createListener() {
    const createNotifications = vi.fn().mockResolvedValue([]);
    return {
      createNotifications,
      listener: new NotificationsListener({
        createNotifications,
      } as unknown as NotificationsService),
    };
  }

  it('creates distinct review_unlocked and contract_completed notifications on contract completion', async () => {
    const { listener, createNotifications } = createListener();

    await listener.onContractCompleted({
      contractId: '55',
      tenantUserId: '10',
      landlordId: '20',
      listingTitle: 'Zamalek Studio',
    });

    expect(createNotifications).toHaveBeenCalledWith([
      expect.objectContaining({
        userId: 10n,
        notificationType: 'review_unlocked',
        relatedType: 'contract',
        relatedId: 55n,
      }),
      expect.objectContaining({
        userId: 20n,
        notificationType: 'contract_completed',
        relatedType: 'contract',
        relatedId: 55n,
      }),
    ]);
  });

  it('maps proposals, verifications, reviews, and assignments to expected notification types', async () => {
    const { listener, createNotifications } = createListener();

    await listener.onProposalCreated({
      proposalId: '12',
      postId: '4',
      postAuthorUserId: '8',
      listingTitle: 'Maadi Flat',
    });
    await listener.onVerificationRejected({
      requestId: '7',
      apartmentId: '3',
      landlordId: '9',
      reason: 'Missing safety photos',
    });
    await listener.onPropertyReviewReceived({
      reviewId: '30',
      apartmentId: '3',
      landlordId: '9',
      rating: 4.5,
    });
    await listener.onAssignmentDeclined({
      assignmentId: '44',
      moderatorId: '2',
      concernCode: 'verification',
      reason: 'Schedule conflict',
    });

    expect(createNotifications).toHaveBeenNthCalledWith(1, [
      expect.objectContaining({
        userId: 8n,
        notificationType: 'proposal_created',
        relatedType: 'accommodation_proposal',
        relatedId: 12n,
      }),
    ]);
    expect(createNotifications).toHaveBeenNthCalledWith(2, [
      expect.objectContaining({
        userId: 9n,
        notificationType: 'verification_rejected',
        relatedType: 'verification_request',
        relatedId: 7n,
        body: expect.stringContaining('Missing safety photos'),
      }),
    ]);
    expect(createNotifications).toHaveBeenNthCalledWith(3, [
      expect.objectContaining({
        userId: 9n,
        notificationType: 'property_review_received',
        relatedType: 'property_review',
        relatedId: 30n,
      }),
    ]);
    expect(createNotifications).toHaveBeenNthCalledWith(4, [
      expect.objectContaining({
        userId: 2n,
        notificationType: 'assignment_declined',
        relatedType: 'staff_assignment',
        relatedId: 44n,
      }),
    ]);
  });
});
