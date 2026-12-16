import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { DomainError } from '../../../../shared/errors/index.js';
import { IdentityFacade } from '../../../identity/identity.facade.js';
import type {
  AuthenticatedUser,
  AuthUserRole,
} from '../../../identity/public/auth.types.js';
import type { PublicUserSummary } from '../../../identity/public/identity.types.js';
import { OperationsFacade } from '../../../operations/operations.facade.js';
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
    @Inject(OperationsFacade)
    private readonly operationsFacade: OperationsFacade,
    @Inject(IdentityFacade)
    private readonly identityFacade: IdentityFacade,
    @Inject(ViewingsService)
    private readonly viewingsService: ViewingsService,
    @Inject(Logger)
    private readonly logger: Logger,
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

    const listing = await this.propertiesFacade.getListingForRental(
      dto.listing_id,
    );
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

    const isAvailable = await this.contractsService.isListingAvailableForFacade(
      dto.listing_id,
      requestedStart,
      requestedEnd,
    );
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

    const applicantsById = await this.loadApplicantSummaries([created]);

    this.logger.log(
      {
        applicationId: created.id.toString(),
        listingId: dto.listing_id,
        userId: actor.userId,
      },
      'Rental application submitted',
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

    const page = await this.repository.findMyApplicationsKeyset({
      userId,
      ...(query.status !== undefined ? { status: query.status } : {}),
      cursor,
      limit: query.limit,
    });

    return this.toListResponse(page.items, page.nextCursor);
  }

  async getApplicationById(
    actor: AuthenticatedUser,
    applicationIdRaw: string,
  ): Promise<ApplicationResponseDto> {
    const applicationId = parseBigIntId(applicationIdRaw, 'applicationId');
    const access =
      await this.repository.findApplicationAccessById(applicationId);

    assertApplicationReadAccess(actor, access);

    const application =
      await this.repository.findApplicationById(applicationId);
    if (!application) {
      throw DomainError.notFound(
        'APPLICATION_NOT_FOUND',
        'Rental application not found.',
      );
    }

    const applicantsById = await this.loadApplicantSummaries([application]);
    return toApplicationResponse(
      application,
      applicantsById.get(application.user_id.toString()) ?? null,
    );
  }

  async withdrawApplication(
    actor: AuthenticatedUser,
    applicationIdRaw: string,
    dto: ApplicationDecisionNoteDto,
  ): Promise<ApplicationResponseDto> {
    const callerId = parseBigIntId(actor.userId, 'userId');
    const applicationId = parseBigIntId(applicationIdRaw, 'applicationId');

    const withdrawn = await this.repository.runInTransaction(async (tx) => {
      const access = await this.repository.findApplicationAccessById(
        applicationId,
        tx,
      );
      if (!access) {
        throw DomainError.notFound(
          'APPLICATION_NOT_FOUND',
          'Rental application not found.',
        );
      }
      if (access.user_id !== callerId) {
        throw DomainError.forbidden(
          'APPLICATION_ACCESS_DENIED',
          'You can only withdraw your own rental applications.',
        );
      }
      if (
        access.status !== 'pending' &&
        access.status !== 'landlord_approved'
      ) {
        throw DomainError.conflict(
          'INVALID_APPLICATION_TRANSITION',
          `Cannot withdraw application in '${access.status}' status.`,
        );
      }

      const updated = await this.repository.updateStatus(
        {
          applicationId,
          expectedStatus: ['pending', 'landlord_approved'],
          nextStatus: 'withdrawn',
          ...(dto.note !== undefined ? { note: dto.note } : {}),
        },
        tx,
      );

      if (access.assignment_id !== null) {
        await this.operationsFacade.cancelAssignment(
          {
            assignmentId: access.assignment_id,
            actorUserId: callerId,
            closureReason: dto.note ?? 'Applicant withdrew rental application.',
          },
          tx,
        );
      }

      await this.viewingsService.cancelOpenViewingForApplication(
        {
          applicationId,
          actorUserId: callerId,
          closureReason: dto.note ?? 'Applicant withdrew rental application.',
        },
        tx,
      );

      return updated;
    });

    const applicantsById = await this.loadApplicantSummaries([withdrawn]);

    this.logger.log(
      {
        applicationId: applicationIdRaw,
        userId: actor.userId,
        assignmentId: withdrawn.assignment_id?.toString() ?? null,
      },
      'Rental application withdrawn',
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

    const assigned = await this.repository.runInTransaction(async (tx) => {
      const access = await this.repository.findApplicationAccessById(
        applicationId,
        tx,
      );
      if (!access) {
        throw DomainError.notFound(
          'APPLICATION_NOT_FOUND',
          'Rental application not found.',
        );
      }
      if (access.status !== 'landlord_approved') {
        throw DomainError.conflict(
          'APPLICATION_NOT_LANDLORD_APPROVED',
          'Only landlord-approved applications can be assigned to staff.',
        );
      }
      if (access.assignment_id !== null) {
        throw DomainError.conflict(
          'APPLICATION_ALREADY_ASSIGNED',
          'Rental application already has an assigned staff member.',
        );
      }

      const assignment = await this.operationsFacade.createAssignment(
        {
          staffId,
          concernCode: 'application',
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
          applicationId,
          assignmentId: assignment.assignmentId,
        },
        tx,
      );
    });

    const applicantsById = await this.loadApplicantSummaries([assigned]);

    this.logger.log(
      {
        actorId: actor.userId,
        applicationId: applicationIdRaw,
        assignmentId: assigned.assignment_id?.toString() ?? null,
        staffId: dto.staff_id,
      },
      'Rental application assigned to office staff',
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

    const assignments = await this.operationsFacade.listStaffAssignments({
      staffId,
      concernCode: 'application',
    });
    const assignmentIds = assignments.map((item) => item.assignmentId);

    const page = await this.repository.findStaffApplicationsKeyset({
      assignmentIds,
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

    const listingDetailsCache = {
      rules: null as string | null,
      loaded: false,
    };

    const { application, contract } = await this.repository.runInTransaction(
      async (tx) => {
        const access = await this.repository.findApplicationAccessById(
          applicationId,
          tx,
        );
        assertStaffOrModAccess(actor, callerId, access);

        if (access.status !== 'landlord_approved') {
          throw DomainError.conflict(
            'INVALID_APPLICATION_TRANSITION',
            `Cannot approve application in '${access.status}' status.`,
          );
        }

        const plannedStart =
          dto.planned_start !== undefined
            ? new Date(dto.planned_start)
            : access.requested_start;
        const plannedEnd =
          dto.planned_end !== undefined
            ? new Date(dto.planned_end)
            : access.requested_end;

        if (plannedEnd.getTime() <= plannedStart.getTime()) {
          throw DomainError.validation(
            'INVALID_CONTRACT_WINDOW',
            'planned_end must be after planned_start.',
            { field: 'planned_end' },
          );
        }

        let contractTerms = dto.contract_terms;
        if (contractTerms === undefined) {
          if (!listingDetailsCache.loaded) {
            const listingSummary =
              await this.propertiesFacade.getListingForRental(
                access.listing_id.toString(),
              );
            listingDetailsCache.rules = listingSummary?.rules ?? null;
            listingDetailsCache.loaded = true;
          }
          contractTerms =
            listingDetailsCache.rules ??
            'Standard residential lease agreement.';
        }

        const agreedRent =
          dto.agreed_rent !== undefined
            ? dto.agreed_rent
            : Number(access.listings.rent);
        const depositAmount =
          dto.deposit_amount !== undefined
            ? dto.deposit_amount
            : Number(access.listings.deposit);

        const updatedApplication = await this.repository.updateStatus(
          {
            applicationId,
            expectedStatus: 'landlord_approved',
            nextStatus: 'approved',
            ...(dto.note !== undefined ? { note: dto.note } : {}),
          },
          tx,
        );

        const createdContract =
          await this.contractsService.createContractForApprovedApplication(
            {
              rentalApplicationId: applicationId,
              plannedStart,
              plannedEnd,
              depositAmount,
              agreedRent,
              contractTerms,
              actorUserId: callerId,
              ...(dto.note !== undefined ? { note: dto.note } : {}),
            },
            tx,
          );

        if (access.assignment_id !== null) {
          await this.operationsFacade.completeAssignment(
            {
              assignmentId: access.assignment_id,
              actorUserId: callerId,
              ...(dto.note !== undefined ? { outcomeSummary: dto.note } : {}),
            },
            tx,
          );
        }

        await this.viewingsService.cancelOpenViewingForApplication(
          {
            applicationId,
            actorUserId: callerId,
            closureReason:
              dto.note ?? 'Rental application approved and contract created.',
          },
          tx,
        );

        return {
          application: {
            ...updatedApplication,
            contracts: {
              id: BigInt(createdContract.contract_id),
              status: createdContract.status,
            },
          },
          contract: createdContract,
        };
      },
    );

    const applicantsById = await this.loadApplicantSummaries([application]);

    this.logger.log(
      {
        actorId: actor.userId,
        applicationId: applicationIdRaw,
        contractId: contract.contract_id,
      },
      'Rental application approved and active contract created',
    );

    return StaffApproveApplicationResponseDto.create({
      application: toApplicationResponse(
        application,
        applicantsById.get(application.user_id.toString()) ?? null,
      ),
      contract,
    } satisfies StaffApproveApplicationResponseDto);
  }

  async staffRefuse(
    actor: AuthenticatedUser,
    applicationIdRaw: string,
    dto: ApplicationDecisionNoteDto,
  ): Promise<ApplicationResponseDto> {
    const callerId = parseBigIntId(actor.userId, 'userId');
    const applicationId = parseBigIntId(applicationIdRaw, 'applicationId');

    const refused = await this.repository.runInTransaction(async (tx) => {
      const access = await this.repository.findApplicationAccessById(
        applicationId,
        tx,
      );
      assertStaffOrModAccess(actor, callerId, access);

      if (access.status !== 'landlord_approved') {
        throw DomainError.conflict(
          'INVALID_APPLICATION_TRANSITION',
          `Cannot refuse application in '${access.status}' status.`,
        );
      }

      const updated = await this.repository.updateStatus(
        {
          applicationId,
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
            closureReason:
              dto.note ?? 'Rental application refused during final review.',
          },
          tx,
        );
      }

      await this.viewingsService.cancelOpenViewingForApplication(
        {
          applicationId,
          actorUserId: callerId,
          closureReason:
            dto.note ?? 'Rental application refused during final review.',
        },
        tx,
      );

      return updated;
    });

    const applicantsById = await this.loadApplicantSummaries([refused]);

    this.logger.log(
      {
        actorId: actor.userId,
        applicationId: applicationIdRaw,
        assignmentId: refused.assignment_id?.toString() ?? null,
      },
      'Rental application refused during final review',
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

    return toApplicationResponse(
      updated,
      applicantsById.get(updated.user_id.toString()) ?? null,
    );
  }

  private async toListResponse(
    items: readonly ApplicationRecord[],
    nextCursor: KeysetCursorInput | null,
  ): Promise<ListApplicationsResponseDto> {
    const applicantsById = await this.loadApplicantSummaries(items);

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

function assertStaffOrModAccess(
  actor: AuthenticatedUser,
  callerId: bigint,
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

  if (access.staff_assignments?.staff_id !== callerId) {
    throw DomainError.forbidden(
      'APPLICATION_ACCESS_DENIED',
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
