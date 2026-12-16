import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { DomainError } from '../../../../shared/errors/index.js';
import { IdentityFacade } from '../../../identity/identity.facade.js';
import type {
  AuthenticatedUser,
  AuthUserRole,
} from '../../../identity/public/auth.types.js';
import type { PublicUserSummary } from '../../../identity/public/identity.types.js';
import { OperationsFacade } from '../../../operations/operations.facade.js';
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
    @Inject(OperationsFacade)
    private readonly operationsFacade: OperationsFacade,
    @Inject(IdentityFacade)
    private readonly identityFacade: IdentityFacade,
    @Inject(Logger)
    private readonly logger: Logger,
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

    return this.toHydratedResponse(created);
  }

  async listMyViewings(
    actor: AuthenticatedUser,
    query: ListMyViewingsQueryDto,
  ): Promise<ListViewingsResponseDto> {
    const userId = parseBigIntId(actor.userId, 'userId');
    const cursor = parseKeysetCursor(query);

    const page = await this.repository.findMyViewingsKeyset({
      userId,
      ...(query.status !== undefined ? { status: query.status } : {}),
      cursor,
      limit: query.limit,
    });

    return this.toListResponse(page.items, page.nextCursor);
  }

  async getViewingById(
    actor: AuthenticatedUser,
    requestIdRaw: string,
  ): Promise<ViewingRequestResponseDto> {
    const requestId = parseBigIntId(requestIdRaw, 'requestId');
    const access = await this.repository.findViewingAccessById(requestId);
    assertViewingReadAccess(actor, access);

    const viewing = await this.repository.findViewingById(requestId);
    if (!viewing) {
      throw DomainError.notFound(
        'VIEWING_NOT_FOUND',
        'Viewing request not found.',
      );
    }

    return this.toHydratedResponse(viewing);
  }

  async cancelViewing(
    actor: AuthenticatedUser,
    requestIdRaw: string,
    dto: ViewingDecisionNoteDto,
  ): Promise<ViewingRequestResponseDto> {
    const callerId = parseBigIntId(actor.userId, 'userId');
    const requestId = parseBigIntId(requestIdRaw, 'requestId');

    const cancelled = await this.repository.runInTransaction(async (tx) => {
      const access = await this.repository.findViewingAccessById(requestId, tx);
      if (!access) {
        throw DomainError.notFound(
          'VIEWING_NOT_FOUND',
          'Viewing request not found.',
        );
      }
      if (access.rental_applications.user_id !== callerId) {
        throw DomainError.forbidden(
          'VIEWING_ACCESS_DENIED',
          'You can only cancel your own viewing requests.',
        );
      }
      if (
        access.status !== 'pending' &&
        access.status !== 'landlord_approved' &&
        access.status !== 'approved'
      ) {
        throw DomainError.conflict(
          'INVALID_VIEWING_TRANSITION',
          `Cannot cancel viewing request in '${access.status}' status.`,
        );
      }

      const updated = await this.repository.updateStatus(
        {
          requestId,
          expectedStatus: ['pending', 'landlord_approved', 'approved'],
          nextStatus: 'cancelled',
          ...(dto.note !== undefined ? { note: dto.note } : {}),
        },
        tx,
      );

      if (
        access.viewing_appointments &&
        access.viewing_appointments.outcome === null
      ) {
        await this.repository.cancelAppointmentIfOpen(requestId, dto.note, tx);
      }

      if (access.assignment_id !== null) {
        await this.operationsFacade.cancelAssignment(
          {
            assignmentId: access.assignment_id,
            actorUserId: callerId,
            closureReason: dto.note ?? 'Applicant cancelled viewing request.',
          },
          tx,
        );
      }

      const refreshed = await this.repository.findViewingById(requestId, tx);
      return refreshed ?? updated;
    });

    this.logger.log(
      {
        requestId: requestIdRaw,
        userId: actor.userId,
        assignmentId: cancelled.assignment_id?.toString() ?? null,
      },
      'Viewing request cancelled',
    );

    return this.toHydratedResponse(cancelled);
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

    const assigned = await this.repository.runInTransaction(async (tx) => {
      const access = await this.repository.findViewingAccessById(requestId, tx);
      if (!access) {
        throw DomainError.notFound(
          'VIEWING_NOT_FOUND',
          'Viewing request not found.',
        );
      }
      if (access.status !== 'landlord_approved') {
        throw DomainError.conflict(
          'VIEWING_NOT_LANDLORD_APPROVED',
          'Only landlord-approved viewing requests can be assigned to staff.',
        );
      }
      if (access.assignment_id !== null) {
        throw DomainError.conflict(
          'VIEWING_ALREADY_ASSIGNED',
          'Viewing request already has an assigned staff member.',
        );
      }

      const assignment = await this.operationsFacade.createAssignment(
        {
          staffId,
          concernCode: 'viewing',
          actorUserId: callerId,
          ...(isModerator ? { assignedByModId: callerId } : {}),
          priority: dto.priority,
          ...(dto.due_at !== undefined ? { dueAt: new Date(dto.due_at) } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
        },
        tx,
      );

      return this.repository.setAssignmentId(
        {
          requestId,
          assignmentId: assignment.assignmentId,
        },
        tx,
      );
    });

    this.logger.log(
      {
        actorId: actor.userId,
        requestId: requestIdRaw,
        assignmentId: assigned.assignment_id?.toString() ?? null,
        staffId: dto.staff_id,
      },
      'Viewing request assigned to office staff',
    );

    return this.toHydratedResponse(assigned);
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

    const assignments = await this.operationsFacade.listStaffAssignments({
      staffId,
      concernCode: 'viewing',
    });
    const assignmentIds = assignments.map((item) => item.assignmentId);

    const page = await this.repository.findStaffViewingsKeyset({
      assignmentIds,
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

    return this.toHydratedResponse(scheduled);
  }

  async recordViewingOutcome(
    actor: AuthenticatedUser,
    requestIdRaw: string,
    dto: RecordViewingOutcomeDto,
  ): Promise<ViewingRequestResponseDto> {
    const callerId = parseBigIntId(actor.userId, 'userId');
    const requestId = parseBigIntId(requestIdRaw, 'requestId');

    const updated = await this.repository.runInTransaction(async (tx) => {
      const access = await this.repository.findViewingAccessById(requestId, tx);
      assertStaffOrModAccess(actor, callerId, access);

      if (access.status !== 'approved') {
        throw DomainError.conflict(
          'INVALID_VIEWING_TRANSITION',
          `Cannot record outcome for viewing request in '${access.status}' status.`,
        );
      }

      const record = await this.repository.recordOutcome(
        {
          requestId,
          outcome: dto.outcome,
          ...(dto.note !== undefined ? { note: dto.note } : {}),
        },
        tx,
      );

      if (access.assignment_id !== null) {
        if (dto.outcome === 'completed') {
          await this.operationsFacade.completeAssignment(
            {
              assignmentId: access.assignment_id,
              actorUserId: callerId,
              ...(dto.note !== undefined ? { outcomeSummary: dto.note } : {}),
            },
            tx,
          );
        } else if (dto.outcome === 'no_show') {
          await this.operationsFacade.completeAssignment(
            {
              assignmentId: access.assignment_id,
              actorUserId: callerId,
              outcomeSummary: dto.note
                ? `Applicant no-show: ${dto.note}`
                : 'Applicant no-show.',
            },
            tx,
          );
        } else {
          await this.operationsFacade.cancelAssignment(
            {
              assignmentId: access.assignment_id,
              actorUserId: callerId,
              closureReason: dto.note ?? 'Viewing appointment cancelled.',
            },
            tx,
          );
        }
      }

      return record;
    });

    this.logger.log(
      {
        actorId: actor.userId,
        requestId: requestIdRaw,
        outcome: dto.outcome,
      },
      'Viewing appointment outcome recorded',
    );

    return this.toHydratedResponse(updated);
  }

  async staffRefuse(
    actor: AuthenticatedUser,
    requestIdRaw: string,
    dto: ViewingDecisionNoteDto,
  ): Promise<ViewingRequestResponseDto> {
    const callerId = parseBigIntId(actor.userId, 'userId');
    const requestId = parseBigIntId(requestIdRaw, 'requestId');

    const refused = await this.repository.runInTransaction(async (tx) => {
      const access = await this.repository.findViewingAccessById(requestId, tx);
      assertStaffOrModAccess(actor, callerId, access);

      if (access.status !== 'landlord_approved') {
        throw DomainError.conflict(
          'INVALID_VIEWING_TRANSITION',
          `Cannot refuse viewing request in '${access.status}' status.`,
        );
      }

      const updated = await this.repository.updateStatus(
        {
          requestId,
          expectedStatus: 'landlord_approved',
          nextStatus: 'refused',
          ...(dto.note !== undefined ? { note: dto.note } : {}),
        },
        tx,
      );

      if (access.assignment_id !== null) {
        await this.operationsFacade.cancelAssignment(
          {
            assignmentId: access.assignment_id,
            actorUserId: callerId,
            closureReason: dto.note ?? 'Viewing request refused by staff.',
          },
          tx,
        );
      }

      return updated;
    });

    this.logger.log(
      {
        actorId: actor.userId,
        requestId: requestIdRaw,
        assignmentId: refused.assignment_id?.toString() ?? null,
      },
      'Viewing request refused by staff',
    );

    return this.toHydratedResponse(refused);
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
    const cancelled = await this.repository.cancelOpenViewingForApplication(
      {
        applicationId: input.applicationId,
        note: input.closureReason,
      },
      tx,
    );

    if (cancelled && cancelled.assignment_id !== null) {
      await this.operationsFacade.cancelAssignment(
        {
          assignmentId: cancelled.assignment_id,
          actorUserId: input.actorUserId,
          closureReason: input.closureReason,
        },
        tx,
      );
    }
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

    return this.toHydratedResponse(updated);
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
  ): Promise<ListViewingsResponseDto> {
    const [applicantsById, listingsById] = await Promise.all([
      this.loadApplicantSummaries(items),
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

    const entries = await Promise.all(
      listingIds.map(
        async (listingId) =>
          [
            listingId,
            await this.propertiesFacade.getListingViewingDetails(listingId),
          ] as const,
      ),
    );

    const map = new Map<string, PublicListingViewingDetails>();
    for (const [listingId, details] of entries) {
      if (details) {
        map.set(listingId, details);
      }
    }
    return map;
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
