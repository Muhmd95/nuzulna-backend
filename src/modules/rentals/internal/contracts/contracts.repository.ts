import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { parsePrismaError } from '../../../../platform/database/prisma-error.mapper.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type {
  CheckAvailabilityInput,
  ContractAccessRecord,
  ContractDetailRecord,
  ContractEventRecord,
  ContractReviewContextRecord,
  ContractSummaryRecord,
  CreateContractTxInput,
  EventKeysetCursorInput,
  InsertContractEventInput,
  KeysetCursorInput,
  KeysetPageResult,
  ListContractEventsInput,
  ListContractsInput,
  ListMyContractsInput,
  SoftDeleteContractInput,
  TransitionContractResult,
  TransitionContractStatusInput,
  UpdateContractPlannedEndTxInput,
} from './contracts.types.js';

type DbClient = PrismaService | Prisma.TransactionClient;

const CONTRACT_LISTING_SELECT = {
  id: true,
  apartment_id: true,
  room_number: true,
  title: true,
  rental_mode: true,
  payment_frequency: true,
  apartments: {
    select: {
      id: true,
      landlord_id: true,
      city: true,
      neighborhood: true,
    },
  },
} as const satisfies Prisma.listingsSelect;

const CONTRACT_SUMMARY_SELECT = {
  id: true,
  status: true,
  rental_application_id: true,
  planned_start: true,
  planned_end: true,
  deposit_amount: true,
  agreed_rent: true,
  confirmed_at: true,
  created_at: true,
  updated_at: true,
  rental_applications: {
    select: {
      id: true,
      user_id: true,
      listing_id: true,
      listings: {
        select: CONTRACT_LISTING_SELECT,
      },
    },
  },
} as const satisfies Prisma.contractsSelect;

const CONTRACT_DETAIL_SELECT = {
  ...CONTRACT_SUMMARY_SELECT,
  contract_terms: true,
} as const satisfies Prisma.contractsSelect;

const CONTRACT_ACCESS_SELECT = {
  id: true,
  status: true,
  rental_application_id: true,
  planned_start: true,
  planned_end: true,
  rental_applications: {
    select: {
      user_id: true,
      listing_id: true,
      listings: {
        select: {
          apartment_id: true,
          apartments: {
            select: {
              landlord_id: true,
            },
          },
        },
      },
    },
  },
} as const satisfies Prisma.contractsSelect;

const CONTRACT_EVENT_SELECT = {
  event_id: true,
  contract_id: true,
  event_type: true,
  event_time: true,
  note: true,
  actor_user_id: true,
} as const satisfies Prisma.contract_eventsSelect;

@Injectable()
export class ContractsRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  async runInTransaction<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(fn);
  }

  async isListingAvailable(
    input: CheckAvailabilityInput,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    const db: DbClient = tx ?? this.prisma;
    const rows = await db.$queryRaw<
      readonly { readonly is_available: boolean }[]
    >`
      SELECT is_listing_available(
        ${input.listingId}::bigint,
        ${input.start}::timestamptz,
        ${input.end}::timestamptz,
        ${input.excludeContractId ?? null}::bigint
      ) AS is_available
    `;
    return rows[0]?.is_available ?? false;
  }

  async findUnavailableListingIds(
    listingIds: readonly bigint[],
    start: Date,
    end: Date,
  ): Promise<readonly bigint[]> {
    if (listingIds.length === 0) {
      return [];
    }

    const rows = await this.prisma.$queryRaw<
      readonly { readonly listing_id: string }[]
    >`
      SELECT listing_id::text AS listing_id
      FROM get_unavailable_listing_ids(
        ${[...listingIds]}::bigint[],
        ${start}::timestamptz,
        ${end}::timestamptz
      )
    `;
    return rows.map((row) => BigInt(row.listing_id));
  }

  async createContractWithEvents(
    input: CreateContractTxInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ContractDetailRecord> {
    const run = async (db: Prisma.TransactionClient) => {
      try {
        const created = await db.contracts.create({
          data: {
            status: 'active',
            rental_application_id: input.rentalApplicationId,
            planned_start: input.plannedStart,
            planned_end: input.plannedEnd,
            deposit_amount: input.depositAmount,
            agreed_rent: input.agreedRent,
            contract_terms: input.contractTerms,
          },
          select: CONTRACT_DETAIL_SELECT,
        });

        await db.contract_events.createMany({
          data: [
            {
              contract_id: created.id,
              event_type: 'created',
              actor_user_id: input.actorUserId,
              note: null,
            },
            {
              contract_id: created.id,
              event_type: 'approved',
              actor_user_id: input.actorUserId,
              note: input.note ?? null,
            },
          ],
        });

        return created;
      } catch (error: unknown) {
        mapContractsPersistenceError(error);
      }
    };

    return tx ? run(tx) : this.prisma.$transaction(run);
  }

  async updateContractPlannedEnd(
    input: UpdateContractPlannedEndTxInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ContractDetailRecord> {
    const db: DbClient = tx ?? this.prisma;
    try {
      return await db.contracts.update({
        where: { id: input.contractId },
        data: { planned_end: input.plannedEnd },
        select: CONTRACT_DETAIL_SELECT,
      });
    } catch (error: unknown) {
      mapContractsPersistenceError(error);
    }
  }

  async insertContractEvent(
    input: InsertContractEventInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ContractEventRecord> {
    const db: DbClient = tx ?? this.prisma;
    try {
      return await db.contract_events.create({
        data: {
          contract_id: input.contractId,
          event_type: input.eventType,
          actor_user_id: input.actorUserId ?? null,
          note: input.note ?? null,
        },
        select: CONTRACT_EVENT_SELECT,
      });
    } catch (error: unknown) {
      mapContractsPersistenceError(error);
    }
  }

  async findContractById(
    contractId: bigint,
    tx?: Prisma.TransactionClient,
  ): Promise<ContractDetailRecord | null> {
    const db: DbClient = tx ?? this.prisma;
    return db.contracts.findUnique({
      where: { id: contractId },
      select: CONTRACT_DETAIL_SELECT,
    });
  }

  async findContractAccessById(
    contractId: bigint,
    tx?: Prisma.TransactionClient,
  ): Promise<ContractAccessRecord | null> {
    const db: DbClient = tx ?? this.prisma;
    return db.contracts.findUnique({
      where: { id: contractId },
      select: CONTRACT_ACCESS_SELECT,
    });
  }

  async findMyContractsKeyset(
    input: ListMyContractsInput,
  ): Promise<KeysetPageResult<ContractSummaryRecord>> {
    const where: Prisma.contractsWhereInput = {
      status: input.status !== undefined ? input.status : { not: 'deleted' },
      rental_applications: {
        OR: [
          { user_id: input.callerUserId },
          { listings: { apartments: { landlord_id: input.callerUserId } } },
        ],
      },
      ...(input.cursor ? buildCreatedAtKeysetWhere(input.cursor) : {}),
    };

    const rows = await this.prisma.contracts.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: CONTRACT_SUMMARY_SELECT,
    });

    return toCreatedAtKeysetPageResult(rows, input.limit);
  }

  async findContractsKeyset(
    input: ListContractsInput,
  ): Promise<KeysetPageResult<ContractSummaryRecord>> {
    const filters: Prisma.contractsWhereInput[] = [];

    if (input.status !== undefined) {
      filters.push({ status: input.status });
    }
    if (input.tenantUserId !== undefined) {
      filters.push({
        rental_applications: { user_id: input.tenantUserId },
      });
    }
    if (input.listingId !== undefined) {
      filters.push({
        rental_applications: { listing_id: input.listingId },
      });
    }
    if (input.apartmentId !== undefined) {
      filters.push({
        rental_applications: {
          listings: { apartment_id: input.apartmentId },
        },
      });
    }
    if (input.cursor) {
      filters.push(buildCreatedAtKeysetWhere(input.cursor));
    }

    const rows = await this.prisma.contracts.findMany({
      ...(filters.length > 0 ? { where: { AND: filters } } : {}),
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: CONTRACT_SUMMARY_SELECT,
    });

    return toCreatedAtKeysetPageResult(rows, input.limit);
  }

  async findContractEventsKeyset(
    input: ListContractEventsInput,
  ): Promise<KeysetPageResult<ContractEventRecord, EventKeysetCursorInput>> {
    const where: Prisma.contract_eventsWhereInput = {
      contract_id: input.contractId,
      ...(input.cursor ? buildEventKeysetWhere(input.cursor) : {}),
    };

    const rows = await this.prisma.contract_events.findMany({
      where,
      orderBy: [{ event_time: 'desc' }, { event_id: 'desc' }],
      take: input.limit + 1,
      select: CONTRACT_EVENT_SELECT,
    });

    return toEventKeysetPageResult(rows, input.limit);
  }

  async transitionToCompleted(
    input: TransitionContractStatusInput,
    tx?: Prisma.TransactionClient,
  ): Promise<TransitionContractResult> {
    return this.transitionActiveContract('completed', input, tx);
  }

  async transitionToCancelled(
    input: TransitionContractStatusInput,
    tx?: Prisma.TransactionClient,
  ): Promise<TransitionContractResult> {
    return this.transitionActiveContract('cancelled', input, tx);
  }

  async softDeleteContract(
    input: SoftDeleteContractInput,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const db: DbClient = tx ?? this.prisma;
    const updated = await db.contracts.updateMany({
      where: {
        id: input.contractId,
        status: { in: ['completed', 'cancelled'] },
      },
      data: { status: 'deleted' },
    });

    if (updated.count === 0) {
      const existing = await db.contracts.findUnique({
        where: { id: input.contractId },
        select: { status: true },
      });

      if (!existing) {
        throw DomainError.notFound('CONTRACT_NOT_FOUND', 'Contract not found.');
      }

      if (existing.status === 'deleted') {
        throw DomainError.conflict(
          'CONTRACT_ALREADY_DELETED',
          'Contract has already been deleted.',
        );
      }

      throw DomainError.conflict(
        'CONTRACT_NOT_DELETABLE',
        'Active contracts must be completed or cancelled before deletion.',
      );
    }
  }

  async getContractReviewContext(
    contractId: bigint,
  ): Promise<ContractReviewContextRecord | null> {
    return this.prisma.contracts.findUnique({
      where: { id: contractId },
      select: CONTRACT_ACCESS_SELECT,
    });
  }

  private async transitionActiveContract(
    targetStatus: 'completed' | 'cancelled',
    input: TransitionContractStatusInput,
    tx?: Prisma.TransactionClient,
  ): Promise<TransitionContractResult> {
    const run = async (db: Prisma.TransactionClient) => {
      try {
        const updated = await db.contracts.updateMany({
          where: {
            id: input.contractId,
            status: 'active',
          },
          data: { status: targetStatus },
        });

        if (updated.count === 0) {
          const existing = await db.contracts.findUnique({
            where: { id: input.contractId },
            select: { status: true },
          });

          if (!existing) {
            throw DomainError.notFound(
              'CONTRACT_NOT_FOUND',
              'Contract not found.',
            );
          }

          throw DomainError.conflict(
            'CONTRACT_NOT_ACTIVE',
            `Contract cannot be marked ${targetStatus} from status '${existing.status}'.`,
          );
        }

        const openExtensions = await db.extension_requests.findMany({
          where: {
            contract_id: input.contractId,
            status: { in: ['pending', 'landlord_approved'] },
          },
          select: {
            request_id: true,
            assignment_id: true,
          },
        });

        const cancelledExtensionAssignmentIds: bigint[] = [];
        if (openExtensions.length > 0) {
          const extensionNote = `Automatically refused because contract was ${targetStatus}.`;

          await db.extension_requests.updateMany({
            where: {
              request_id: {
                in: openExtensions.map((item) => item.request_id),
              },
            },
            data: {
              status: 'refused',
              note: extensionNote,
            },
          });

          await db.contract_events.createMany({
            data: openExtensions.map((item) => ({
              contract_id: input.contractId,
              event_type: 'extension_refused' as const,
              actor_user_id: input.actorUserId,
              note: `Extension request #${item.request_id.toString()} refused: ${extensionNote}`,
            })),
          });

          for (const ext of openExtensions) {
            if (ext.assignment_id !== null) {
              cancelledExtensionAssignmentIds.push(ext.assignment_id);
            }
          }
        }

        await db.contract_events.create({
          data: {
            contract_id: input.contractId,
            event_type: targetStatus,
            actor_user_id: input.actorUserId,
            note: input.note ?? null,
          },
        });

        const contract = await db.contracts.findUniqueOrThrow({
          where: { id: input.contractId },
          select: CONTRACT_DETAIL_SELECT,
        });

        return {
          contract,
          cancelledExtensionAssignmentIds,
        };
      } catch (error: unknown) {
        mapContractsPersistenceError(error);
      }
    };

    return tx ? run(tx) : this.prisma.$transaction(run);
  }
}

function buildCreatedAtKeysetWhere(cursor: KeysetCursorInput): {
  readonly OR: [
    { readonly created_at: { readonly lt: Date } },
    { readonly created_at: Date; readonly id: { readonly lt: bigint } },
  ];
} {
  return {
    OR: [
      { created_at: { lt: cursor.afterCreatedAt } },
      {
        created_at: cursor.afterCreatedAt,
        id: { lt: cursor.afterId },
      },
    ],
  };
}

function buildEventKeysetWhere(cursor: EventKeysetCursorInput): {
  readonly OR: [
    { readonly event_time: { readonly lt: Date } },
    { readonly event_time: Date; readonly event_id: { readonly lt: bigint } },
  ];
} {
  return {
    OR: [
      { event_time: { lt: cursor.afterEventTime } },
      {
        event_time: cursor.afterEventTime,
        event_id: { lt: cursor.afterEventId },
      },
    ],
  };
}

function toCreatedAtKeysetPageResult<
  TRecord extends { readonly created_at: Date; readonly id: bigint },
>(rows: readonly TRecord[], limit: number): KeysetPageResult<TRecord> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const lastItem = items[items.length - 1];

  return {
    items,
    nextCursor:
      hasMore && lastItem
        ? { afterCreatedAt: lastItem.created_at, afterId: lastItem.id }
        : null,
  };
}

function toEventKeysetPageResult<
  TRecord extends { readonly event_time: Date; readonly event_id: bigint },
>(
  rows: readonly TRecord[],
  limit: number,
): KeysetPageResult<TRecord, EventKeysetCursorInput> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const lastItem = items[items.length - 1];

  return {
    items,
    nextCursor:
      hasMore && lastItem
        ? {
            afterEventTime: lastItem.event_time,
            afterEventId: lastItem.event_id,
          }
        : null,
  };
}

function mapContractsPersistenceError(error: unknown): never {
  if (error instanceof DomainError) {
    throw error;
  }

  const dbError = parsePrismaError(error);
  if (!dbError) {
    throw error;
  }

  if (dbError.kind === 'EXCLUSION') {
    throw DomainError.conflict(
      'LISTING_UNAVAILABLE',
      'The listing is unavailable for the requested lease dates.',
    );
  }

  if (dbError.kind === 'UNIQUE') {
    if (dbError.target.includes('uq_contracts_rental_application')) {
      throw DomainError.conflict(
        'CONTRACT_ALREADY_EXISTS',
        'A contract already exists for this rental application.',
        { field: 'rental_application_id' },
      );
    }
    throw DomainError.conflict(
      'CONFLICT',
      'A conflicting contract record already exists.',
    );
  }

  if (dbError.kind === 'FOREIGN_KEY') {
    if (dbError.target.includes('fk_contracts_rental_application')) {
      throw DomainError.notFound(
        'APPLICATION_NOT_FOUND',
        'Rental application not found.',
      );
    }
    if (dbError.target.includes('fk_contract_events_contract')) {
      throw DomainError.notFound('CONTRACT_NOT_FOUND', 'Contract not found.');
    }
    if (dbError.target.includes('fk_contract_events_actor')) {
      throw DomainError.notFound('ACTOR_NOT_FOUND', 'Actor user not found.');
    }
    throw DomainError.notFound(
      'RESOURCE_NOT_FOUND',
      'Referenced record was not found.',
    );
  }

  if (dbError.kind === 'CHECK') {
    if (dbError.target.includes('chk_contracts_window')) {
      throw DomainError.validation(
        'INVALID_CONTRACT_WINDOW',
        'planned_end must be after planned_start.',
      );
    }
    if (
      dbError.target.includes('chk_contracts_deposit') ||
      dbError.target.includes('chk_contracts_rent')
    ) {
      throw DomainError.validation(
        'INVALID_CONTRACT_AMOUNT',
        'Agreed rent and deposit amounts must be non-negative.',
      );
    }
    throw DomainError.validation(
      'CONSTRAINT_VIOLATION',
      'Input violates database constraints.',
    );
  }

  if (dbError.kind === 'NOT_FOUND') {
    throw DomainError.notFound('CONTRACT_NOT_FOUND', 'Contract not found.');
  }

  throw error;
}
