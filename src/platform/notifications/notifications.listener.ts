import { Inject, Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import {
  NOTIFICATION_EVENTS,
  type NotificationEventPayloads,
} from './notification-events.types.js';
import { NotificationsService } from './notifications.service.js';

function withListingSuffix(listingTitle?: string): string {
  return listingTitle ? ` for "${listingTitle}"` : '';
}

function withReasonSuffix(reason?: string): string {
  const trimmed = reason?.trim();
  return trimmed ? ` Reason: ${trimmed}` : '';
}

/**
 * Consumes decoupled domain events and persists corresponding in-app notifications.
 */
@Injectable()
export class NotificationsListener {
  constructor(
    @Inject(NotificationsService)
    private readonly notificationsService: NotificationsService,
  ) {}

  @OnEvent(NOTIFICATION_EVENTS.APPLICATION_SUBMITTED)
  async onApplicationSubmitted(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.APPLICATION_SUBMITTED],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.landlordId),
        notificationType: 'application_submitted',
        title: 'New rental application',
        body: `A tenant submitted rental application #${payload.applicationId}${withListingSuffix(payload.listingTitle)}.`,
        relatedType: 'rental_application',
        relatedId: BigInt(payload.applicationId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.APPLICATION_WITHDRAWN)
  async onApplicationWithdrawn(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.APPLICATION_WITHDRAWN],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.landlordId),
        notificationType: 'application_withdrawn',
        title: 'Rental application withdrawn',
        body: `Rental application #${payload.applicationId}${withListingSuffix(payload.listingTitle)} was withdrawn.`,
        relatedType: 'rental_application',
        relatedId: BigInt(payload.applicationId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.APPLICATION_LANDLORD_APPROVED)
  async onApplicationLandlordApproved(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.APPLICATION_LANDLORD_APPROVED],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.tenantUserId),
        notificationType: 'application_landlord_approved',
        title: 'Application approved by landlord',
        body: `Your rental application #${payload.applicationId}${withListingSuffix(payload.listingTitle)} was approved by the landlord and is awaiting final review.`,
        relatedType: 'rental_application',
        relatedId: BigInt(payload.applicationId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.APPLICATION_REFUSED)
  async onApplicationRefused(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.APPLICATION_REFUSED],
  ): Promise<void> {
    const actorLabel = payload.refusedBy === 'staff' ? 'staff' : 'the landlord';
    await this.notificationsService.createNotifications(
      payload.recipientUserIds.map((userId) => ({
        userId: BigInt(userId),
        notificationType: 'application_refused',
        title: 'Rental application refused',
        body: `Rental application #${payload.applicationId}${withListingSuffix(payload.listingTitle)} was refused by ${actorLabel}.${withReasonSuffix(payload.note)}`,
        relatedType: 'rental_application',
        relatedId: BigInt(payload.applicationId),
      })),
    );
  }

  @OnEvent(NOTIFICATION_EVENTS.APPLICATION_ASSIGNED)
  async onApplicationAssigned(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.APPLICATION_ASSIGNED],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.staffId),
        notificationType: 'application_assigned',
        title: 'Rental application assigned',
        body: `Rental application #${payload.applicationId} has been assigned to you for review.`,
        relatedType: 'rental_application',
        relatedId: BigInt(payload.applicationId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.VIEWING_REQUESTED)
  async onViewingRequested(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.VIEWING_REQUESTED],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.landlordId),
        notificationType: 'viewing_requested',
        title: 'New viewing request',
        body: `A viewing request (#${payload.viewingId}) was submitted${withListingSuffix(payload.listingTitle)}.`,
        relatedType: 'viewing_request',
        relatedId: BigInt(payload.viewingId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.VIEWING_CANCELLED)
  async onViewingCancelled(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.VIEWING_CANCELLED],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.landlordId),
        notificationType: 'viewing_cancelled',
        title: 'Viewing request cancelled',
        body: `Viewing request #${payload.viewingId}${withListingSuffix(payload.listingTitle)} was cancelled.`,
        relatedType: 'viewing_request',
        relatedId: BigInt(payload.viewingId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.VIEWING_LANDLORD_APPROVED)
  async onViewingLandlordApproved(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.VIEWING_LANDLORD_APPROVED],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.tenantUserId),
        notificationType: 'viewing_landlord_approved',
        title: 'Viewing approved by landlord',
        body: `Your viewing request #${payload.viewingId}${withListingSuffix(payload.listingTitle)} was approved by the landlord and is ready to be scheduled.`,
        relatedType: 'viewing_request',
        relatedId: BigInt(payload.viewingId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.VIEWING_REFUSED)
  async onViewingRefused(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.VIEWING_REFUSED],
  ): Promise<void> {
    const actorLabel = payload.refusedBy === 'staff' ? 'staff' : 'the landlord';
    await this.notificationsService.createNotifications(
      payload.recipientUserIds.map((userId) => ({
        userId: BigInt(userId),
        notificationType: 'viewing_refused',
        title: 'Viewing request refused',
        body: `Viewing request #${payload.viewingId}${withListingSuffix(payload.listingTitle)} was refused by ${actorLabel}.${withReasonSuffix(payload.note)}`,
        relatedType: 'viewing_request',
        relatedId: BigInt(payload.viewingId),
      })),
    );
  }

  @OnEvent(NOTIFICATION_EVENTS.VIEWING_ASSIGNED)
  async onViewingAssigned(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.VIEWING_ASSIGNED],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.staffId),
        notificationType: 'viewing_assigned',
        title: 'Viewing request assigned',
        body: `Viewing request #${payload.viewingId} has been assigned to you.`,
        relatedType: 'viewing_request',
        relatedId: BigInt(payload.viewingId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.VIEWING_SCHEDULED)
  async onViewingScheduled(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.VIEWING_SCHEDULED],
  ): Promise<void> {
    const body = `Viewing request #${payload.viewingId}${withListingSuffix(payload.listingTitle)} is scheduled for ${payload.scheduledStart}.`;
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.tenantUserId),
        notificationType: 'viewing_scheduled',
        title: 'Viewing scheduled',
        body,
        relatedType: 'viewing_request',
        relatedId: BigInt(payload.viewingId),
      },
      {
        userId: BigInt(payload.landlordId),
        notificationType: 'viewing_scheduled',
        title: 'Viewing scheduled',
        body,
        relatedType: 'viewing_request',
        relatedId: BigInt(payload.viewingId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.VIEWING_OUTCOME_RECORDED)
  async onViewingOutcomeRecorded(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.VIEWING_OUTCOME_RECORDED],
  ): Promise<void> {
    const body = `Outcome "${payload.outcome}" was recorded for viewing #${payload.viewingId}${withListingSuffix(payload.listingTitle)}.`;
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.tenantUserId),
        notificationType: 'viewing_outcome_recorded',
        title: 'Viewing outcome recorded',
        body,
        relatedType: 'viewing_request',
        relatedId: BigInt(payload.viewingId),
      },
      {
        userId: BigInt(payload.landlordId),
        notificationType: 'viewing_outcome_recorded',
        title: 'Viewing outcome recorded',
        body,
        relatedType: 'viewing_request',
        relatedId: BigInt(payload.viewingId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.CONTRACT_CONFIRMED)
  async onContractConfirmed(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.CONTRACT_CONFIRMED],
  ): Promise<void> {
    const body = `Contract #${payload.contractId}${withListingSuffix(payload.listingTitle)} is now confirmed and active.`;
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.tenantUserId),
        notificationType: 'contract_confirmed',
        title: 'Contract confirmed',
        body,
        relatedType: 'contract',
        relatedId: BigInt(payload.contractId),
      },
      {
        userId: BigInt(payload.landlordId),
        notificationType: 'contract_confirmed',
        title: 'Contract confirmed',
        body,
        relatedType: 'contract',
        relatedId: BigInt(payload.contractId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.CONTRACT_COMPLETED)
  async onContractCompleted(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.CONTRACT_COMPLETED],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.tenantUserId),
        notificationType: 'review_unlocked',
        title: 'Leave a review',
        body: `Your contract #${payload.contractId}${withListingSuffix(payload.listingTitle)} is complete. You can now submit property and housemate reviews.`,
        relatedType: 'contract',
        relatedId: BigInt(payload.contractId),
      },
      {
        userId: BigInt(payload.landlordId),
        notificationType: 'contract_completed',
        title: 'Contract completed',
        body: `Contract #${payload.contractId}${withListingSuffix(payload.listingTitle)} has been marked as completed.`,
        relatedType: 'contract',
        relatedId: BigInt(payload.contractId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.CONTRACT_CANCELLED)
  async onContractCancelled(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.CONTRACT_CANCELLED],
  ): Promise<void> {
    const body = `Contract #${payload.contractId}${withListingSuffix(payload.listingTitle)} was cancelled.${withReasonSuffix(payload.note)}`;
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.tenantUserId),
        notificationType: 'contract_cancelled',
        title: 'Contract cancelled',
        body,
        relatedType: 'contract',
        relatedId: BigInt(payload.contractId),
      },
      {
        userId: BigInt(payload.landlordId),
        notificationType: 'contract_cancelled',
        title: 'Contract cancelled',
        body,
        relatedType: 'contract',
        relatedId: BigInt(payload.contractId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.EXTENSION_SUBMITTED)
  async onExtensionSubmitted(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.EXTENSION_SUBMITTED],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.landlordId),
        notificationType: 'extension_submitted',
        title: 'New lease extension request',
        body: `Extension request #${payload.extensionRequestId} was submitted through ${payload.requestedEnd}.`,
        relatedType: 'extension_request',
        relatedId: BigInt(payload.extensionRequestId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.EXTENSION_WITHDRAWN)
  async onExtensionWithdrawn(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.EXTENSION_WITHDRAWN],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.landlordId),
        notificationType: 'extension_withdrawn',
        title: 'Lease extension withdrawn',
        body: `Lease extension request #${payload.extensionRequestId} was withdrawn by the tenant.`,
        relatedType: 'extension_request',
        relatedId: BigInt(payload.extensionRequestId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.EXTENSION_LANDLORD_APPROVED)
  async onExtensionLandlordApproved(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.EXTENSION_LANDLORD_APPROVED],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.tenantUserId),
        notificationType: 'extension_landlord_approved',
        title: 'Extension approved by landlord',
        body: `Your lease extension request #${payload.extensionRequestId} was approved by the landlord and is awaiting final review.`,
        relatedType: 'extension_request',
        relatedId: BigInt(payload.extensionRequestId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.EXTENSION_APPROVED)
  async onExtensionApproved(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.EXTENSION_APPROVED],
  ): Promise<void> {
    const body = `Lease extension request #${payload.extensionRequestId} was approved. New planned end date: ${payload.newPlannedEnd}.`;
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.tenantUserId),
        notificationType: 'extension_approved',
        title: 'Lease extension approved',
        body,
        relatedType: 'extension_request',
        relatedId: BigInt(payload.extensionRequestId),
      },
      {
        userId: BigInt(payload.landlordId),
        notificationType: 'extension_approved',
        title: 'Lease extension approved',
        body,
        relatedType: 'extension_request',
        relatedId: BigInt(payload.extensionRequestId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.EXTENSION_REFUSED)
  async onExtensionRefused(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.EXTENSION_REFUSED],
  ): Promise<void> {
    const actorLabel = payload.refusedBy === 'staff' ? 'staff' : 'the landlord';
    await this.notificationsService.createNotifications(
      payload.recipientUserIds.map((userId) => ({
        userId: BigInt(userId),
        notificationType: 'extension_refused',
        title: 'Lease extension refused',
        body: `Lease extension request #${payload.extensionRequestId} was refused by ${actorLabel}.${withReasonSuffix(payload.note)}`,
        relatedType: 'extension_request',
        relatedId: BigInt(payload.extensionRequestId),
      })),
    );
  }

  @OnEvent(NOTIFICATION_EVENTS.EXTENSION_ASSIGNED)
  async onExtensionAssigned(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.EXTENSION_ASSIGNED],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.staffId),
        notificationType: 'extension_assigned',
        title: 'Lease extension assigned',
        body: `Lease extension request #${payload.extensionRequestId} has been assigned to you.`,
        relatedType: 'extension_request',
        relatedId: BigInt(payload.extensionRequestId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.PROPOSAL_CREATED)
  async onProposalCreated(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.PROPOSAL_CREATED],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.postAuthorUserId),
        notificationType: 'proposal_created',
        title: 'New accommodation proposal',
        body: `A landlord submitted proposal #${payload.proposalId}${withListingSuffix(payload.listingTitle)} for your housing post #${payload.postId}.`,
        relatedType: 'accommodation_proposal',
        relatedId: BigInt(payload.proposalId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.PROPOSAL_WITHDRAWN)
  async onProposalWithdrawn(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.PROPOSAL_WITHDRAWN],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.postAuthorUserId),
        notificationType: 'proposal_withdrawn',
        title: 'Accommodation proposal withdrawn',
        body: `Proposal #${payload.proposalId}${withListingSuffix(payload.listingTitle)} for your housing post #${payload.postId} was withdrawn.`,
        relatedType: 'accommodation_proposal',
        relatedId: BigInt(payload.proposalId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.VERIFICATION_ASSIGNED)
  async onVerificationAssigned(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.VERIFICATION_ASSIGNED],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.staffId),
        notificationType: 'verification_assigned',
        title: 'Verification inspection assigned',
        body: `Verification request #${payload.requestId} for apartment #${payload.apartmentId} has been assigned to you.`,
        relatedType: 'verification_request',
        relatedId: BigInt(payload.requestId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.VERIFICATION_APPROVED)
  async onVerificationApproved(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.VERIFICATION_APPROVED],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.landlordId),
        notificationType: 'verification_approved',
        title: 'Apartment verification approved',
        body: `Verification request #${payload.requestId} for apartment #${payload.apartmentId} passed inspection.`,
        relatedType: 'verification_request',
        relatedId: BigInt(payload.requestId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.VERIFICATION_REJECTED)
  async onVerificationRejected(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.VERIFICATION_REJECTED],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.landlordId),
        notificationType: 'verification_rejected',
        title: 'Apartment verification rejected',
        body: `Verification request #${payload.requestId} for apartment #${payload.apartmentId} was rejected.${withReasonSuffix(payload.reason)}`,
        relatedType: 'verification_request',
        relatedId: BigInt(payload.requestId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.PROPERTY_REVIEW_RECEIVED)
  async onPropertyReviewReceived(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.PROPERTY_REVIEW_RECEIVED],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.landlordId),
        notificationType: 'property_review_received',
        title: 'New property review received',
        body: `Your apartment #${payload.apartmentId} received a ${payload.rating.toFixed(1)}-star review.`,
        relatedType: 'property_review',
        relatedId: BigInt(payload.reviewId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.PERSON_REVIEW_RECEIVED)
  async onPersonReviewReceived(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.PERSON_REVIEW_RECEIVED],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.reviewedUserId),
        notificationType: 'person_review_received',
        title: 'New housemate review received',
        body: `You received a new ${payload.rating.toFixed(1)}-star review.`,
        relatedType: 'person_review',
        relatedId: BigInt(payload.reviewId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.ASSIGNMENT_UPDATED)
  async onAssignmentUpdated(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.ASSIGNMENT_UPDATED],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.staffId),
        notificationType: 'assignment_updated',
        title: 'Staff assignment updated',
        body: `Your ${payload.concernCode} assignment #${payload.assignmentId} was updated by a moderator.`,
        relatedType: 'staff_assignment',
        relatedId: BigInt(payload.assignmentId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.ASSIGNMENT_CANCELLED)
  async onAssignmentCancelled(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.ASSIGNMENT_CANCELLED],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.staffId),
        notificationType: 'assignment_cancelled',
        title: 'Staff assignment cancelled',
        body: `Your ${payload.concernCode} assignment #${payload.assignmentId} was cancelled.${withReasonSuffix(payload.reason)}`,
        relatedType: 'staff_assignment',
        relatedId: BigInt(payload.assignmentId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.ASSIGNMENT_DECLINED)
  async onAssignmentDeclined(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.ASSIGNMENT_DECLINED],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.moderatorId),
        notificationType: 'assignment_declined',
        title: 'Staff assignment declined',
        body: `The ${payload.concernCode} assignment #${payload.assignmentId} was declined by staff.${withReasonSuffix(payload.reason)}`,
        relatedType: 'staff_assignment',
        relatedId: BigInt(payload.assignmentId),
      },
    ]);
  }

  @OnEvent(NOTIFICATION_EVENTS.ASSIGNMENT_NO_SHOW)
  async onAssignmentNoShow(
    payload: NotificationEventPayloads[typeof NOTIFICATION_EVENTS.ASSIGNMENT_NO_SHOW],
  ): Promise<void> {
    await this.notificationsService.createNotifications([
      {
        userId: BigInt(payload.moderatorId),
        notificationType: 'assignment_no_show',
        title: 'Staff assignment marked no-show',
        body: `The ${payload.concernCode} assignment #${payload.assignmentId} was marked as no-show.${withReasonSuffix(payload.reason)}`,
        relatedType: 'staff_assignment',
        relatedId: BigInt(payload.assignmentId),
      },
    ]);
  }
}
