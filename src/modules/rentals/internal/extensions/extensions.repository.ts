import { Inject, Injectable } from '@nestjs/common';
import type {
  assignment_priority,
  Prisma,
} from '../../../../generated/prisma/client.js';
import {
  parsePgRaiseMessage,
  parsePrismaError,
} from '../../../../platform/database/prisma-error.mapper.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import { throwIfOperationsPgRaiseError } from '../../../operations/public/operations-pg-error.js';
import type {
  CreateExtensionInput,
  ExtensionAccessRecord,
  ExtensionRequestRecord,
  KeysetCursorInput,
  KeysetPageResult,
  ListLandlordExtensionsInput,
  ListModerationExtensionsInput,
  ListMyExtensionsInput,
  ListStaffExtensionsInput,
  TransitionExtensionStatusInput,
} from './extensions.types.js';

type DbClient = PrismaService | Prisma.TransactionClient;

const EXTENSION_CONTRACT_SELECT = {
  id: true,
  status: true,
  planned_start: true,
  planned_end: true,
  rental_applications: {
    select: {
      id: true,
      user_id: true,
      listing_id: true,
      listings: {
        select: {
          id: true,
          apartment_id: true,
          room_number: true,
          title: true,
          rental_mode: true,
          apartments: {
            select: {
              id: true,
              landlord_id: true,
              city: true,
              neighborhood: true,
            },
          },
        },
      },
    },
  },
} as const satisfies Prisma.contractsSelect;

const EXTENSION_SELECT = {
  request_id: true,
  contract_id: true,
  requested_end: true,
  status: true,
  note: true,
  assignment_id: true,
  created_at: true,
  updated_at: true,
  contracts: {
    select: EXTENSION_CONTRACT_SELECT,
  },
} as const satisfies Prisma.extension_requestsSelect;

const EXTENSION_ACCESS_SELECT = {
  ...EXTENSION_SELECT,
  staff_assignments: {
    select: {
      assignment_id: true,
      staff_id: true,
    },
  },
} as const satisfies Prisma.extension_requestsSelect;

@Injectable()
export class ExtensionsRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  async runInTransaction<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(fn);
  }

  async createExtensionRequest(
    input: CreateExtensionInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ExtensionRequestRecord> {
    const run = async (db: Prisma.TransactionClient) => {
      try {
        const created = await db.extension_requests.create({
          data: {
            contract_id: input.contractId,
            requested_end: input.requestedEnd,
            status: 'pending',
            assignment_id: null,
            note: input.note ?? null,
          },
          select: EXTENSION_SELECT,
        });

        await db.contract_events.create({
          data: {
            contract_id: input.contractId,
            event_type: 'extension_requested',
            actor_user_id: input.actorUserId,
            note: input.note ?? null,
          },
        });

        return created;
      } catch (error: unknown) {
        mapExtensionsPersistenceError(error);
      }
    };

    return tx ? run(tx) : this.prisma.$transaction(run);
  }

  async findExtensionById(
    requestId: bigint,
    tx?: Prisma.TransactionClient,
  ): Promise<ExtensionRequestRecord | null> {
    const db: DbClient = tx ?? this.prisma;
    return db.extension_requests.findUnique({
      where: { request_id: requestId },
      select: EXTENSION_SELECT,
    });
  }

  async findExtensionAccessById(
    requestId: bigint,
    tx?: Prisma.TransactionClient,
  ): Promise<ExtensionAccessRecord | null> {
    const db: DbClient = tx ?? this.prisma;
    return db.extension_requests.findUnique({
      where: { request_id: requestId },
      select: EXTENSION_ACCESS_SELECT,
    });
  }

  async findMyExtensionsKeyset(
    input: ListMyExtensionsInput,
  ): Promise<KeysetPageResult<ExtensionRequestRecord>> {
    const where: Prisma.extension_requestsWhereInput = {
      ...(input.status !== undefined ? { status: input.status } : {}),
      contracts: {
        rental_applications: {
          user_id: input.userId,
        },
      },
      ...(input.cursor ? buildCreatedAtKeysetWhere(input.cursor) : {}),
    };

    const rows = await this.prisma.extension_requests.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { request_id: 'desc' }],
      take: input.limit + 1,
      select: EXTENSION_SELECT,
    });

    return toCreatedAtKeysetPageResult(rows, input.limit);
  }

  async findLandlordExtensionsKeyset(
    input: ListLandlordExtensionsInput,
  ): Promise<KeysetPageResult<ExtensionRequestRecord>> {
    const where: Prisma.extension_requestsWhereInput = {
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.contractId !== undefined
        ? { contract_id: input.contractId }
        : {}),
      contracts: {
        rental_applications: {
          listings: {
            apartments: {
              landlord_id: input.landlordId,
            },
          },
        },
      },
      ...(input.cursor ? buildCreatedAtKeysetWhere(input.cursor) : {}),
    };

    const rows = await this.prisma.extension_requests.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { request_id: 'desc' }],
      take: input.limit + 1,
      select: EXTENSION_SELECT,
    });

    return toCreatedAtKeysetPageResult(rows, input.limit);
  }

  async findModerationExtensionsKeyset(
    input: ListModerationExtensionsInput,
  ): Promise<KeysetPageResult<ExtensionRequestRecord>> {
    const filters: Prisma.extension_requestsWhereInput[] = [];
    if (input.status !== undefined) {
      filters.push({ status: input.status });
    }
    if (input.unassigned === true) {
      filters.push({ assignment_id: null });
    } else if (input.unassigned === false) {
      filters.push({ assignment_id: { not: null } });
    }
    if (input.contractId !== undefined) {
      filters.push({ contract_id: input.contractId });
    }
    if (input.cursor) {
      filters.push(buildCreatedAtKeysetWhere(input.cursor));
    }

    const rows = await this.prisma.extension_requests.findMany({
      ...(filters.length > 0 ? { where: { AND: filters } } : {}),
      orderBy: [{ created_at: 'desc' }, { request_id: 'desc' }],
      take: input.limit + 1,
      select: EXTENSION_SELECT,
    });

    return toCreatedAtKeysetPageResult(rows, input.limit);
  }

  async findStaffExtensionsKeyset(
    input: ListStaffExtensionsInput,
  ): Promise<KeysetPageResult<ExtensionRequestRecord>> {
    const where: Prisma.extension_requestsWhereInput = {
      staff_assignments: {
        is: {
          staff_id: input.staffId,
          concern_code: 'extension',
        },
      },
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.cursor ? buildCreatedAtKeysetWhere(input.cursor) : {}),
    };

    const rows = await this.prisma.extension_requests.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { request_id: 'desc' }],
      take: input.limit + 1,
      select: EXTENSION_SELECT,
    });

    return toCreatedAtKeysetPageResult(rows, input.limit);
  }

  async updateStatus(
    input: TransitionExtensionStatusInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ExtensionRequestRecord> {
    const db: DbClient = tx ?? this.prisma;
    const statusFilter =
      typeof input.expectedStatus === 'string'
        ? input.expectedStatus
        : { in: [...input.expectedStatus] };

    try {
      const updated = await db.extension_requests.updateMany({
        where: {
          request_id: input.requestId,
          status: statusFilter,
        },
        data: {
          status: input.nextStatus,
          ...(input.note !== undefined ? { note: input.note } : {}),
        },
      });

      if (updated.count === 0) {
        const existing = await db.extension_requests.findUnique({
          where: { request_id: input.requestId },
          select: { status: true },
        });

        if (!existing) {
          throw DomainError.notFound(
            'EXTENSION_REQUEST_NOT_FOUND',
            'Extension request not found.',
          );
        }

        throw DomainError.conflict(
          'INVALID_EXTENSION_TRANSITION',
          `Extension request cannot transition from '${existing.status}' to '${input.nextStatus}'.`,
        );
      }

      return await db.extension_requests.findUniqueOrThrow({
        where: { request_id: input.requestId },
        select: EXTENSION_SELECT,
      });
    } catch (error: unknown) {
      mapExtensionsPersistenceError(error);
    }
  }

  async assignExtensionAtomic(input: {
    readonly requestId: bigint;
    readonly staffId: bigint;
    readonly assignedByModId?: bigint | undefined;
    readonly actorUserId: bigint;
    readonly priority: assignment_priority;
    readonly dueAt?: Date | undefined;
    readonly notes?: string | undefined;
  }): Promise<{
    readonly tenant_user_id: bigint;
    readonly assignment_id: bigint;
  }> {
    try {
      const rows = await this.prisma.$queryRaw<
        Array<{
          readonly tenant_user_id: bigint;
          readonly assignment_id: bigint;
        }>
      >`
        SELECT tenant_user_id, assignment_id
        FROM rentals_assign_extension(
          ${input.requestId}::bigint,
          ${input.staffId}::bigint,
          ${input.assignedByModId ?? null}::bigint,
          ${input.actorUserId}::bigint,
          ${input.priority}::assignment_priority,
          ${input.dueAt ?? null}::timestamptz,
          ${input.notes ?? null}::text
        )
      `;
      const row = rows[0];
      if (!row) {
        throw DomainError.notFound(
          'EXTENSION_REQUEST_NOT_FOUND',
          'Extension request not found.',
        );
      }
      return row;
    } catch (error: unknown) {
      mapExtensionsPersistenceError(error);
    }
  }

  async closeExtensionAtomic(input: {
    readonly requestId: bigint;
    readonly actorUserId: bigint;
    readonly isModOrAdmin: boolean;
    readonly action: 'withdraw' | 'staff_refuse';
    readonly note?: string | undefined;
  }): Promise<{
    readonly tenant_user_id: bigint;
    readonly contract_id: bigint;
    readonly assignment_id: bigint | null;
  }> {
    try {
      const rows = await this.prisma.$queryRaw<
        Array<{
          readonly tenant_user_id: bigint;
          readonly contract_id: bigint;
          readonly assignment_id: bigint | null;
        }>
      >`
        SELECT tenant_user_id, contract_id, assignment_id
        FROM rentals_close_extension(
          ${input.requestId}::bigint,
          ${input.actorUserId}::bigint,
          ${input.isModOrAdmin}::boolean,
          ${input.action}::text,
          ${input.note ?? null}::text
        )
      `;
      const row = rows[0];
      if (!row) {
        throw DomainError.notFound(
          'EXTENSION_REQUEST_NOT_FOUND',
          'Extension request not found.',
        );
      }
      return row;
    } catch (error: unknown) {
      mapExtensionsPersistenceError(error);
    }
  }

  async approveExtensionAtomic(input: {
    readonly requestId: bigint;
    readonly actorUserId: bigint;
    readonly isModOrAdmin: boolean;
    readonly note?: string | undefined;
  }): Promise<{
    readonly tenant_user_id: bigint;
    readonly contract_id: bigint;
  }> {
    try {
      const rows = await this.prisma.$queryRaw<
        Array<{
          readonly tenant_user_id: bigint;
          readonly contract_id: bigint;
        }>
      >`
        SELECT tenant_user_id, contract_id
        FROM rentals_approve_extension(
          ${input.requestId}::bigint,
          ${input.actorUserId}::bigint,
          ${input.isModOrAdmin}::boolean,
          ${input.note ?? null}::text
        )
      `;
      const row = rows[0];
      if (!row) {
        throw DomainError.notFound(
          'EXTENSION_REQUEST_NOT_FOUND',
          'Extension request not found.',
        );
      }
      return row;
    } catch (error: unknown) {
      mapExtensionsPersistenceError(error);
    }
  }
}

function buildCreatedAtKeysetWhere(cursor: KeysetCursorInput): {
  readonly OR: [
    { readonly created_at: { readonly lt: Date } },
    { readonly created_at: Date; readonly request_id: { readonly lt: bigint } },
  ];
} {
  return {
    OR: [
      { created_at: { lt: cursor.afterCreatedAt } },
      {
        created_at: cursor.afterCreatedAt,
        request_id: { lt: cursor.afterId },
      },
    ],
  };
}

function toCreatedAtKeysetPageResult<
  TRecord extends { readonly created_at: Date; readonly request_id: bigint },
>(rows: readonly TRecord[], limit: number): KeysetPageResult<TRecord> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const lastItem = items[items.length - 1];

  return {
    items,
    nextCursor:
      hasMore && lastItem
        ? { afterCreatedAt: lastItem.created_at, afterId: lastItem.request_id }
        : null,
  };
}

function mapExtensionsPersistenceError(error: unknown): never {
  if (error instanceof DomainError) {
    throw error;
  }

  throwIfOperationsPgRaiseError(error);

  const raiseMessage = parsePgRaiseMessage(error);
  if (raiseMessage) {
    const [code, arg1, arg2] = raiseMessage.split(':');
    switch (code) {
      case 'EXTENSION_REQUEST_NOT_FOUND':
        throw DomainError.notFound(
          'EXTENSION_REQUEST_NOT_FOUND',
          'Extension request not found.',
        );
      case 'EXTENSION_NOT_LANDLORD_APPROVED':
        throw DomainError.conflict(
          'EXTENSION_NOT_LANDLORD_APPROVED',
          'Only landlord-approved extension requests can be assigned to staff.',
        );
      case 'EXTENSION_ALREADY_ASSIGNED':
        throw DomainError.conflict(
          'EXTENSION_ALREADY_ASSIGNED',
          'Extension request already has an assigned staff member.',
        );
      case 'EXTENSION_ACCESS_DENIED':
        throw DomainError.forbidden(
          'EXTENSION_ACCESS_DENIED',
          arg1 === 'withdraw'
            ? 'You can only withdraw your own extension requests.'
            : 'You must be the assigned staff member, a moderator, or an admin.',
        );
      case 'INVALID_EXTENSION_TRANSITION':
        throw DomainError.conflict(
          'INVALID_EXTENSION_TRANSITION',
          `Cannot ${arg1 ?? 'transition'} extension request in '${arg2 ?? 'unknown'}' status.`,
        );
      case 'CONTRACT_NOT_ACTIVE':
        throw DomainError.conflict(
          'CONTRACT_NOT_ACTIVE',
          'Cannot extend a contract that is no longer active.',
        );
      case 'INVALID_EXTENSION_END':
        throw DomainError.validation(
          'INVALID_EXTENSION_END',
          'requested_end must be after the current contract planned_end.',
          { field: 'requested_end' },
        );
      default:
        break;
    }
  }

  const dbError = parsePrismaError(error);
  if (!dbError) {
    throw error;
  }

  if (dbError.kind === 'EXCLUSION') {
    throw DomainError.conflict(
      'LISTING_UNAVAILABLE',
      'The listing is unavailable for the requested extension dates.',
    );
  }

  if (dbError.kind === 'UNIQUE') {
    if (dbError.target.includes('uq_extension_requests_open_contract')) {
      throw DomainError.conflict(
        'OPEN_EXTENSION_EXISTS',
        'An open extension request already exists for this contract.',
        { field: 'contract_id' },
      );
    }
    if (dbError.target.includes('uq_extension_requests_assignment')) {
      throw DomainError.conflict(
        'EXTENSION_ASSIGNMENT_CONFLICT',
        'This assignment is already linked to another extension request.',
        { field: 'assignment_id' },
      );
    }
    throw DomainError.conflict(
      'CONFLICT',
      'A conflicting extension request already exists.',
    );
  }

  if (dbError.kind === 'FOREIGN_KEY') {
    if (dbError.target.includes('fk_extension_requests_contract')) {
      throw DomainError.notFound('CONTRACT_NOT_FOUND', 'Contract not found.');
    }
    if (dbError.target.includes('fk_extension_requests_assignment')) {
      throw DomainError.notFound(
        'ASSIGNMENT_NOT_FOUND',
        'Staff assignment not found.',
      );
    }
    throw DomainError.notFound(
      'RESOURCE_NOT_FOUND',
      'Referenced record was not found.',
    );
  }

  if (dbError.kind === 'CHECK') {
    throw DomainError.validation(
      'CONSTRAINT_VIOLATION',
      'Input violates database constraints.',
    );
  }

  if (dbError.kind === 'NOT_FOUND') {
    throw DomainError.notFound(
      'EXTENSION_REQUEST_NOT_FOUND',
      'Extension request not found.',
    );
  }

  throw error;
}
