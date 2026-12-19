import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { NOTIFICATION_EVENTS } from '../../../../platform/notifications/notification-events.types.js';
import { NotificationEventPublisher } from '../../../../platform/notifications/notification-event.publisher.js';
import { DomainError } from '../../../../shared/errors/index.js';
import { IdentityFacade } from '../../../identity/identity.facade.js';
import type {
  AuthenticatedUser,
  AuthUserRole,
} from '../../../identity/public/auth.types.js';
import type { PublicUserSummary } from '../../../identity/public/identity.types.js';
import { PropertiesFacade } from '../../../properties/properties.facade.js';
import type { PublicListingViewingDetails } from '../../../properties/public/properties.types.js';
import {
  type AssignViewingDto,
  type CreateViewingRequestDto,
  type ListLandlordViewingsQueryDto,
  type ListModerationViewingsQueryDto,
  type ListMyViewingsQueryDto,
  type ListStaffViewingsQueryDto,
  ListViewingsResponseDto,
  type RecordViewingOutcomeDto,
  type ScheduleViewingDto,
  type ViewingDecisionNoteDto,
  ViewingRequestResponseDto,
} from './dto/viewings.dto.js';
import { ViewingsRepository } from './viewings.repository.js';
import type {
  KeysetCursorInput,
  ViewingAccessRecord,
  ViewingRequestRecord,
} from './viewings.types.js';

/** Viewing request, scheduling, outcome recording, and application-sync cancellation service. */
@Injectable()
export class ViewingsService {
  constructor(
    @Inject(ViewingsRepository)
    private readonly repository: ViewingsRepository,
    @Inject(PropertiesFacade)
    private readonly propertiesFacade: PropertiesFacade,
    @Inject(IdentityFacade)
    private readonly identityFacade: IdentityFacade,
    @Inject(Logger)
    private readonly logger: Logger,
    @Inject(NotificationEventPublisher)
    private readonly notificationEvents: NotificationEventPublisher,
  ) {}

  // =========================================================
  // Tenant (Standard) Operations
  // =========================================================

  async requestViewing(
    actor: AuthenticatedUser,
    applicationIdRaw: string,
    dto: CreateViewingRequestDto,
  ): Promise<ViewingRequestResponseDto> {
    const callerId = parseBigIntId(actor.userId, 'userId');
    const applicationId = parseBigIntId(applicationIdRaw, 'applicationId');
    const requestedTime = new Date(dto.requested_time);

    const app = await this.repository.findApplicationForViewing(applicationId);
    if (!app) {
      throw DomainError.notFound(
        'APPLICATION_NOT_FOUND',
        'Rental application not found.',
      );
    }
    if (app.user_id !== callerId) {
      throw DomainError.forbidden(
        'APPLICATION_ACCESS_DENIED',
        'You can only request a viewing for your own rental application.',
      );
    }
    if (app.status !== 'pending' && app.status !== 'landlord_approved') {
      throw DomainError.conflict(
        'INVALID_APPLICATION_STATUS',
        `Cannot request viewing for application in '${app.status}' status.`,
      );
    }

    const created = await this.repository.createViewingRequest({
      rentalApplicationId: applicationId,
      requestedTime,
      ...(dto.note !== undefined ? { note: dto.note } : {}),
    });

    this.logger.log(
      {
        requestId: created.id.toString(),
        applicationId: applicationIdRaw,
        userId: actor.userId,
      },
      'Viewing request submitted',
    );

    await this.notificationEvents.publish(
      NOTIFICATION_EVENTS.VIEWING_REQUESTED,
      {
        viewingId: created.id.toString(),
        landlordId:
          created.rental_applications.listings.apartments.landlord_id.toString(),
      },
    );

    return this.toHydratedResponse(created);
  }

  async listMyViewings(
    actor: AuthenticatedUser,
    query: ListMyViewingsQueryDto,
  ): Promise<ListViewingsResponseDto> {
    const userId = parseBigIntId(actor.userId, 'userId');
    const cursor = parseKeysetCursor(query);

    const [page, applicantsById] = await Promise.all([
      this.repository.findMyViewingsKeyset({
        userId,
        ...(query.status !== undefined ? { status: query.status } : {}),
        cursor,
        limit: query.limit,
      }),
      this.identityFacade.getPublicUserSummaries([actor.userId]),
    ]);

    return this.toListResponse(page.items, page.nextCursor, applicantsById);
  }

  async getViewingById(
    actor: AuthenticatedUser,
    requestIdRaw: string,
  ): Promise<ViewingRequestResponseDto> {
    const requestId = parseBigIntId(requestIdRaw, 'requestId');
    const access = await this.repository.findViewingAccessById(requestId);
    assertViewingReadAccess(actor, access);

    return this.toHydratedResponse(access);
  }

  async cancelViewing(
    actor: AuthenticatedUser,
    requestIdRaw: string,
    dto: ViewingDecisionNoteDto,
  ): Promise<ViewingRequestResponseDto> {
    const callerId = parseBigIntId(actor.userId, 'userId');
    const requestId = parseBigIntId(requestIdRaw, 'requestId');

    const closed = await this.repository.closeViewingAtomic({
      requestId,
      actorUserId: callerId,
      isModOrAdmin: false,
      action: 'cancel',
      ...(dto.note !== undefined ? { note: dto.note } : {}),
    });

    this.logger.log(
      {
        requestId: requestIdRaw,
        userId: actor.userId,
        assignmentId: closed.assignment_id?.toString() ?? null,
      },
      'Viewing request cancelled',
    );

    const { response, viewing } = await this.loadAndHydrateViewingWithRecord(
      requestId,
      closed.user_id.toString(),
      closed.listing_id.toString(),
    );

    await this.notificationEvents.publish(
      NOTIFICATION_EVENTS.VIEWING_CANCELLED,
      {
        viewingId: viewing.id.toString(),
        landlordId:
          viewing.rental_applications.listings.apartments.landlord_id.toString(),
      },
    );

    return response;
  }

  // =========================================================
  // Landlord Decision Operations
  // =========================================================

  async listLandlordViewings(
    actor: AuthenticatedUser,
    query: ListLandlordViewingsQueryDto,
  ): Promise<ListViewingsResponseDto> {
    const landlordId = parseBigIntId(actor.userId, 'userId');
    const cursor = parseKeysetCursor(query);

    const page = await this.repository.findLandlordViewingsKeyset({
      landlordId,
      ...(query.status !== undefined ? { status: query.status } : {}),
      ...(query.apartment_id !== undefined
        ? { apartmentId: parseBigIntId(query.apartment_id, 'apartment_id') }
        : {}),
      ...(query.listing_id !== undefined
        ? { listingId: parseBigIntId(query.listing_id, 'listing_id') }
        : {}),
      cursor,
      limit: query.limit,
    });

    return this.toListResponse(page.items, page.nextCursor);
  }

  async landlordApprove(
    actor: AuthenticatedUser,
    requestIdRaw: string,
    dto: ViewingDecisionNoteDto,
  ): Promise<ViewingRequestResponseDto> {
    return this.landlordDecision(actor, requestIdRaw, 'landlord_approved', dto);
  }

  async landlordRefuse(
    actor: AuthenticatedUser,
    requestIdRaw: string,
    dto: ViewingDecisionNoteDto,
  ): Promise<ViewingRequestResponseDto> {
    return this.landlordDecision(actor, requestIdRaw, 'refused', dto);
  }

  // =========================================================
  // Moderation Queue & Staff Assignment Operations
  // =========================================================

  async listModerationViewings(
    query: ListModerationViewingsQueryDto,
  ): Promise<ListViewingsResponseDto> {
    const cursor = parseKeysetCursor(query);

    const page = await this.repository.findModerationViewingsKeyset({
      ...(query.unassigned !== undefined
        ? { unassigned: query.unassigned }
        : {}),
      ...(query.listing_id !== undefined
        ? { listingId: parseBigIntId(query.listing_id, 'listing_id') }
        : {}),
      cursor,
      limit: query.limit,
    });

    return this.toListResponse(page.items, page.nextCursor);
  }

  async assignViewing(
    actor: AuthenticatedUser,
    requestIdRaw: string,
    dto: AssignViewingDto,
  ): Promise<ViewingRequestResponseDto> {
    const callerId = parseBigIntId(actor.userId, 'userId');
    const requestId = parseBigIntId(requestIdRaw, 'requestId');
    const staffId = parseBigIntId(dto.staff_id, 'staff_id');
    const isModerator = hasAnyRole(actor, ['moderator']);

    const assignedResult = await this.repository.assignViewingAtomic({
      requestId,
      staffId,
      ...(isModerator ? { assignedByModId: callerId } : {}),
      actorUserId: callerId,
      priority: dto.priority,
      ...(dto.due_at !== undefined ? { dueAt: new Date(dto.due_at) } : {}),
      ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
    });

    this.logger.log(
      {
        actorId: actor.userId,
        requestId: requestIdRaw,
        assignmentId: assignedResult.assignment_id.toString(),
        staffId: dto.staff_id,
      },
      'Viewing request assigned to office staff',
    );

    await this.notificationEvents.publish(
      NOTIFICATION_EVENTS.VIEWING_ASSIGNED,
      {
        viewingId: requestIdRaw,
        staffId: dto.staff_id,
      },
    );

    return this.loadAndHydrateViewing(
      requestId,
      assignedResult.user_id.toString(),
      assignedResult.listing_id.toString(),
    );
  }

  // =========================================================
  // Staff Queue, Scheduling, Outcome & Refusal Operations
  // =========================================================

  async listStaffViewings(
    actor: AuthenticatedUser,
    query: ListStaffViewingsQueryDto,
  ): Promise<ListViewingsResponseDto> {
    const staffId = parseBigIntId(actor.userId, 'userId');
    const cursor = parseKeysetCursor(query);

    const page = await this.repository.findStaffViewingsKeyset({
      staffId,
      ...(query.status !== undefined ? { status: query.status } : {}),
      cursor,
      limit: query.limit,
    });

    return this.toListResponse(page.items, page.nextCursor);
  }

  async scheduleViewing(
    actor: AuthenticatedUser,
    requestIdRaw: string,
    dto: ScheduleViewingDto,
  ): Promise<ViewingRequestResponseDto> {
    const callerId = parseBigIntId(actor.userId, 'userId');
    const requestId = parseBigIntId(requestIdRaw, 'requestId');
    const scheduledStart = new Date(dto.scheduled_start);
    const scheduledEnd = new Date(dto.scheduled_end);

    const scheduled = await this.repository.runInTransaction(async (tx) => {
      const access = await this.repository.findViewingAccessById(requestId, tx);
      assertStaffOrModAccess(actor, callerId, access);

      if (access.status !== 'landlord_approved') {
        throw DomainError.conflict(
          'INVALID_VIEWING_TRANSITION',
          `Cannot schedule viewing request in '${access.status}' status.`,
        );
      }

      return this.repository.scheduleAppointment(
        {
          requestId,
          scheduledStart,
          scheduledEnd,
          ...(dto.note !== undefined ? { note: dto.note } : {}),
        },
        tx,
      );
    });

    this.logger.log(
      {
        actorId: actor.userId,
        requestId: requestIdRaw,
      },
      'Viewing appointment scheduled',
    );

    await this.notificationEvents.publish(
      NOTIFICATION_EVENTS.VIEWING_SCHEDULED,
      {
        viewingId: scheduled.id.toString(),
        tenantUserId: scheduled.rental_applications.user_id.toString(),
        landlordId:
          scheduled.rental_applications.listings.apartments.landlord_id.toString(),
        scheduledStart: scheduledStart.toISOString(),
      },
    );

    return this.toHydratedResponse(scheduled);
  }

  async recordViewingOutcome(
    actor: AuthenticatedUser,
    requestIdRaw: string,
    dto: RecordViewingOutcomeDto,
  ): Promise<ViewingRequestResponseDto> {
    const callerId = parseBigIntId(actor.userId, 'userId');
    const requestId = parseBigIntId(requestIdRaw, 'requestId');
    const isModOrAdmin = hasAnyRole(actor, ['moderator', 'admin']);

    const closed = await this.repository.closeViewingAtomic({
      requestId,
      actorUserId: callerId,
      isModOrAdmin,
      action: 'outcome',
      outcome: dto.outcome,
      ...(dto.note !== undefined ? { note: dto.note } : {}),
    });

    this.logger.log(
      {
        actorId: actor.userId,
        requestId: requestIdRaw,
        outcome: dto.outcome,
      },
      'Viewing appointment outcome recorded',
    );

    const { response, viewing } = await this.loadAndHydrateViewingWithRecord(
      requestId,
      closed.user_id.toString(),
      closed.listing_id.toString(),
    );

    await this.notificationEvents.publish(
      NOTIFICATION_EVENTS.VIEWING_OUTCOME_RECORDED,
      {
        viewingId: viewing.id.toString(),
        tenantUserId: viewing.rental_applications.user_id.toString(),
        landlordId:
          viewing.rental_applications.listings.apartments.landlord_id.toString(),
        outcome: dto.outcome,
      },
    );

    return response;
  }

  async staffRefuse(
    actor: AuthenticatedUser,
    requestIdRaw: string,
    dto: ViewingDecisionNoteDto,
  ): Promise<ViewingRequestResponseDto> {
    const callerId = parseBigIntId(actor.userId, 'userId');
    const requestId = parseBigIntId(requestIdRaw, 'requestId');
    const isModOrAdmin = hasAnyRole(actor, ['moderator', 'admin']);

    const closed = await this.repository.closeViewingAtomic({
      requestId,
      actorUserId: callerId,
      isModOrAdmin,
      action: 'staff_refuse',
      ...(dto.note !== undefined ? { note: dto.note } : {}),
    });

    this.logger.log(
      {
        actorId: actor.userId,
        requestId: requestIdRaw,
        assignmentId: closed.assignment_id?.toString() ?? null,
      },
      'Viewing request refused by staff',
    );

    const { response, viewing } = await this.loadAndHydrateViewingWithRecord(
      requestId,
      closed.user_id.toString(),
      closed.listing_id.toString(),
    );

    await this.notificationEvents.publish(NOTIFICATION_EVENTS.VIEWING_REFUSED, {
      viewingId: viewing.id.toString(),
      recipientUserIds: [
        viewing.rental_applications.user_id.toString(),
        viewing.rental_applications.listings.apartments.landlord_id.toString(),
      ],
      refusedBy: 'staff',
      ...(dto.note !== undefined ? { note: dto.note } : {}),
    });

    return response;
  }

  // =========================================================
  // Internal Application Sync Operations
  // =========================================================

  async cancelOpenViewingForApplication(
    input: {
      readonly applicationId: bigint;
      readonly actorUserId: bigint;
      readonly closureReason: string;
    },
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await this.repository.cancelOpenViewingForApplicationAtomic(input, tx);
  }

  // =========================================================
  // Private Helpers
  // =========================================================

  private async landlordDecision(
    actor: AuthenticatedUser,
    requestIdRaw: string,
    nextStatus: 'landlord_approved' | 'refused',
    dto: ViewingDecisionNoteDto,
  ): Promise<ViewingRequestResponseDto> {
    const landlordId = parseBigIntId(actor.userId, 'userId');
    const requestId = parseBigIntId(requestIdRaw, 'requestId');

    const access = await this.repository.findViewingAccessById(requestId);
    if (!access) {
      throw DomainError.notFound(
        'VIEWING_NOT_FOUND',
        'Viewing request not found.',
      );
    }
    if (
      access.rental_applications.listings.apartments.landlord_id !== landlordId
    ) {
      throw DomainError.forbidden(
        'VIEWING_ACCESS_DENIED',
        'You can only decide on viewing requests for listings you own.',
      );
    }
    if (access.status !== 'pending') {
      throw DomainError.conflict(
        'INVALID_VIEWING_TRANSITION',
        `Cannot transition viewing request from '${access.status}' to '${nextStatus}'.`,
      );
    }

    const updated = await this.repository.updateStatus({
      requestId,
      expectedStatus: 'pending',
      nextStatus,
      ...(dto.note !== undefined ? { note: dto.note } : {}),
    });

    this.logger.log(
      {
        landlordId: actor.userId,
        requestId: requestIdRaw,
        status: nextStatus,
      },
      `Landlord updated viewing request status to ${nextStatus}`,
    );

    if (nextStatus === 'landlord_approved') {
      await this.notificationEvents.publish(
        NOTIFICATION_EVENTS.VIEWING_LANDLORD_APPROVED,
        {
          viewingId: updated.id.toString(),
          tenantUserId: updated.rental_applications.user_id.toString(),
        },
      );
    } else {
      await this.notificationEvents.publish(
        NOTIFICATION_EVENTS.VIEWING_REFUSED,
        {
          viewingId: updated.id.toString(),
          recipientUserIds: [updated.rental_applications.user_id.toString()],
          refusedBy: 'landlord',
          ...(dto.note !== undefined ? { note: dto.note } : {}),
        },
      );
    }

    return this.toHydratedResponse(updated);
  }

  private async loadAndHydrateViewing(
    requestId: bigint,
    userId: string,
    listingId: string,
  ): Promise<ViewingRequestResponseDto> {
    const { response } = await this.loadAndHydrateViewingWithRecord(
      requestId,
      userId,
      listingId,
    );
    return response;
  }

  private async loadAndHydrateViewingWithRecord(
    requestId: bigint,
    userId: string,
    listingId: string,
  ): Promise<{
    readonly response: ViewingRequestResponseDto;
    readonly viewing: ViewingRequestRecord;
  }> {
    const [viewing, applicantsById, listingsById] = await Promise.all([
      this.repository.findViewingById(requestId),
      this.identityFacade.getPublicUserSummaries([userId]),
      this.propertiesFacade.getListingViewingDetailsByIds([listingId]),
    ]);
    if (!viewing) {
      throw DomainError.notFound(
        'VIEWING_NOT_FOUND',
        'Viewing request not found.',
      );
    }

    return {
      viewing,
      response: toViewingResponse(
        viewing,
        applicantsById.get(userId) ?? null,
        listingsById.get(listingId) ?? null,
      ),
    };
  }

  private async toHydratedResponse(
    record: ViewingRequestRecord,
  ): Promise<ViewingRequestResponseDto> {
    const [applicantsById, listingsById] = await Promise.all([
      this.loadApplicantSummaries([record]),
      this.loadListingDetails([record]),
    ]);

    return toViewingResponse(
      record,
      applicantsById.get(record.rental_applications.user_id.toString()) ?? null,
      listingsById.get(record.rental_applications.listing_id.toString()) ??
        null,
    );
  }

  private async toListResponse(
    items: readonly ViewingRequestRecord[],
    nextCursor: KeysetCursorInput | null,
    preloadedApplicantsById?: ReadonlyMap<string, PublicUserSummary>,
  ): Promise<ListViewingsResponseDto> {
    const [applicantsById, listingsById] = await Promise.all([
      preloadedApplicantsById
        ? Promise.resolve(preloadedApplicantsById)
        : this.loadApplicantSummaries(items),
      this.loadListingDetails(items),
    ]);

    return ListViewingsResponseDto.create({
      items: items.map((item) =>
        toViewingResponse(
          item,
          applicantsById.get(item.rental_applications.user_id.toString()) ??
            null,
          listingsById.get(item.rental_applications.listing_id.toString()) ??
            null,
        ),
      ),
      next_cursor: toNextCursorDto(nextCursor),
      has_more: nextCursor !== null,
    } satisfies ListViewingsResponseDto);
  }

  private async loadApplicantSummaries(
    viewings: readonly ViewingRequestRecord[],
  ): Promise<ReadonlyMap<string, PublicUserSummary>> {
    const userIds = Array.from(
      new Set(
        viewings.map((item) => item.rental_applications.user_id.toString()),
      ),
    );
    if (userIds.length === 0) {
      return new Map();
    }

    return this.identityFacade.getPublicUserSummaries(userIds);
  }

  private async loadListingDetails(
    viewings: readonly ViewingRequestRecord[],
  ): Promise<ReadonlyMap<string, PublicListingViewingDetails>> {
    const listingIds = Array.from(
      new Set(
        viewings.map((item) => item.rental_applications.listing_id.toString()),
      ),
    );
    if (listingIds.length === 0) {
      return new Map();
    }

    return this.propertiesFacade.getListingViewingDetailsByIds(listingIds);
  }
}

function assertViewingReadAccess(
  actor: AuthenticatedUser,
  access: ViewingAccessRecord | null,
): asserts access is ViewingAccessRecord {
  if (!access) {
    throw DomainError.notFound(
      'VIEWING_NOT_FOUND',
      'Viewing request not found.',
    );
  }

  if (hasAnyRole(actor, ['moderator', 'admin'])) {
    return;
  }

  const callerId = parseBigIntId(actor.userId, 'userId');
  const isApplicant = access.rental_applications.user_id === callerId;
  const isLandlord =
    access.rental_applications.listings.apartments.landlord_id === callerId;
  const isAssignedStaff =
    hasAnyRole(actor, ['staff']) &&
    access.staff_assignments?.staff_id === callerId;

  if (!isApplicant && !isLandlord && !isAssignedStaff) {
    throw DomainError.forbidden(
      'VIEWING_ACCESS_DENIED',
      'You do not have permission to access this viewing request.',
    );
  }
}

function assertStaffOrModAccess(
  actor: AuthenticatedUser,
  callerId: bigint,
  access: ViewingAccessRecord | null,
): asserts access is ViewingAccessRecord {
  if (!access) {
    throw DomainError.notFound(
      'VIEWING_NOT_FOUND',
      'Viewing request not found.',
    );
  }

  if (hasAnyRole(actor, ['moderator', 'admin'])) {
    return;
  }

  if (access.staff_assignments?.staff_id !== callerId) {
    throw DomainError.forbidden(
      'VIEWING_ACCESS_DENIED',
      'You must be the assigned staff member, a moderator, or an admin.',
    );
  }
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

function parseKeysetCursor(query: {
  readonly after_created_at?: string | undefined;
  readonly after_id?: string | undefined;
}): KeysetCursorInput | undefined {
  if (query.after_created_at === undefined || query.after_id === undefined) {
    return undefined;
  }
  return {
    afterCreatedAt: new Date(query.after_created_at),
    afterId: parseBigIntId(query.after_id, 'after_id'),
  };
}

function toNextCursorDto(cursor: KeysetCursorInput | null): {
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

function toViewingResponse(
  record: ViewingRequestRecord,
  applicant: PublicUserSummary | null,
  listing: PublicListingViewingDetails | null,
): ViewingRequestResponseDto {
  return ViewingRequestResponseDto.create({
    request_id: record.id.toString(),
    rental_application_id: record.rental_application_id.toString(),
    applicant_user_id: record.rental_applications.user_id.toString(),
    listing_id: record.rental_applications.listing_id.toString(),
    assignment_id:
      record.assignment_id !== null ? record.assignment_id.toString() : null,
    status: record.status,
    requested_time: record.requested_time.toISOString(),
    note: record.note,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
    applicant: applicant
      ? {
          user_id: applicant.userId,
          display_name: applicant.displayName,
          profile_picture_url: applicant.profilePictureUrl,
          rating_value: applicant.ratingValue,
        }
      : null,
    listing: listing
      ? {
          listing_id: listing.listingId,
          apartment_id: listing.apartmentId,
          landlord_id: listing.landlordId,
          room_number: listing.roomNumber,
          rental_mode: listing.rentalMode,
          listing_status: listing.listingStatus,
          city: listing.city,
          neighborhood: listing.neighborhood,
          street_address: listing.streetAddress,
          floor_number: listing.floorNumber,
        }
      : null,
    appointment: record.viewing_appointments
      ? {
          request_id: record.viewing_appointments.request_id.toString(),
          scheduled_start:
            record.viewing_appointments.scheduled_start.toISOString(),
          scheduled_end:
            record.viewing_appointments.scheduled_end.toISOString(),
          outcome: record.viewing_appointments.outcome,
          note: record.viewing_appointments.note,
          created_at: record.viewing_appointments.created_at.toISOString(),
          updated_at: record.viewing_appointments.updated_at.toISOString(),
        }
      : null,
  } satisfies ViewingRequestResponseDto);
}
