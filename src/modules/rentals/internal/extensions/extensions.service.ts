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
import { ContractsService } from '../contracts/contracts.service.js';
import {
  type AssignExtensionDto,
  type CreateExtensionDto,
  type ExtensionDecisionNoteDto,
  ExtensionRequestResponseDto,
  ListExtensionsResponseDto,
  type ListLandlordExtensionsQueryDto,
  type ListModerationExtensionsQueryDto,
  type ListMyExtensionsQueryDto,
  type ListStaffExtensionsQueryDto,
} from './dto/extensions.dto.js';
import { ExtensionsRepository } from './extensions.repository.js';
import type {
  ExtensionAccessRecord,
  ExtensionRequestRecord,
  KeysetCursorInput,
} from './extensions.types.js';

/** Lease extension requests, landlord/moderator/staff workflow, and atomic contract planned_end updates. */
@Injectable()
export class ExtensionsService {
  constructor(
    @Inject(ExtensionsRepository)
    private readonly repository: ExtensionsRepository,
    @Inject(ContractsService)
    private readonly contractsService: ContractsService,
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

  async submitExtension(
    actor: AuthenticatedUser,
    contractIdRaw: string,
    dto: CreateExtensionDto,
  ): Promise<ExtensionRequestResponseDto> {
    const callerId = parseBigIntId(actor.userId, 'userId');
    const contractId = parseBigIntId(contractIdRaw, 'contractId');
    const requestedEnd = new Date(dto.requested_end);

    const contractAccess =
      await this.contractsService.getContractAccessForExtension(contractIdRaw);
    if (!contractAccess || contractAccess.status === 'deleted') {
      throw DomainError.notFound('CONTRACT_NOT_FOUND', 'Contract not found.');
    }
    if (contractAccess.rental_applications.user_id !== callerId) {
      throw DomainError.forbidden(
        'CONTRACT_ACCESS_DENIED',
        'Only the contract tenant can submit an extension request.',
      );
    }
    if (contractAccess.status !== 'active') {
      throw DomainError.conflict(
        'CONTRACT_NOT_ACTIVE',
        'Only active contracts can be extended.',
      );
    }
    if (requestedEnd.getTime() <= contractAccess.planned_end.getTime()) {
      throw DomainError.validation(
        'INVALID_EXTENSION_END',
        'requested_end must be after the current contract planned_end.',
        { field: 'requested_end' },
      );
    }

    const isAvailable = await this.contractsService.isListingAvailableForFacade(
      contractAccess.rental_applications.listing_id.toString(),
      contractAccess.planned_end,
      requestedEnd,
      contractAccess.id,
    );
    if (!isAvailable) {
      throw DomainError.conflict(
        'LISTING_UNAVAILABLE',
        'The listing is unavailable for the requested extension period.',
      );
    }

    const created = await this.repository.createExtensionRequest({
      contractId,
      requestedEnd,
      actorUserId: callerId,
      ...(dto.note !== undefined ? { note: dto.note } : {}),
    });

    const tenantsById = await this.loadTenantSummaries([created]);

    this.logger.log(
      {
        requestId: created.request_id.toString(),
        contractId: contractIdRaw,
        userId: actor.userId,
      },
      'Lease extension request submitted',
    );

    await this.notificationEvents.publish(
      NOTIFICATION_EVENTS.EXTENSION_SUBMITTED,
      {
        extensionRequestId: created.request_id.toString(),
        landlordId:
          created.contracts.rental_applications.listings.apartments.landlord_id.toString(),
        requestedEnd: created.requested_end.toISOString(),
      },
    );

    return toExtensionResponse(
      created,
      tenantsById.get(
        created.contracts.rental_applications.user_id.toString(),
      ) ?? null,
    );
  }

  async listMyExtensions(
    actor: AuthenticatedUser,
    query: ListMyExtensionsQueryDto,
  ): Promise<ListExtensionsResponseDto> {
    const userId = parseBigIntId(actor.userId, 'userId');
    const cursor = parseKeysetCursor(query);

    const [page, tenantsById] = await Promise.all([
      this.repository.findMyExtensionsKeyset({
        userId,
        ...(query.status !== undefined ? { status: query.status } : {}),
        cursor,
        limit: query.limit,
      }),
      this.identityFacade.getPublicUserSummaries([actor.userId]),
    ]);

    return this.toListResponse(page.items, page.nextCursor, tenantsById);
  }

  async getExtensionById(
    actor: AuthenticatedUser,
    requestIdRaw: string,
  ): Promise<ExtensionRequestResponseDto> {
    const requestId = parseBigIntId(requestIdRaw, 'requestId');
    const access = await this.repository.findExtensionAccessById(requestId);

    assertExtensionReadAccess(actor, access);

    const tenantsById = await this.loadTenantSummaries([access]);
    return toExtensionResponse(
      access,
      tenantsById.get(
        access.contracts.rental_applications.user_id.toString(),
      ) ?? null,
    );
  }

  async withdrawExtension(
    actor: AuthenticatedUser,
    requestIdRaw: string,
    dto: ExtensionDecisionNoteDto,
  ): Promise<ExtensionRequestResponseDto> {
    const callerId = parseBigIntId(actor.userId, 'userId');
    const requestId = parseBigIntId(requestIdRaw, 'requestId');

    const closed = await this.repository.closeExtensionAtomic({
      requestId,
      actorUserId: callerId,
      isModOrAdmin: false,
      action: 'withdraw',
      ...(dto.note !== undefined ? { note: dto.note } : {}),
    });

    const [withdrawn, tenantsById] = await Promise.all([
      this.repository.findExtensionById(requestId),
      this.identityFacade.getPublicUserSummaries([
        closed.tenant_user_id.toString(),
      ]),
    ]);
    if (!withdrawn) {
      throw DomainError.notFound(
        'EXTENSION_REQUEST_NOT_FOUND',
        'Extension request not found.',
      );
    }

    this.logger.log(
      {
        requestId: requestIdRaw,
        userId: actor.userId,
        assignmentId: closed.assignment_id?.toString() ?? null,
      },
      'Lease extension request withdrawn',
    );

    await this.notificationEvents.publish(
      NOTIFICATION_EVENTS.EXTENSION_WITHDRAWN,
      {
        extensionRequestId: withdrawn.request_id.toString(),
        landlordId:
          withdrawn.contracts.rental_applications.listings.apartments.landlord_id.toString(),
      },
    );

    return toExtensionResponse(
      withdrawn,
      tenantsById.get(
        withdrawn.contracts.rental_applications.user_id.toString(),
      ) ?? null,
    );
  }

  // =========================================================
  // Landlord Decision Operations
  // =========================================================

  async listLandlordExtensions(
    actor: AuthenticatedUser,
    query: ListLandlordExtensionsQueryDto,
  ): Promise<ListExtensionsResponseDto> {
    const landlordId = parseBigIntId(actor.userId, 'userId');
    const cursor = parseKeysetCursor(query);

    const page = await this.repository.findLandlordExtensionsKeyset({
      landlordId,
      ...(query.status !== undefined ? { status: query.status } : {}),
      ...(query.contract_id !== undefined
        ? { contractId: parseBigIntId(query.contract_id, 'contract_id') }
        : {}),
      cursor,
      limit: query.limit,
    });

    return this.toListResponse(page.items, page.nextCursor);
  }

  async landlordApprove(
    actor: AuthenticatedUser,
    requestIdRaw: string,
    dto: ExtensionDecisionNoteDto,
  ): Promise<ExtensionRequestResponseDto> {
    const landlordId = parseBigIntId(actor.userId, 'userId');
    const requestId = parseBigIntId(requestIdRaw, 'requestId');

    const access = await this.repository.findExtensionAccessById(requestId);
    assertLandlordDecisionPreconditions(
      access,
      landlordId,
      'landlord_approved',
    );

    const updated = await this.repository.updateStatus({
      requestId,
      expectedStatus: 'pending',
      nextStatus: 'landlord_approved',
      ...(dto.note !== undefined ? { note: dto.note } : {}),
    });

    const tenantsById = await this.loadTenantSummaries([updated]);

    this.logger.log(
      { landlordId: actor.userId, requestId: requestIdRaw },
      'Landlord approved lease extension request',
    );

    await this.notificationEvents.publish(
      NOTIFICATION_EVENTS.EXTENSION_LANDLORD_APPROVED,
      {
        extensionRequestId: updated.request_id.toString(),
        tenantUserId: updated.contracts.rental_applications.user_id.toString(),
      },
    );

    return toExtensionResponse(
      updated,
      tenantsById.get(
        updated.contracts.rental_applications.user_id.toString(),
      ) ?? null,
    );
  }

  async landlordRefuse(
    actor: AuthenticatedUser,
    requestIdRaw: string,
    dto: ExtensionDecisionNoteDto,
  ): Promise<ExtensionRequestResponseDto> {
    const landlordId = parseBigIntId(actor.userId, 'userId');
    const requestId = parseBigIntId(requestIdRaw, 'requestId');

    const refused = await this.repository.runInTransaction(async (tx) => {
      const access = await this.repository.findExtensionAccessById(
        requestId,
        tx,
      );
      assertLandlordDecisionPreconditions(access, landlordId, 'refused');

      const updated = await this.repository.updateStatus(
        {
          requestId,
          expectedStatus: 'pending',
          nextStatus: 'refused',
          ...(dto.note !== undefined ? { note: dto.note } : {}),
        },
        tx,
      );

      await this.contractsService.insertContractEventForExtension(
        {
          contractId: access.contract_id,
          eventType: 'extension_refused',
          actorUserId: landlordId,
          note:
            dto.note ??
            `Extension request #${requestIdRaw} refused by landlord.`,
        },
        tx,
      );

      return updated;
    });

    const tenantsById = await this.loadTenantSummaries([refused]);

    this.logger.log(
      { landlordId: actor.userId, requestId: requestIdRaw },
      'Landlord refused lease extension request',
    );

    await this.notificationEvents.publish(
      NOTIFICATION_EVENTS.EXTENSION_REFUSED,
      {
        extensionRequestId: refused.request_id.toString(),
        recipientUserIds: [
          refused.contracts.rental_applications.user_id.toString(),
        ],
        refusedBy: 'landlord',
        ...(dto.note !== undefined ? { note: dto.note } : {}),
      },
    );

    return toExtensionResponse(
      refused,
      tenantsById.get(
        refused.contracts.rental_applications.user_id.toString(),
      ) ?? null,
    );
  }

  // =========================================================
  // Moderation Queue & Staff Assignment Operations
  // =========================================================

  async listModerationExtensions(
    query: ListModerationExtensionsQueryDto,
  ): Promise<ListExtensionsResponseDto> {
    const cursor = parseKeysetCursor(query);

    const page = await this.repository.findModerationExtensionsKeyset({
      ...(query.status !== undefined ? { status: query.status } : {}),
      ...(query.unassigned !== undefined
        ? { unassigned: query.unassigned }
        : {}),
      ...(query.contract_id !== undefined
        ? { contractId: parseBigIntId(query.contract_id, 'contract_id') }
        : {}),
      cursor,
      limit: query.limit,
    });

    return this.toListResponse(page.items, page.nextCursor);
  }

  async assignExtension(
    actor: AuthenticatedUser,
    requestIdRaw: string,
    dto: AssignExtensionDto,
  ): Promise<ExtensionRequestResponseDto> {
    const callerId = parseBigIntId(actor.userId, 'userId');
    const requestId = parseBigIntId(requestIdRaw, 'requestId');
    const staffId = parseBigIntId(dto.staff_id, 'staff_id');
    const isModerator = hasAnyRole(actor, ['moderator']);

    const assignedResult = await this.repository.assignExtensionAtomic({
      requestId,
      staffId,
      ...(isModerator ? { assignedByModId: callerId } : {}),
      actorUserId: callerId,
      priority: dto.priority,
      ...(dto.due_at !== undefined ? { dueAt: new Date(dto.due_at) } : {}),
      ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
    });

    const [assigned, tenantsById] = await Promise.all([
      this.repository.findExtensionById(requestId),
      this.identityFacade.getPublicUserSummaries([
        assignedResult.tenant_user_id.toString(),
      ]),
    ]);
    if (!assigned) {
      throw DomainError.notFound(
        'EXTENSION_REQUEST_NOT_FOUND',
        'Extension request not found.',
      );
    }

    this.logger.log(
      {
        actorId: actor.userId,
        requestId: requestIdRaw,
        assignmentId: assignedResult.assignment_id.toString(),
        staffId: dto.staff_id,
      },
      'Lease extension request assigned to office staff',
    );

    await this.notificationEvents.publish(
      NOTIFICATION_EVENTS.EXTENSION_ASSIGNED,
      {
        extensionRequestId: assigned.request_id.toString(),
        staffId: dto.staff_id,
      },
    );

    return toExtensionResponse(
      assigned,
      tenantsById.get(
        assigned.contracts.rental_applications.user_id.toString(),
      ) ?? null,
    );
  }

  // =========================================================
  // Staff Queue & Final Decision Operations
  // =========================================================

  async listStaffExtensions(
    actor: AuthenticatedUser,
    query: ListStaffExtensionsQueryDto,
  ): Promise<ListExtensionsResponseDto> {
    const staffId = parseBigIntId(actor.userId, 'userId');
    const cursor = parseKeysetCursor(query);

    const page = await this.repository.findStaffExtensionsKeyset({
      staffId,
      ...(query.status !== undefined ? { status: query.status } : {}),
      cursor,
      limit: query.limit,
    });

    return this.toListResponse(page.items, page.nextCursor);
  }

  async staffApprove(
    actor: AuthenticatedUser,
    requestIdRaw: string,
    dto: ExtensionDecisionNoteDto,
  ): Promise<ExtensionRequestResponseDto> {
    const callerId = parseBigIntId(actor.userId, 'userId');
    const requestId = parseBigIntId(requestIdRaw, 'requestId');
    const isModOrAdmin = hasAnyRole(actor, ['moderator', 'admin']);

    const approvedResult = await this.repository.approveExtensionAtomic({
      requestId,
      actorUserId: callerId,
      isModOrAdmin,
      ...(dto.note !== undefined ? { note: dto.note } : {}),
    });

    const [approved, tenantsById] = await Promise.all([
      this.repository.findExtensionById(requestId),
      this.identityFacade.getPublicUserSummaries([
        approvedResult.tenant_user_id.toString(),
      ]),
    ]);
    if (!approved) {
      throw DomainError.notFound(
        'EXTENSION_REQUEST_NOT_FOUND',
        'Extension request not found.',
      );
    }

    this.logger.log(
      {
        actorId: actor.userId,
        requestId: requestIdRaw,
        contractId: approved.contract_id.toString(),
        plannedEnd: approved.requested_end.toISOString(),
      },
      'Lease extension approved and contract planned_end updated',
    );

    await this.notificationEvents.publish(
      NOTIFICATION_EVENTS.EXTENSION_APPROVED,
      {
        extensionRequestId: approved.request_id.toString(),
        tenantUserId: approved.contracts.rental_applications.user_id.toString(),
        landlordId:
          approved.contracts.rental_applications.listings.apartments.landlord_id.toString(),
        newPlannedEnd: approved.requested_end.toISOString(),
      },
    );

    return toExtensionResponse(
      approved,
      tenantsById.get(
        approved.contracts.rental_applications.user_id.toString(),
      ) ?? null,
    );
  }

  async staffRefuse(
    actor: AuthenticatedUser,
    requestIdRaw: string,
    dto: ExtensionDecisionNoteDto,
  ): Promise<ExtensionRequestResponseDto> {
    const callerId = parseBigIntId(actor.userId, 'userId');
    const requestId = parseBigIntId(requestIdRaw, 'requestId');
    const isModOrAdmin = hasAnyRole(actor, ['moderator', 'admin']);

    const closed = await this.repository.closeExtensionAtomic({
      requestId,
      actorUserId: callerId,
      isModOrAdmin,
      action: 'staff_refuse',
      ...(dto.note !== undefined ? { note: dto.note } : {}),
    });

    const [refused, tenantsById] = await Promise.all([
      this.repository.findExtensionById(requestId),
      this.identityFacade.getPublicUserSummaries([
        closed.tenant_user_id.toString(),
      ]),
    ]);
    if (!refused) {
      throw DomainError.notFound(
        'EXTENSION_REQUEST_NOT_FOUND',
        'Extension request not found.',
      );
    }

    this.logger.log(
      {
        actorId: actor.userId,
        requestId: requestIdRaw,
        contractId: refused.contract_id.toString(),
      },
      'Lease extension request refused during final review',
    );

    await this.notificationEvents.publish(
      NOTIFICATION_EVENTS.EXTENSION_REFUSED,
      {
        extensionRequestId: refused.request_id.toString(),
        recipientUserIds: [
          refused.contracts.rental_applications.user_id.toString(),
          refused.contracts.rental_applications.listings.apartments.landlord_id.toString(),
        ],
        refusedBy: 'staff',
        ...(dto.note !== undefined ? { note: dto.note } : {}),
      },
    );

    return toExtensionResponse(
      refused,
      tenantsById.get(
        refused.contracts.rental_applications.user_id.toString(),
      ) ?? null,
    );
  }

  // =========================================================
  // Private Helpers
  // =========================================================

  private async toListResponse(
    items: readonly ExtensionRequestRecord[],
    nextCursor: KeysetCursorInput | null,
    preloadedTenantsById?: ReadonlyMap<string, PublicUserSummary>,
  ): Promise<ListExtensionsResponseDto> {
    const tenantsById =
      preloadedTenantsById ?? (await this.loadTenantSummaries(items));

    return ListExtensionsResponseDto.create({
      items: items.map((item) =>
        toExtensionResponse(
          item,
          tenantsById.get(
            item.contracts.rental_applications.user_id.toString(),
          ) ?? null,
        ),
      ),
      next_cursor: toNextCursorDto(nextCursor),
      has_more: nextCursor !== null,
    } satisfies ListExtensionsResponseDto);
  }

  private async loadTenantSummaries(
    extensions: readonly ExtensionRequestRecord[],
  ): Promise<ReadonlyMap<string, PublicUserSummary>> {
    const userIds = Array.from(
      new Set(
        extensions.map((item) =>
          item.contracts.rental_applications.user_id.toString(),
        ),
      ),
    );
    if (userIds.length === 0) {
      return new Map();
    }

    return this.identityFacade.getPublicUserSummaries(userIds);
  }
}

function assertLandlordDecisionPreconditions(
  access: ExtensionAccessRecord | null,
  landlordId: bigint,
  nextStatus: 'landlord_approved' | 'refused',
): asserts access is ExtensionAccessRecord {
  if (!access) {
    throw DomainError.notFound(
      'EXTENSION_REQUEST_NOT_FOUND',
      'Extension request not found.',
    );
  }
  if (
    access.contracts.rental_applications.listings.apartments.landlord_id !==
    landlordId
  ) {
    throw DomainError.forbidden(
      'EXTENSION_ACCESS_DENIED',
      'You can only decide on extension requests for properties you own.',
    );
  }
  if (access.status !== 'pending') {
    throw DomainError.conflict(
      'INVALID_EXTENSION_TRANSITION',
      `Cannot transition extension request from '${access.status}' to '${nextStatus}'.`,
    );
  }
}

function assertExtensionReadAccess(
  actor: AuthenticatedUser,
  access: ExtensionAccessRecord | null,
): asserts access is ExtensionAccessRecord {
  if (!access) {
    throw DomainError.notFound(
      'EXTENSION_REQUEST_NOT_FOUND',
      'Extension request not found.',
    );
  }

  if (hasAnyRole(actor, ['moderator', 'admin'])) {
    return;
  }

  const callerId = parseBigIntId(actor.userId, 'userId');
  const isTenant = access.contracts.rental_applications.user_id === callerId;
  const isLandlord =
    access.contracts.rental_applications.listings.apartments.landlord_id ===
    callerId;
  const isAssignedStaff =
    hasAnyRole(actor, ['staff']) &&
    access.staff_assignments?.staff_id === callerId;

  if (!isTenant && !isLandlord && !isAssignedStaff) {
    throw DomainError.forbidden(
      'EXTENSION_ACCESS_DENIED',
      'You do not have permission to access this extension request.',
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

function toExtensionResponse(
  record: ExtensionRequestRecord,
  tenant: PublicUserSummary | null,
): ExtensionRequestResponseDto {
  const listing = record.contracts.rental_applications.listings;
  return ExtensionRequestResponseDto.create({
    request_id: record.request_id.toString(),
    contract_id: record.contract_id.toString(),
    assignment_id:
      record.assignment_id !== null ? record.assignment_id.toString() : null,
    status: record.status,
    requested_end: record.requested_end.toISOString(),
    note: record.note,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
    tenant: tenant
      ? {
          user_id: tenant.userId,
          display_name: tenant.displayName,
          profile_picture_url: tenant.profilePictureUrl,
          rating_value: tenant.ratingValue,
        }
      : null,
    contract: {
      contract_id: record.contracts.id.toString(),
      status: record.contracts.status,
      planned_start: record.contracts.planned_start.toISOString(),
      planned_end: record.contracts.planned_end.toISOString(),
      listing_id: listing.id.toString(),
      apartment_id: listing.apartment_id.toString(),
      landlord_id: listing.apartments.landlord_id.toString(),
      room_number: listing.room_number,
      title: listing.title,
      rental_mode: listing.rental_mode,
      city: listing.apartments.city,
      neighborhood: listing.apartments.neighborhood,
    },
  } satisfies ExtensionRequestResponseDto);
}
