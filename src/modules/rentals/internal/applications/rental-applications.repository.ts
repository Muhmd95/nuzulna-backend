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
  ApplicationAccessRecord,
  ApplicationForViewingRecord,
  ApplicationRecord,
  CreateApplicationInput,
  KeysetCursorInput,
  KeysetPageResult,
  ListLandlordApplicationsInput,
  ListModerationApplicationsInput,
  ListMyApplicationsInput,
  ListStaffApplicationsInput,
  TransitionApplicationStatusInput,
} from './rental-applications.types.js';

type DbClient = PrismaService | Prisma.TransactionClient;

const APPLICATION_LISTING_SELECT = {
  id: true,
  apartment_id: true,
  room_number: true,
  title: true,
  rental_mode: true,
  rent: true,
  deposit: true,
  payment_frequency: true,
  rules: true,
  listing_status: true,
  apartments: {
    select: {
      id: true,
      landlord_id: true,
      city: true,
      neighborhood: true,
    },
  },
} as const satisfies Prisma.listingsSelect;

const APPLICATION_SELECT = {
  id: true,
  user_id: true,
  listing_id: true,
  assignment_id: true,
  status: true,
  requested_start: true,
  requested_end: true,
  note: true,
  created_at: true,
  updated_at: true,
  listings: {
    select: APPLICATION_LISTING_SELECT,
  },
  contracts: {
    select: {
      id: true,
      status: true,
    },
  },
} as const satisfies Prisma.rental_applicationsSelect;

const APPLICATION_ACCESS_SELECT = {
  ...APPLICATION_SELECT,
  staff_assignments: {
    select: {
      assignment_id: true,
      staff_id: true,
    },
  },
} as const satisfies Prisma.rental_applicationsSelect;

const APPLICATION_FOR_VIEWING_SELECT = {
  id: true,
  user_id: true,
  listing_id: true,
  status: true,
  requested_start: true,
  requested_end: true,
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
} as const satisfies Prisma.rental_applicationsSelect;

@Injectable()
export class RentalApplicationsRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  async runInTransaction<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(fn);
  }

  async createApplication(
    input: CreateApplicationInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ApplicationRecord> {
    const db: DbClient = tx ?? this.prisma;
    try {
      return await db.rental_applications.create({
        data: {
          user_id: input.userId,
          listing_id: input.listingId,
          assignment_id: null,
          status: 'pending',
          requested_start: input.requestedStart,
          requested_end: input.requestedEnd,
          note: input.note ?? null,
        },
        select: APPLICATION_SELECT,
      });
    } catch (error: unknown) {
      mapApplicationsPersistenceError(error);
    }
  }

  async findApplicationById(
    applicationId: bigint,
    tx?: Prisma.TransactionClient,
  ): Promise<ApplicationRecord | null> {
    const db: DbClient = tx ?? this.prisma;
    return db.rental_applications.findUnique({
      where: { id: applicationId },
      select: APPLICATION_SELECT,
    });
  }

  async findApplicationAccessById(
    applicationId: bigint,
    tx?: Prisma.TransactionClient,
  ): Promise<ApplicationAccessRecord | null> {
    const db: DbClient = tx ?? this.prisma;
    return db.rental_applications.findUnique({
      where: { id: applicationId },
      select: APPLICATION_ACCESS_SELECT,
    });
  }

  async findMyApplicationsKeyset(
    input: ListMyApplicationsInput,
  ): Promise<KeysetPageResult<ApplicationRecord>> {
    const where: Prisma.rental_applicationsWhereInput = {
      user_id: input.userId,
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.cursor ? buildCreatedAtKeysetWhere(input.cursor) : {}),
    };

    const rows = await this.prisma.rental_applications.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: APPLICATION_SELECT,
    });

    return toCreatedAtKeysetPageResult(rows, input.limit);
  }

  async findLandlordApplicationsKeyset(
    input: ListLandlordApplicationsInput,
  ): Promise<KeysetPageResult<ApplicationRecord>> {
    const where: Prisma.rental_applicationsWhereInput = {
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.listingId !== undefined ? { listing_id: input.listingId } : {}),
      listings: {
        ...(input.apartmentId !== undefined
          ? { apartment_id: input.apartmentId }
          : {}),
        apartments: {
          landlord_id: input.landlordId,
        },
      },
      ...(input.cursor ? buildCreatedAtKeysetWhere(input.cursor) : {}),
    };

    const rows = await this.prisma.rental_applications.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: APPLICATION_SELECT,
    });

    return toCreatedAtKeysetPageResult(rows, input.limit);
  }

  async findModerationApplicationsKeyset(
    input: ListModerationApplicationsInput,
  ): Promise<KeysetPageResult<ApplicationRecord>> {
    const createdAtFilter: Prisma.DateTimeFilter<'rental_applications'> = {
      ...(input.createdFrom !== undefined ? { gte: input.createdFrom } : {}),
      ...(input.createdTo !== undefined ? { lte: input.createdTo } : {}),
    };

    const filters: Prisma.rental_applicationsWhereInput[] = [
      { status: 'landlord_approved' },
    ];
    if (input.unassigned === true) {
      filters.push({ assignment_id: null });
    } else if (input.unassigned === false) {
      filters.push({ assignment_id: { not: null } });
    }
    if (input.listingId !== undefined) {
      filters.push({ listing_id: input.listingId });
    }
    if (input.createdFrom !== undefined || input.createdTo !== undefined) {
      filters.push({ created_at: createdAtFilter });
    }
    if (input.cursor) {
      filters.push(buildCreatedAtKeysetWhere(input.cursor));
    }

    const rows = await this.prisma.rental_applications.findMany({
      ...(filters.length > 0 ? { where: { AND: filters } } : {}),
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: APPLICATION_SELECT,
    });

    return toCreatedAtKeysetPageResult(rows, input.limit);
  }

  async findStaffApplicationsKeyset(
    input: ListStaffApplicationsInput,
  ): Promise<KeysetPageResult<ApplicationRecord>> {
    const where: Prisma.rental_applicationsWhereInput = {
      staff_assignments: {
        is: {
          staff_id: input.staffId,
          concern_code: 'application',
        },
      },
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.cursor ? buildCreatedAtKeysetWhere(input.cursor) : {}),
    };

    const rows = await this.prisma.rental_applications.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: APPLICATION_SELECT,
    });

    return toCreatedAtKeysetPageResult(rows, input.limit);
  }

  async updateStatus(
    input: TransitionApplicationStatusInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ApplicationRecord> {
    const db: DbClient = tx ?? this.prisma;
    const statusFilter =
      typeof input.expectedStatus === 'string'
        ? input.expectedStatus
        : { in: [...input.expectedStatus] };

    try {
      const updated = await db.rental_applications.updateMany({
        where: {
          id: input.applicationId,
          status: statusFilter,
        },
        data: {
          status: input.nextStatus,
          ...(input.note !== undefined ? { note: input.note } : {}),
        },
      });

      if (updated.count === 0) {
        const existing = await db.rental_applications.findUnique({
          where: { id: input.applicationId },
          select: { status: true },
        });

        if (!existing) {
          throw DomainError.notFound(
            'APPLICATION_NOT_FOUND',
            'Rental application not found.',
          );
        }

        throw DomainError.conflict(
          'INVALID_APPLICATION_TRANSITION',
          `Rental application cannot transition from '${existing.status}' to '${input.nextStatus}'.`,
        );
      }

      return await db.rental_applications.findUniqueOrThrow({
        where: { id: input.applicationId },
        select: APPLICATION_SELECT,
      });
    } catch (error: unknown) {
      mapApplicationsPersistenceError(error);
    }
  }

  async assignApplicationAtomic(input: {
    readonly applicationId: bigint;
    readonly staffId: bigint;
    readonly assignedByModId?: bigint | undefined;
    readonly actorUserId: bigint;
    readonly priority: assignment_priority;
    readonly dueAt?: Date | undefined;
    readonly notes?: string | undefined;
  }): Promise<{ readonly user_id: bigint; readonly assignment_id: bigint }> {
    try {
      const rows = await this.prisma.$queryRaw<
        Array<{ readonly user_id: bigint; readonly assignment_id: bigint }>
      >`
        SELECT user_id, assignment_id
        FROM rentals_assign_application(
          ${input.applicationId}::bigint,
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
          'APPLICATION_NOT_FOUND',
          'Rental application not found.',
        );
      }
      return row;
    } catch (error: unknown) {
      mapApplicationsPersistenceError(error);
    }
  }

  async closeApplicationAtomic(input: {
    readonly applicationId: bigint;
    readonly actorUserId: bigint;
    readonly isModOrAdmin: boolean;
    readonly action: 'withdraw' | 'staff_refuse';
    readonly note?: string | undefined;
  }): Promise<{
    readonly user_id: bigint;
    readonly assignment_id: bigint | null;
  }> {
    try {
      const rows = await this.prisma.$queryRaw<
        Array<{
          readonly user_id: bigint;
          readonly assignment_id: bigint | null;
        }>
      >`
        SELECT user_id, assignment_id
        FROM rentals_close_application(
          ${input.applicationId}::bigint,
          ${input.actorUserId}::bigint,
          ${input.isModOrAdmin}::boolean,
          ${input.action}::text,
          ${input.note ?? null}::text
        )
      `;
      const row = rows[0];
      if (!row) {
        throw DomainError.notFound(
          'APPLICATION_NOT_FOUND',
          'Rental application not found.',
        );
      }
      return row;
    } catch (error: unknown) {
      mapApplicationsPersistenceError(error);
    }
  }

  async staffApproveApplicationAtomic(input: {
    readonly applicationId: bigint;
    readonly actorUserId: bigint;
    readonly isModOrAdmin: boolean;
    readonly plannedStart?: Date | undefined;
    readonly plannedEnd?: Date | undefined;
    readonly agreedRent?: number | undefined;
    readonly depositAmount?: number | undefined;
    readonly contractTerms?: string | undefined;
    readonly note?: string | undefined;
  }): Promise<{ readonly user_id: bigint; readonly contract_id: bigint }> {
    try {
      const rows = await this.prisma.$queryRaw<
        Array<{ readonly user_id: bigint; readonly contract_id: bigint }>
      >`
        SELECT user_id, contract_id
        FROM rentals_approve_application(
          ${input.applicationId}::bigint,
          ${input.actorUserId}::bigint,
          ${input.isModOrAdmin}::boolean,
          ${input.plannedStart ?? null}::timestamptz,
          ${input.plannedEnd ?? null}::timestamptz,
          ${input.agreedRent ?? null}::numeric,
          ${input.depositAmount ?? null}::numeric,
          ${input.contractTerms ?? null}::text,
          ${input.note ?? null}::text
        )
      `;
      const row = rows[0];
      if (!row) {
        throw DomainError.notFound(
          'APPLICATION_NOT_FOUND',
          'Rental application not found.',
        );
      }
      return row;
    } catch (error: unknown) {
      mapApplicationsPersistenceError(error);
    }
  }

  async getApplicationForViewingContext(
    applicationId: bigint,
  ): Promise<ApplicationForViewingRecord | null> {
    return this.prisma.rental_applications.findUnique({
      where: { id: applicationId },
      select: APPLICATION_FOR_VIEWING_SELECT,
    });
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

function mapApplicationsPersistenceError(error: unknown): never {
  if (error instanceof DomainError) {
    throw error;
  }

  throwIfOperationsPgRaiseError(error);

  const raiseMessage = parsePgRaiseMessage(error);
  if (raiseMessage) {
    const [code, arg1, arg2] = raiseMessage.split(':');
    switch (code) {
      case 'APPLICATION_NOT_FOUND':
        throw DomainError.notFound(
          'APPLICATION_NOT_FOUND',
          'Rental application not found.',
        );
      case 'APPLICATION_NOT_LANDLORD_APPROVED':
        throw DomainError.conflict(
          'APPLICATION_NOT_LANDLORD_APPROVED',
          'Only landlord-approved applications can be assigned to staff.',
        );
      case 'APPLICATION_ALREADY_ASSIGNED':
        throw DomainError.conflict(
          'APPLICATION_ALREADY_ASSIGNED',
          'Rental application already has an assigned staff member.',
        );
      case 'APPLICATION_ACCESS_DENIED':
        throw DomainError.forbidden(
          'APPLICATION_ACCESS_DENIED',
          arg1 === 'withdraw'
            ? 'You can only withdraw your own rental applications.'
            : 'You must be the assigned staff member, a moderator, or an admin.',
        );
      case 'INVALID_APPLICATION_TRANSITION':
        throw DomainError.conflict(
          'INVALID_APPLICATION_TRANSITION',
          `Cannot ${arg1 ?? 'transition'} application in '${arg2 ?? 'unknown'}' status.`,
        );
      case 'INVALID_CONTRACT_WINDOW':
        throw DomainError.validation(
          'INVALID_CONTRACT_WINDOW',
          'planned_end must be after planned_start.',
          { field: 'planned_end' },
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
      'The listing is unavailable for the requested lease dates.',
    );
  }

  if (dbError.kind === 'UNIQUE') {
    if (dbError.target.includes('uq_rental_applications_open_user_listing')) {
      throw DomainError.conflict(
        'OPEN_APPLICATION_EXISTS',
        'You already have an open rental application for this listing.',
        { field: 'listing_id' },
      );
    }
    if (dbError.target.includes('uq_rental_applications_assignment')) {
      throw DomainError.conflict(
        'APPLICATION_ASSIGNMENT_CONFLICT',
        'This assignment is already linked to another rental application.',
        { field: 'assignment_id' },
      );
    }
    throw DomainError.conflict(
      'CONFLICT',
      'A conflicting rental application already exists.',
    );
  }

  if (dbError.kind === 'FOREIGN_KEY') {
    if (dbError.target.includes('fk_rental_applications_listing')) {
      throw DomainError.notFound('LISTING_NOT_FOUND', 'Listing not found.');
    }
    if (dbError.target.includes('fk_rental_applications_user')) {
      throw DomainError.notFound('USER_NOT_FOUND', 'Applicant user not found.');
    }
    if (dbError.target.includes('fk_rental_applications_assignment')) {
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
    if (dbError.target.includes('chk_rental_applications_window')) {
      throw DomainError.validation(
        'INVALID_APPLICATION_WINDOW',
        'requested_end must be after requested_start.',
      );
    }
    throw DomainError.validation(
      'CONSTRAINT_VIOLATION',
      'Input violates database constraints.',
    );
  }

  if (dbError.kind === 'NOT_FOUND') {
    throw DomainError.notFound(
      'APPLICATION_NOT_FOUND',
      'Rental application not found.',
    );
  }

  throw error;
}
