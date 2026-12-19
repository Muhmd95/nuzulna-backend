/**
 * Decoupled domain event names consumed by `NotificationsListener`.
 * Business modules emit these through `NotificationEventPublisher` without
 * creating circular dependencies on `NotificationsService` or Ably.
 */
export const NOTIFICATION_EVENTS = {
  // Rentals — Applications
  APPLICATION_SUBMITTED: 'notifications.application.submitted',
  APPLICATION_WITHDRAWN: 'notifications.application.withdrawn',
  APPLICATION_LANDLORD_APPROVED: 'notifications.application.landlord_approved',
  APPLICATION_REFUSED: 'notifications.application.refused',
  APPLICATION_ASSIGNED: 'notifications.application.assigned',

  // Rentals — Viewings
  VIEWING_REQUESTED: 'notifications.viewing.requested',
  VIEWING_CANCELLED: 'notifications.viewing.cancelled',
  VIEWING_LANDLORD_APPROVED: 'notifications.viewing.landlord_approved',
  VIEWING_REFUSED: 'notifications.viewing.refused',
  VIEWING_ASSIGNED: 'notifications.viewing.assigned',
  VIEWING_SCHEDULED: 'notifications.viewing.scheduled',
  VIEWING_OUTCOME_RECORDED: 'notifications.viewing.outcome_recorded',

  // Rentals — Contracts
  CONTRACT_CONFIRMED: 'notifications.contract.confirmed',
  CONTRACT_COMPLETED: 'notifications.contract.completed',
  CONTRACT_CANCELLED: 'notifications.contract.cancelled',

  // Rentals — Extensions
  EXTENSION_SUBMITTED: 'notifications.extension.submitted',
  EXTENSION_WITHDRAWN: 'notifications.extension.withdrawn',
  EXTENSION_LANDLORD_APPROVED: 'notifications.extension.landlord_approved',
  EXTENSION_APPROVED: 'notifications.extension.approved',
  EXTENSION_REFUSED: 'notifications.extension.refused',
  EXTENSION_ASSIGNED: 'notifications.extension.assigned',

  // Discovery — Proposals
  PROPOSAL_CREATED: 'notifications.proposal.created',
  PROPOSAL_WITHDRAWN: 'notifications.proposal.withdrawn',

  // Properties — Verification
  VERIFICATION_ASSIGNED: 'notifications.verification.assigned',
  VERIFICATION_APPROVED: 'notifications.verification.approved',
  VERIFICATION_REJECTED: 'notifications.verification.rejected',

  // Reviews
  PROPERTY_REVIEW_RECEIVED: 'notifications.review.property_received',
  PERSON_REVIEW_RECEIVED: 'notifications.review.person_received',

  // Operations — Assignments
  ASSIGNMENT_UPDATED: 'notifications.assignment.updated',
  ASSIGNMENT_CANCELLED: 'notifications.assignment.cancelled',
  ASSIGNMENT_DECLINED: 'notifications.assignment.declined',
  ASSIGNMENT_NO_SHOW: 'notifications.assignment.no_show',
} as const;

export type NotificationEventName =
  (typeof NOTIFICATION_EVENTS)[keyof typeof NOTIFICATION_EVENTS];

export interface NotificationEventPayloads {
  [NOTIFICATION_EVENTS.APPLICATION_SUBMITTED]: {
    readonly applicationId: string;
    readonly landlordId: string;
    readonly listingTitle?: string | undefined;
  };
  [NOTIFICATION_EVENTS.APPLICATION_WITHDRAWN]: {
    readonly applicationId: string;
    readonly landlordId: string;
    readonly listingTitle?: string | undefined;
  };
  [NOTIFICATION_EVENTS.APPLICATION_LANDLORD_APPROVED]: {
    readonly applicationId: string;
    readonly tenantUserId: string;
    readonly listingTitle?: string | undefined;
  };
  [NOTIFICATION_EVENTS.APPLICATION_REFUSED]: {
    readonly applicationId: string;
    readonly recipientUserIds: readonly string[];
    readonly refusedBy: 'landlord' | 'staff';
    readonly listingTitle?: string | undefined;
    readonly note?: string | undefined;
  };
  [NOTIFICATION_EVENTS.APPLICATION_ASSIGNED]: {
    readonly applicationId: string;
    readonly staffId: string;
  };
  [NOTIFICATION_EVENTS.VIEWING_REQUESTED]: {
    readonly viewingId: string;
    readonly landlordId: string;
    readonly listingTitle?: string | undefined;
  };
  [NOTIFICATION_EVENTS.VIEWING_CANCELLED]: {
    readonly viewingId: string;
    readonly landlordId: string;
    readonly listingTitle?: string | undefined;
  };
  [NOTIFICATION_EVENTS.VIEWING_LANDLORD_APPROVED]: {
    readonly viewingId: string;
    readonly tenantUserId: string;
    readonly listingTitle?: string | undefined;
  };
  [NOTIFICATION_EVENTS.VIEWING_REFUSED]: {
    readonly viewingId: string;
    readonly recipientUserIds: readonly string[];
    readonly refusedBy: 'landlord' | 'staff';
    readonly listingTitle?: string | undefined;
    readonly note?: string | undefined;
  };
  [NOTIFICATION_EVENTS.VIEWING_ASSIGNED]: {
    readonly viewingId: string;
    readonly staffId: string;
  };
  [NOTIFICATION_EVENTS.VIEWING_SCHEDULED]: {
    readonly viewingId: string;
    readonly tenantUserId: string;
    readonly landlordId: string;
    readonly scheduledStart: string;
    readonly listingTitle?: string | undefined;
  };
  [NOTIFICATION_EVENTS.VIEWING_OUTCOME_RECORDED]: {
    readonly viewingId: string;
    readonly tenantUserId: string;
    readonly landlordId: string;
    readonly outcome: string;
    readonly listingTitle?: string | undefined;
  };
  [NOTIFICATION_EVENTS.CONTRACT_CONFIRMED]: {
    readonly contractId: string;
    readonly tenantUserId: string;
    readonly landlordId: string;
    readonly listingTitle?: string | undefined;
  };
  [NOTIFICATION_EVENTS.CONTRACT_COMPLETED]: {
    readonly contractId: string;
    readonly tenantUserId: string;
    readonly landlordId: string;
    readonly listingTitle?: string | undefined;
  };
  [NOTIFICATION_EVENTS.CONTRACT_CANCELLED]: {
    readonly contractId: string;
    readonly tenantUserId: string;
    readonly landlordId: string;
    readonly listingTitle?: string | undefined;
    readonly note?: string | undefined;
  };
  [NOTIFICATION_EVENTS.EXTENSION_SUBMITTED]: {
    readonly extensionRequestId: string;
    readonly landlordId: string;
    readonly requestedEnd: string;
  };
  [NOTIFICATION_EVENTS.EXTENSION_WITHDRAWN]: {
    readonly extensionRequestId: string;
    readonly landlordId: string;
  };
  [NOTIFICATION_EVENTS.EXTENSION_LANDLORD_APPROVED]: {
    readonly extensionRequestId: string;
    readonly tenantUserId: string;
  };
  [NOTIFICATION_EVENTS.EXTENSION_APPROVED]: {
    readonly extensionRequestId: string;
    readonly tenantUserId: string;
    readonly landlordId: string;
    readonly newPlannedEnd: string;
  };
  [NOTIFICATION_EVENTS.EXTENSION_REFUSED]: {
    readonly extensionRequestId: string;
    readonly recipientUserIds: readonly string[];
    readonly refusedBy: 'landlord' | 'staff';
    readonly note?: string | undefined;
  };
  [NOTIFICATION_EVENTS.EXTENSION_ASSIGNED]: {
    readonly extensionRequestId: string;
    readonly staffId: string;
  };
  [NOTIFICATION_EVENTS.PROPOSAL_CREATED]: {
    readonly proposalId: string;
    readonly postId: string;
    readonly postAuthorUserId: string;
    readonly listingTitle?: string | undefined;
  };
  [NOTIFICATION_EVENTS.PROPOSAL_WITHDRAWN]: {
    readonly proposalId: string;
    readonly postId: string;
    readonly postAuthorUserId: string;
    readonly listingTitle?: string | undefined;
  };
  [NOTIFICATION_EVENTS.VERIFICATION_ASSIGNED]: {
    readonly requestId: string;
    readonly apartmentId: string;
    readonly staffId: string;
  };
  [NOTIFICATION_EVENTS.VERIFICATION_APPROVED]: {
    readonly requestId: string;
    readonly apartmentId: string;
    readonly landlordId: string;
  };
  [NOTIFICATION_EVENTS.VERIFICATION_REJECTED]: {
    readonly requestId: string;
    readonly apartmentId: string;
    readonly landlordId: string;
    readonly reason?: string | undefined;
  };
  [NOTIFICATION_EVENTS.PROPERTY_REVIEW_RECEIVED]: {
    readonly reviewId: string;
    readonly apartmentId: string;
    readonly landlordId: string;
    readonly rating: number;
  };
  [NOTIFICATION_EVENTS.PERSON_REVIEW_RECEIVED]: {
    readonly reviewId: string;
    readonly reviewedUserId: string;
    readonly rating: number;
  };
  [NOTIFICATION_EVENTS.ASSIGNMENT_UPDATED]: {
    readonly assignmentId: string;
    readonly staffId: string;
    readonly concernCode: string;
  };
  [NOTIFICATION_EVENTS.ASSIGNMENT_CANCELLED]: {
    readonly assignmentId: string;
    readonly staffId: string;
    readonly concernCode: string;
    readonly reason?: string | undefined;
  };
  [NOTIFICATION_EVENTS.ASSIGNMENT_DECLINED]: {
    readonly assignmentId: string;
    readonly moderatorId: string;
    readonly concernCode: string;
    readonly reason?: string | undefined;
  };
  [NOTIFICATION_EVENTS.ASSIGNMENT_NO_SHOW]: {
    readonly assignmentId: string;
    readonly moderatorId: string;
    readonly concernCode: string;
    readonly reason?: string | undefined;
  };
}
