import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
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
import { ContractsService } from '../contracts/contracts.service.js';
import { ViewingsService } from '../viewings/viewings.service.js';
import {
  type ApplicationDecisionNoteDto,
  ApplicationResponseDto,
  type AssignApplicationDto,
  type CreateApplicationDto,
  ListApplicationsResponseDto,
  type ListLandlordApplicationsQueryDto,
  type ListModerationApplicationsQueryDto,
  type ListMyApplicationsQueryDto,
  type ListStaffApplicationsQueryDto,
  type StaffApproveApplicationDto,
  StaffApproveApplicationResponseDto,
} from './dto/rental-applications.dto.js';
import { RentalApplicationsRepository } from './rental-applications.repository.js';
import type {
  ApplicationAccessRecord,
  ApplicationRecord,
  KeysetCursorInput,
} from './rental-applications.types.js';

export interface ApplicationViewingContextSummary {
  readonly applicationId: string;
  readonly applicantUserId: string;
  readonly listingId: string;
  readonly apartmentId: string;
  readonly landlordId: string;
  readonly status: ApplicationAccessRecord['status'];
  readonly requestedStart: string;
  readonly requestedEnd: string;
}

/** Rental application submission, two-sided approval workflow, staff dispatch, and atomic contract creation. */
@Injectable()
export class RentalApplicationsService {
  constructor(
    @Inject(RentalApplicationsRepository)
    private readonly repository: RentalApplicationsRepository,
    @Inject(ContractsService)
    private readonly contractsService: ContractsService,
    @Inject(PropertiesFacade)
    private readonly propertiesFacade: PropertiesFacade,
    @Inject(IdentityFacade)
    private readonly identityFacade: IdentityFacade,
    @Inject(ViewingsService)
    private readonly viewingsService: ViewingsService,
    @Inject(Logger)
    private readonly logger: Logger,
    @Inject(NotificationEventPublisher)
    private readonly notificationEvents: NotificationEventPublisher,
  ) {}

  // =========================================================
  // Applicant (Standard) Operations
  // =========================================================

  async submitApplication(
    actor: AuthenticatedUser,
    dto: CreateApplicationDto,
  ): Promise<ApplicationResponseDto> {
    const userId = parseBigIntId(actor.userId, 'userId');
    const listingId = parseBigIntId(dto.listing_id, 'listing_id');
    const requestedStart = new Date(dto.requested_start);
    const requestedEnd = new Date(dto.requested_end);

    const [listing, isAvailable, applicantsById] = await Promise.all([
      this.propertiesFacade.getListingForRental(dto.listing_id),
      this.contractsService.isListingAvailableForFacade(
        dto.listing_id,
        requestedStart,
        requestedEnd,
      ),
      this.identityFacade.getPublicUserSummaries([actor.userId]),
    ]);
    if (!listing) {
      throw DomainError.notFound('LISTING_NOT_FOUND', 'Listing not found.');
    }
    if (listing.listingStatus !== 'published') {
      throw DomainError.unprocessable(
        'LISTING_NOT_PUBLISHED',
        'Applications can only be submitted for published listings.',
      );
    }
    if (listing.landlordId === actor.userId) {
      throw DomainError.forbidden(
        'SELF_APPLICATION_FORBIDDEN',
        'Landlords cannot submit rental applications for their own listings.',
      );
    }
    if (!isAvailable) {
      throw DomainError.conflict(
        'LISTING_UNAVAILABLE',
        'The listing is unavailable for the requested lease dates.',
      );
    }

    const created = await this.repository.createApplication({
      userId,
      listingId,
      requestedStart,
      requestedEnd,
      ...(dto.note !== undefined ? { note: dto.note } : {}),
    });

    this.logger.log(
      {
        applicationId: created.id.toString(),
        listingId: dto.listing_id,
        userId: actor.userId,
      },
      'Rental application submitted',
    );

    await this.notificationEvents.publish(
      NOTIFICATION_EVENTS.APPLICATION_SUBMITTED,
      {
        applicationId: created.id.toString(),
        landlordId: listing.landlordId,
        listingTitle: created.listings.title,
      },
    );

    return toApplicationResponse(
      created,
      applicantsById.get(created.user_id.toString()) ?? null,
    );
  }

  async listMyApplications(
    actor: AuthenticatedUser,
    query: ListMyApplicationsQueryDto,
  ): Promise<ListApplicationsResponseDto> {
    const userId = parseBigIntId(actor.userId, 'userId');
    const cursor = parseKeysetCursor(query);

    const [page, applicantsById] = await Promise.all([
      this.repository.findMyApplicationsKeyset({
        userId,
        ...(query.status !== undefined ? { status: query.status } : {}),
        cursor,
        limit: query.limit,
      }),
      this.identityFacade.getPublicUserSummaries([actor.userId]),
    ]);

    return this.toListResponse(page.items, page.nextCursor, applicantsById);
  }

  async getApplicationById(
    actor: AuthenticatedUser,
    applicationIdRaw: string,
  ): Promise<ApplicationResponseDto> {
    const applicationId = parseBigIntId(applicationIdRaw, 'applicationId');
    const access =
      await this.repository.findApplicationAccessById(applicationId);

    assertApplicationReadAccess(actor, access);

    const applicantsById = await this.loadApplicantSummaries([access]);
    return toApplicationResponse(
      access,
      applicantsById.get(access.user_id.toString()) ?? null,
    );
  }

  async withdrawApplication(
    actor: AuthenticatedUser,
    applicationIdRaw: string,
    dto: ApplicationDecisionNoteDto,
  ): Promise<ApplicationResponseDto> {
    const callerId = parseBigIntId(actor.userId, 'userId');
    const applicationId = parseBigIntId(applicationIdRaw, 'applicationId');

    const closed = await this.repository.closeApplicationAtomic({
      applicationId,
      actorUserId: callerId,
      isModOrAdmin: false,
      action: 'withdraw',
      ...(dto.note !== undefined ? { note: dto.note } : {}),
    });

    const [withdrawn, applicantsById] = await Promise.all([
      this.repository.findApplicationById(applicationId),
      this.identityFacade.getPublicUserSummaries([closed.user_id.toString()]),
    ]);
    if (!withdrawn) {
      throw DomainError.notFound(
        'APPLICATION_NOT_FOUND',
        'Rental application not found.',
      );
    }

    this.logger.log(
      {
        applicationId: applicationIdRaw,
        userId: actor.userId,
        assignmentId: closed.assignment_id?.toString() ?? null,
      },
      'Rental application withdrawn',
    );

    await this.notificationEvents.publish(
      NOTIFICATION_EVENTS.APPLICATION_WITHDRAWN,
      {
        applicationId: withdrawn.id.toString(),
        landlordId: withdrawn.listings.apartments.landlord_id.toString(),
        listingTitle: withdrawn.listings.title,
      },
    );

    return toApplicationResponse(
      withdrawn,
      applicantsById.get(withdrawn.user_id.toString()) ?? null,
    );
  }

  // =========================================================
  // Landlord Decision Operations
  // =========================================================

  async listLandlordApplications(
    actor: AuthenticatedUser,
    query: ListLandlordApplicationsQueryDto,
  ): Promise<ListApplicationsResponseDto> {
    const landlordId = parseBigIntId(actor.userId, 'userId');
    const cursor = parseKeysetCursor(query);

    const page = await this.repository.findLandlordApplicationsKeyset({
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
    applicationIdRaw: string,
    dto: ApplicationDecisionNoteDto,
  ): Promise<ApplicationResponseDto> {
    return this.landlordDecision(
      actor,
      applicationIdRaw,
      'landlord_approved',
      dto,
    );
  }

  async landlordRefuse(
    actor: AuthenticatedUser,
    applicationIdRaw: string,
    dto: ApplicationDecisionNoteDto,
  ): Promise<ApplicationResponseDto> {
    return this.landlordDecision(actor, applicationIdRaw, 'refused', dto);
  }

  // =========================================================
  // Moderation Queue & Staff Assignment Operations
  // =========================================================

  async listModerationApplications(
    query: ListModerationApplicationsQueryDto,
  ): Promise<ListApplicationsResponseDto> {
    const cursor = parseKeysetCursor(query);

    const page = await this.repository.findModerationApplicationsKeyset({
      ...(query.unassigned !== undefined
        ? { unassigned: query.unassigned }
        : {}),
      ...(query.listing_id !== undefined
        ? { listingId: parseBigIntId(query.listing_id, 'listing_id') }
        : {}),
      ...(query.created_from !== undefined
        ? { createdFrom: new Date(query.created_from) }
        : {}),
      ...(query.created_to !== undefined
        ? { createdTo: new Date(query.created_to) }
        : {}),
      cursor,
      limit: query.limit,
    });

    return this.toListResponse(page.items, page.nextCursor);
  }

  async assignApplication(
    actor: AuthenticatedUser,
    applicationIdRaw: string,
    dto: AssignApplicationDto,
  ): Promise<ApplicationResponseDto> {
    const callerId = parseBigIntId(actor.userId, 'userId');
    const applicationId = parseBigIntId(applicationIdRaw, 'applicationId');
    const staffId = parseBigIntId(dto.staff_id, 'staff_id');
    const isModerator = hasAnyRole(actor, ['moderator']);

    const assignedResult = await this.repository.assignApplicationAtomic({
      applicationId,
      staffId,
      ...(isModerator ? { assignedByModId: callerId } : {}),
      actorUserId: callerId,
      priority: dto.priority,
      ...(dto.due_at !== undefined ? { dueAt: new Date(dto.due_at) } : {}),
      ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
    });

    const [assigned, applicantsById] = await Promise.all([
      this.repository.findApplicationById(applicationId),
      this.identityFacade.getPublicUserSummaries([
        assignedResult.user_id.toString(),
      ]),
    ]);
    if (!assigned) {
      throw DomainError.notFound(
        'APPLICATION_NOT_FOUND',
        'Rental application not found.',
      );
    }

    this.logger.log(
      {
        actorId: actor.userId,
        applicationId: applicationIdRaw,
        assignmentId: assignedResult.assignment_id.toString(),
        staffId: dto.staff_id,
      },
      'Rental application assigned to office staff',
    );

    await this.notificationEvents.publish(
      NOTIFICATION_EVENTS.APPLICATION_ASSIGNED,
      {
        applicationId: assigned.id.toString(),
        staffId: dto.staff_id,
      },
    );

    return toApplicationResponse(
      assigned,
      applicantsById.get(assigned.user_id.toString()) ?? null,
    );
  }

  // =========================================================
  // Staff Queue & Final Approval / Refusal Operations
  // =========================================================

  async listStaffApplications(
    actor: AuthenticatedUser,
    query: ListStaffApplicationsQueryDto,
  ): Promise<ListApplicationsResponseDto> {
    const staffId = parseBigIntId(actor.userId, 'userId');
    const cursor = parseKeysetCursor(query);

    const page = await this.repository.findStaffApplicationsKeyset({
      staffId,
      ...(query.status !== undefined ? { status: query.status } : {}),
      cursor,
      limit: query.limit,
    });

    return this.toListResponse(page.items, page.nextCursor);
  }

  async staffApprove(
    actor: AuthenticatedUser,
    applicationIdRaw: string,
    dto: StaffApproveApplicationDto,
  ): Promise<StaffApproveApplicationResponseDto> {
    const callerId = parseBigIntId(actor.userId, 'userId');
    const applicationId = parseBigIntId(applicationIdRaw, 'applicationId');
    const isModOrAdmin = hasAnyRole(actor, ['moderator', 'admin']);

    const plannedStart =
      dto.planned_start !== undefined ? new Date(dto.planned_start) : undefined;
    const plannedEnd =
      dto.planned_end !== undefined ? new Date(dto.planned_end) : undefined;
    if (
      plannedStart !== undefined &&
      plannedEnd !== undefined &&
      plannedEnd.getTime() <= plannedStart.getTime()
    ) {
      throw DomainError.validation(
        'INVALID_CONTRACT_WINDOW',
        'planned_end must be after planned_start.',
        { field: 'planned_end' },
      );
    }

    const approvedResult = await this.repository.staffApproveApplicationAtomic({
      applicationId,
      actorUserId: callerId,
      isModOrAdmin,
      plannedStart,
      plannedEnd,
      agreedRent: dto.agreed_rent,
      depositAmount: dto.deposit_amount,
      contractTerms: dto.contract_terms,
      note: dto.note,
    });

    const [application, contract, applicantsById] = await Promise.all([
      this.repository.findApplicationById(applicationId),
      this.contractsService.getContractDetailRecordById(
        approvedResult.contract_id,
      ),
      this.identityFacade.getPublicUserSummaries([
        approvedResult.user_id.toString(),
      ]),
    ]);
    if (!application || !contract) {
      throw DomainError.notFound(
        'APPLICATION_NOT_FOUND',
        'Rental application or contract not found.',
      );
    }

    const applicant =
      applicantsById.get(application.user_id.toString()) ?? null;

    this.logger.log(
      {
        actorId: actor.userId,
        applicationId: applicationIdRaw,
        contractId: contract.id.toString(),
      },
      'Rental application approved and active contract created',
    );

    await this.notificationEvents.publish(
      NOTIFICATION_EVENTS.CONTRACT_CONFIRMED,
      {
        contractId: contract.id.toString(),
        tenantUserId: application.user_id.toString(),
        landlordId:
          contract.rental_applications.listings.apartments.landlord_id.toString(),
        listingTitle: application.listings.title,
      },
    );

    return StaffApproveApplicationResponseDto.create({
      application: toApplicationResponse(application, applicant),
      contract: this.contractsService.formatContractDetailResponse(
        contract,
        applicant,
      ),
    } satisfies StaffApproveApplicationResponseDto);
  }

  async staffRefuse(
    actor: AuthenticatedUser,
    applicationIdRaw: string,
    dto: ApplicationDecisionNoteDto,
  ): Promise<ApplicationResponseDto> {
    const callerId = parseBigIntId(actor.userId, 'userId');
    const applicationId = parseBigIntId(applicationIdRaw, 'applicationId');
    const isModOrAdmin = hasAnyRole(actor, ['moderator', 'admin']);

    const closed = await this.repository.closeApplicationAtomic({
      applicationId,
      actorUserId: callerId,
      isModOrAdmin,
      action: 'staff_refuse',
      ...(dto.note !== undefined ? { note: dto.note } : {}),
    });

    const [refused, applicantsById] = await Promise.all([
      this.repository.findApplicationById(applicationId),
      this.identityFacade.getPublicUserSummaries([closed.user_id.toString()]),
    ]);
    if (!refused) {
      throw DomainError.notFound(
        'APPLICATION_NOT_FOUND',
        'Rental application not found.',
      );
    }

    this.logger.log(
      {
        actorId: actor.userId,
        applicationId: applicationIdRaw,
        assignmentId: closed.assignment_id?.toString() ?? null,
      },
      'Rental application refused during final review',
    );

    await this.notificationEvents.publish(
      NOTIFICATION_EVENTS.APPLICATION_REFUSED,
      {
        applicationId: refused.id.toString(),
        recipientUserIds: [
          refused.user_id.toString(),
          refused.listings.apartments.landlord_id.toString(),
        ],
        refusedBy: 'staff',
        listingTitle: refused.listings.title,
        ...(dto.note !== undefined ? { note: dto.note } : {}),
      },
    );

    return toApplicationResponse(
      refused,
      applicantsById.get(refused.user_id.toString()) ?? null,
    );
  }

  // =========================================================
  // Facade Internal Operations
  // =========================================================

  async getApplicationForViewingForFacade(
    applicationIdRaw: string,
  ): Promise<ApplicationViewingContextSummary | null> {
    const applicationId = parseBigIntId(applicationIdRaw, 'applicationId');
    const row =
      await this.repository.getApplicationForViewingContext(applicationId);
    if (!row) {
      return null;
    }

    return {
      applicationId: row.id.toString(),
      applicantUserId: row.user_id.toString(),
      listingId: row.listing_id.toString(),
      apartmentId: row.listings.apartment_id.toString(),
      landlordId: row.listings.apartments.landlord_id.toString(),
      status: row.status,
      requestedStart: row.requested_start.toISOString(),
      requestedEnd: row.requested_end.toISOString(),
    };
  }

  // =========================================================
  // Private Helpers
  // =========================================================

  private async landlordDecision(
    actor: AuthenticatedUser,
    applicationIdRaw: string,
    nextStatus: 'landlord_approved' | 'refused',
    dto: ApplicationDecisionNoteDto,
  ): Promise<ApplicationResponseDto> {
    const landlordId = parseBigIntId(actor.userId, 'userId');
    const applicationId = parseBigIntId(applicationIdRaw, 'applicationId');

    const access =
      await this.repository.findApplicationAccessById(applicationId);
    if (!access) {
      throw DomainError.notFound(
        'APPLICATION_NOT_FOUND',
        'Rental application not found.',
      );
    }
    if (access.listings.apartments.landlord_id !== landlordId) {
      throw DomainError.forbidden(
        'APPLICATION_ACCESS_DENIED',
        'You can only decide on applications for listings you own.',
      );
    }
    if (access.status !== 'pending') {
      throw DomainError.conflict(
        'INVALID_APPLICATION_TRANSITION',
        `Cannot transition application from '${access.status}' to '${nextStatus}'.`,
      );
    }

    const updated =
      nextStatus === 'refused'
        ? await this.repository.runInTransaction(async (tx) => {
            const refused = await this.repository.updateStatus(
              {
                applicationId,
                expectedStatus: 'pending',
                nextStatus,
                ...(dto.note !== undefined ? { note: dto.note } : {}),
              },
              tx,
            );

            await this.viewingsService.cancelOpenViewingForApplication(
              {
                applicationId,
                actorUserId: landlordId,
                closureReason:
                  dto.note ?? 'Landlord refused rental application.',
              },
              tx,
            );

            return refused;
          })
        : await this.repository.updateStatus({
            applicationId,
            expectedStatus: 'pending',
            nextStatus,
            ...(dto.note !== undefined ? { note: dto.note } : {}),
          });

    const applicantsById = await this.loadApplicantSummaries([updated]);

    this.logger.log(
      {
        landlordId: actor.userId,
        applicationId: applicationIdRaw,
        status: nextStatus,
      },
      `Landlord updated application status to ${nextStatus}`,
    );

    if (nextStatus === 'landlord_approved') {
      await this.notificationEvents.publish(
        NOTIFICATION_EVENTS.APPLICATION_LANDLORD_APPROVED,
        {
          applicationId: updated.id.toString(),
          tenantUserId: updated.user_id.toString(),
          listingTitle: updated.listings.title,
        },
      );
    } else {
      await this.notificationEvents.publish(
        NOTIFICATION_EVENTS.APPLICATION_REFUSED,
        {
          applicationId: updated.id.toString(),
          recipientUserIds: [updated.user_id.toString()],
          refusedBy: 'landlord',
          listingTitle: updated.listings.title,
          ...(dto.note !== undefined ? { note: dto.note } : {}),
        },
      );
    }

    return toApplicationResponse(
      updated,
      applicantsById.get(updated.user_id.toString()) ?? null,
    );
  }

  private async toListResponse(
    items: readonly ApplicationRecord[],
    nextCursor: KeysetCursorInput | null,
    preloadedApplicantsById?: ReadonlyMap<string, PublicUserSummary>,
  ): Promise<ListApplicationsResponseDto> {
    const applicantsById =
      preloadedApplicantsById ?? (await this.loadApplicantSummaries(items));

    return ListApplicationsResponseDto.create({
      items: items.map((item) =>
        toApplicationResponse(
          item,
          applicantsById.get(item.user_id.toString()) ?? null,
        ),
      ),
      next_cursor: toNextCursorDto(nextCursor),
      has_more: nextCursor !== null,
    } satisfies ListApplicationsResponseDto);
  }

  private async loadApplicantSummaries(
    applications: readonly ApplicationRecord[],
  ): Promise<ReadonlyMap<string, PublicUserSummary>> {
    const userIds = Array.from(
      new Set(applications.map((item) => item.user_id.toString())),
    );
    if (userIds.length === 0) {
      return new Map();
    }

    return this.identityFacade.getPublicUserSummaries(userIds);
  }
}

function assertApplicationReadAccess(
  actor: AuthenticatedUser,
  access: ApplicationAccessRecord | null,
): asserts access is ApplicationAccessRecord {
  if (!access) {
    throw DomainError.notFound(
      'APPLICATION_NOT_FOUND',
      'Rental application not found.',
    );
  }

  if (hasAnyRole(actor, ['moderator', 'admin'])) {
    return;
  }

  const callerId = parseBigIntId(actor.userId, 'userId');
  const isApplicant = access.user_id === callerId;
  const isLandlord = access.listings.apartments.landlord_id === callerId;
  const isAssignedStaff =
    hasAnyRole(actor, ['staff']) &&
    access.staff_assignments?.staff_id === callerId;

  if (!isApplicant && !isLandlord && !isAssignedStaff) {
    throw DomainError.forbidden(
      'APPLICATION_ACCESS_DENIED',
      'You do not have permission to access this rental application.',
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

function toApplicationResponse(
  record: ApplicationRecord,
  applicant: PublicUserSummary | null,
): ApplicationResponseDto {
  return ApplicationResponseDto.create({
    application_id: record.id.toString(),
    user_id: record.user_id.toString(),
    listing_id: record.listing_id.toString(),
    assignment_id:
      record.assignment_id !== null ? record.assignment_id.toString() : null,
    status: record.status,
    requested_start: record.requested_start.toISOString(),
    requested_end: record.requested_end.toISOString(),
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
    listing: {
      listing_id: record.listings.id.toString(),
      apartment_id: record.listings.apartment_id.toString(),
      landlord_id: record.listings.apartments.landlord_id.toString(),
      room_number: record.listings.room_number,
      title: record.listings.title,
      rental_mode: record.listings.rental_mode,
      rent: Number(record.listings.rent),
      deposit: Number(record.listings.deposit),
      payment_frequency: record.listings.payment_frequency,
      listing_status: record.listings.listing_status,
      city: record.listings.apartments.city,
      neighborhood: record.listings.apartments.neighborhood,
    },
    contract: record.contracts
      ? {
          contract_id: record.contracts.id.toString(),
          status: record.contracts.status,
        }
      : null,
  } satisfies ApplicationResponseDto);
}
