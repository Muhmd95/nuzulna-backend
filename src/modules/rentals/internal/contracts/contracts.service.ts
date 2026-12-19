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
import { ContractsRepository } from './contracts.repository.js';
import type {
  ContractAccessRecord,
  ContractDetailRecord,
  ContractEventRecord,
  ContractSummaryRecord,
  EventKeysetCursorInput,
  InsertContractEventInput,
  KeysetCursorInput,
} from './contracts.types.js';
import {
  type CancelContractDto,
  type CheckAvailabilityQueryDto,
  type CompleteContractDto,
  ContractDetailResponseDto,
  ContractEventResponseDto,
  ContractItemResponseDto,
  ListingAvailabilityResponseDto,
  ListContractEventsQueryDto,
  ListContractEventsResponseDto,
  ListContractsQueryDto,
  ListContractsResponseDto,
  ListMyContractsQueryDto,
} from './dto/contracts.dto.js';

export interface ContractReviewContextSummary {
  readonly contractId: string;
  readonly status: ContractAccessRecord['status'];
  readonly tenantUserId: string;
  readonly landlordId: string;
  readonly listingId: string;
  readonly apartmentId: string;
  readonly plannedStart: string;
  readonly plannedEnd: string;
}

/** Availability checks, active contracts, lifecycle transitions, and immutable contract audit events. */
@Injectable()
export class ContractsService {
  constructor(
    @Inject(ContractsRepository)
    private readonly repository: ContractsRepository,
    @Inject(PropertiesFacade)
    private readonly propertiesFacade: PropertiesFacade,
    @Inject(IdentityFacade)
    private readonly identityFacade: IdentityFacade,
    @Inject(Logger)
    private readonly logger: Logger,
    @Inject(NotificationEventPublisher)
    private readonly notificationEvents: NotificationEventPublisher,
  ) {}

  async checkListingAvailability(
    listingIdRaw: string,
    query: CheckAvailabilityQueryDto,
  ): Promise<ListingAvailabilityResponseDto> {
    const listingId = parseBigIntId(listingIdRaw, 'listingId');
    const [listing, isAvailable] = await Promise.all([
      this.propertiesFacade.getListingForRental(listingIdRaw),
      this.repository.isListingAvailable({
        listingId,
        start: new Date(query.start),
        end: new Date(query.end),
      }),
    ]);

    if (!listing) {
      throw DomainError.notFound('LISTING_NOT_FOUND', 'Listing not found.');
    }

    return ListingAvailabilityResponseDto.create({
      listing_id: listingIdRaw,
      is_available: isAvailable,
    } satisfies ListingAvailabilityResponseDto);
  }

  async listMyContracts(
    actor: AuthenticatedUser,
    query: ListMyContractsQueryDto,
  ): Promise<ListContractsResponseDto> {
    const callerUserId = parseBigIntId(actor.userId, 'userId');
    const cursor = parseKeysetCursor(query);

    const page = await this.repository.findMyContractsKeyset({
      callerUserId,
      ...(query.status !== undefined ? { status: query.status } : {}),
      cursor,
      limit: query.limit,
    });

    const tenantsById = await this.loadTenantSummaries(page.items);

    return ListContractsResponseDto.create({
      items: page.items.map((item) =>
        toContractItemResponse(
          item,
          tenantsById.get(item.rental_applications.user_id.toString()) ?? null,
        ),
      ),
      next_cursor: toNextCursorDto(page.nextCursor),
      has_more: page.nextCursor !== null,
    } satisfies ListContractsResponseDto);
  }

  async listContracts(
    query: ListContractsQueryDto,
  ): Promise<ListContractsResponseDto> {
    const cursor = parseKeysetCursor(query);

    const page = await this.repository.findContractsKeyset({
      ...(query.status !== undefined ? { status: query.status } : {}),
      ...(query.apartment_id !== undefined
        ? { apartmentId: parseBigIntId(query.apartment_id, 'apartment_id') }
        : {}),
      ...(query.listing_id !== undefined
        ? { listingId: parseBigIntId(query.listing_id, 'listing_id') }
        : {}),
      ...(query.tenant_user_id !== undefined
        ? {
            tenantUserId: parseBigIntId(query.tenant_user_id, 'tenant_user_id'),
          }
        : {}),
      cursor,
      limit: query.limit,
    });

    const tenantsById = await this.loadTenantSummaries(page.items);

    return ListContractsResponseDto.create({
      items: page.items.map((item) =>
        toContractItemResponse(
          item,
          tenantsById.get(item.rental_applications.user_id.toString()) ?? null,
        ),
      ),
      next_cursor: toNextCursorDto(page.nextCursor),
      has_more: page.nextCursor !== null,
    } satisfies ListContractsResponseDto);
  }

  async getContractById(
    actor: AuthenticatedUser,
    contractIdRaw: string,
  ): Promise<ContractDetailResponseDto> {
    const contractId = parseBigIntId(contractIdRaw, 'contractId');
    const contract = await this.repository.findContractById(contractId);

    assertContractReadAccess(actor, contract);

    const tenantsById = await this.loadTenantSummaries([contract]);
    return toContractDetailResponse(
      contract,
      tenantsById.get(contract.rental_applications.user_id.toString()) ?? null,
    );
  }

  async listContractEvents(
    actor: AuthenticatedUser,
    contractIdRaw: string,
    query: ListContractEventsQueryDto,
  ): Promise<ListContractEventsResponseDto> {
    const contractId = parseBigIntId(contractIdRaw, 'contractId');
    const cursor = parseEventKeysetCursor(query);
    const [contractAccess, page] = await Promise.all([
      this.repository.findContractAccessById(contractId),
      this.repository.findContractEventsKeyset({
        contractId,
        cursor,
        limit: query.limit,
      }),
    ]);

    assertContractReadAccess(actor, contractAccess);

    return ListContractEventsResponseDto.create({
      items: page.items.map(toContractEventResponse),
      next_cursor: toEventNextCursorDto(page.nextCursor),
      has_more: page.nextCursor !== null,
    } satisfies ListContractEventsResponseDto);
  }

  async completeContract(
    actor: AuthenticatedUser,
    contractIdRaw: string,
    dto: CompleteContractDto,
  ): Promise<ContractDetailResponseDto> {
    return this.transitionContract(
      'completed',
      actor,
      contractIdRaw,
      dto.note,
      'Contract completed before extension approval.',
    );
  }

  async cancelContract(
    actor: AuthenticatedUser,
    contractIdRaw: string,
    dto: CancelContractDto,
  ): Promise<ContractDetailResponseDto> {
    return this.transitionContract(
      'cancelled',
      actor,
      contractIdRaw,
      dto.note,
      'Contract cancelled before extension approval.',
    );
  }

  async deleteContract(
    actor: AuthenticatedUser,
    contractIdRaw: string,
  ): Promise<void> {
    const contractId = parseBigIntId(contractIdRaw, 'contractId');
    await this.repository.softDeleteContract({ contractId });

    this.logger.log(
      { contractId: contractIdRaw, actorUserId: actor.userId },
      'Contract soft-deleted',
    );
  }

  // =========================================================
  // Sibling Slice & Facade Internal Operations
  // =========================================================

  async isListingAvailableForFacade(
    listingIdRaw: string,
    start: Date,
    end: Date,
    excludeContractId?: bigint,
  ): Promise<boolean> {
    if (start.getTime() >= end.getTime()) {
      return false;
    }

    const listingId = parseBigIntId(listingIdRaw, 'listingId');
    return this.repository.isListingAvailable({
      listingId,
      start,
      end,
      ...(excludeContractId !== undefined ? { excludeContractId } : {}),
    });
  }

  async findUnavailableListingIdsForFacade(
    listingIdsRaw: readonly string[],
    start: Date,
    end: Date,
  ): Promise<ReadonlySet<string>> {
    if (listingIdsRaw.length === 0 || start.getTime() >= end.getTime()) {
      return new Set();
    }

    const uniqueIds = Array.from(
      new Set(listingIdsRaw.map((id) => parseBigIntId(id, 'listingId'))),
    );
    const unavailable = await this.repository.findUnavailableListingIds(
      uniqueIds,
      start,
      end,
    );

    return new Set(unavailable.map((id) => id.toString()));
  }

  formatContractDetailResponse(
    record: ContractDetailRecord,
    tenant: PublicUserSummary | null,
  ): ContractDetailResponseDto {
    return toContractDetailResponse(record, tenant);
  }

  async getContractDetailRecordById(
    contractId: bigint,
  ): Promise<ContractDetailRecord | null> {
    return this.repository.findContractById(contractId);
  }

  async insertContractEventForExtension(
    input: InsertContractEventInput,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    await this.repository.insertContractEvent(input, tx);
  }

  async getContractAccessForExtension(
    contractIdRaw: string,
  ): Promise<ContractAccessRecord | null> {
    const contractId = parseBigIntId(contractIdRaw, 'contractId');
    return this.repository.findContractAccessById(contractId);
  }

  async getContractForReviewForFacade(
    contractIdRaw: string,
  ): Promise<ContractReviewContextSummary | null> {
    const contractId = parseBigIntId(contractIdRaw, 'contractId');
    const row = await this.repository.getContractReviewContext(contractId);
    if (!row) {
      return null;
    }

    return {
      contractId: row.id.toString(),
      status: row.status,
      tenantUserId: row.rental_applications.user_id.toString(),
      landlordId:
        row.rental_applications.listings.apartments.landlord_id.toString(),
      listingId: row.rental_applications.listing_id.toString(),
      apartmentId: row.rental_applications.listings.apartment_id.toString(),
      plannedStart: row.planned_start.toISOString(),
      plannedEnd: row.planned_end.toISOString(),
    };
  }

  async hasOverlappingCompletedContractForFacade(
    reviewerContractIdRaw: string,
    reviewedUserIdRaw: string,
  ): Promise<boolean> {
    const reviewerContractId = parseBigIntId(
      reviewerContractIdRaw,
      'reviewerContractId',
    );
    const reviewedUserId = parseBigIntId(reviewedUserIdRaw, 'reviewedUserId');

    const reviewerContract =
      await this.repository.getContractReviewContext(reviewerContractId);
    if (
      !reviewerContract ||
      reviewerContract.status !== 'completed' ||
      reviewerContract.planned_start.getTime() >=
        reviewerContract.planned_end.getTime()
    ) {
      return false;
    }

    return this.repository.hasOverlappingCompletedContract({
      excludeContractId: reviewerContractId,
      reviewedUserId,
      apartmentId: reviewerContract.rental_applications.listings.apartment_id,
      plannedStart: reviewerContract.planned_start,
      plannedEnd: reviewerContract.planned_end,
    });
  }

  // =========================================================
  // Private Helpers
  // =========================================================

  private async transitionContract(
    targetStatus: 'completed' | 'cancelled',
    actor: AuthenticatedUser,
    contractIdRaw: string,
    note: string | undefined,
    extensionCancelReason: string,
  ): Promise<ContractDetailResponseDto> {
    const contractId = parseBigIntId(contractIdRaw, 'contractId');
    const actorUserId = parseBigIntId(actor.userId, 'userId');

    const transition = await this.repository.transitionContractAtomic({
      contractId,
      targetStatus,
      actorUserId,
      ...(note !== undefined ? { note } : {}),
      extensionCancelReason,
    });

    const [contract, tenantsById] = await Promise.all([
      this.repository.findContractById(contractId),
      this.identityFacade.getPublicUserSummaries([
        transition.tenant_user_id.toString(),
      ]),
    ]);
    if (!contract) {
      throw DomainError.notFound('CONTRACT_NOT_FOUND', 'Contract not found.');
    }

    this.logger.log(
      {
        contractId: contractIdRaw,
        actorUserId: actor.userId,
        status: targetStatus,
        cancelledExtensionsCount: transition.cancelled_extensions_count,
      },
      `Contract marked as ${targetStatus}`,
    );

    const tenantUserId = contract.rental_applications.user_id.toString();
    const landlordId =
      contract.rental_applications.listings.apartments.landlord_id.toString();
    const listingTitle = contract.rental_applications.listings.title;

    if (targetStatus === 'completed') {
      await this.notificationEvents.publish(
        NOTIFICATION_EVENTS.CONTRACT_COMPLETED,
        {
          contractId: contract.id.toString(),
          tenantUserId,
          landlordId,
          listingTitle,
        },
      );
    } else {
      await this.notificationEvents.publish(
        NOTIFICATION_EVENTS.CONTRACT_CANCELLED,
        {
          contractId: contract.id.toString(),
          tenantUserId,
          landlordId,
          listingTitle,
          ...(note !== undefined ? { note } : {}),
        },
      );
    }

    return toContractDetailResponse(
      contract,
      tenantsById.get(contract.rental_applications.user_id.toString()) ?? null,
    );
  }

  private async loadTenantSummaries(
    contracts: readonly ContractSummaryRecord[],
  ): Promise<ReadonlyMap<string, PublicUserSummary>> {
    const tenantIds = Array.from(
      new Set(
        contracts.map((contract) =>
          contract.rental_applications.user_id.toString(),
        ),
      ),
    );
    if (tenantIds.length === 0) {
      return new Map();
    }

    return this.identityFacade.getPublicUserSummaries(tenantIds);
  }
}

function assertContractReadAccess<
  T extends Pick<ContractAccessRecord, 'status' | 'rental_applications'>,
>(actor: AuthenticatedUser, contract: T | null): asserts contract is T {
  const isAdmin = hasAnyRole(actor, ['admin']);
  if (!contract || (contract.status === 'deleted' && !isAdmin)) {
    throw DomainError.notFound('CONTRACT_NOT_FOUND', 'Contract not found.');
  }

  if (hasAnyRole(actor, ['staff', 'moderator', 'admin'])) {
    return;
  }

  const callerId = parseBigIntId(actor.userId, 'userId');
  const isTenant = contract.rental_applications.user_id === callerId;
  const isLandlord =
    contract.rental_applications.listings.apartments.landlord_id === callerId;

  if (!isTenant && !isLandlord) {
    throw DomainError.forbidden(
      'CONTRACT_ACCESS_DENIED',
      'You do not have permission to access this contract.',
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

function parseEventKeysetCursor(query: {
  readonly after_event_time?: string | undefined;
  readonly after_id?: string | undefined;
}): EventKeysetCursorInput | undefined {
  if (query.after_event_time === undefined || query.after_id === undefined) {
    return undefined;
  }
  return {
    afterEventTime: new Date(query.after_event_time),
    afterEventId: parseBigIntId(query.after_id, 'after_id'),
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

function toEventNextCursorDto(cursor: EventKeysetCursorInput | null): {
  readonly after_event_time: string;
  readonly after_id: string;
} | null {
  if (!cursor) {
    return null;
  }
  return {
    after_event_time: cursor.afterEventTime.toISOString(),
    after_id: cursor.afterEventId.toString(),
  };
}

function toContractItemFields(
  record: ContractSummaryRecord,
  tenant: PublicUserSummary | null,
) {
  const listing = record.rental_applications.listings;
  return {
    contract_id: record.id.toString(),
    status: record.status,
    rental_application_id: record.rental_application_id.toString(),
    planned_start: record.planned_start.toISOString(),
    planned_end: record.planned_end.toISOString(),
    deposit_amount: Number(record.deposit_amount),
    agreed_rent: Number(record.agreed_rent),
    confirmed_at: record.confirmed_at.toISOString(),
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
    listing: {
      listing_id: listing.id.toString(),
      apartment_id: listing.apartment_id.toString(),
      landlord_id: listing.apartments.landlord_id.toString(),
      room_number: listing.room_number,
      title: listing.title,
      rental_mode: listing.rental_mode,
      payment_frequency: listing.payment_frequency,
      city: listing.apartments.city,
      neighborhood: listing.apartments.neighborhood,
    },
  };
}

function toContractItemResponse(
  record: ContractSummaryRecord,
  tenant: PublicUserSummary | null,
): ContractItemResponseDto {
  return ContractItemResponseDto.create(
    toContractItemFields(record, tenant) satisfies ContractItemResponseDto,
  );
}

function toContractDetailResponse(
  record: ContractDetailRecord,
  tenant: PublicUserSummary | null,
): ContractDetailResponseDto {
  return ContractDetailResponseDto.create({
    ...toContractItemFields(record, tenant),
    contract_terms: record.contract_terms,
  } satisfies ContractDetailResponseDto);
}

function toContractEventResponse(
  record: ContractEventRecord,
): ContractEventResponseDto {
  return ContractEventResponseDto.create({
    event_id: record.event_id.toString(),
    contract_id: record.contract_id.toString(),
    event_type: record.event_type,
    event_time: record.event_time.toISOString(),
    note: record.note,
    actor_user_id:
      record.actor_user_id !== null ? record.actor_user_id.toString() : null,
  } satisfies ContractEventResponseDto);
}
