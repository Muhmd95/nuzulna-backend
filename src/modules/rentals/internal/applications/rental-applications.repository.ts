import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { parsePrismaError } from '../../../../platform/database/prisma-error.mapper.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type {
  ApplicationAccessRecord,
  ApplicationForViewingRecord,
  ApplicationRecord,
  AssignApplicationInput,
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
  id: true,
  user_id: true,
  listing_id: true,
  assignment_id: true,
  status: true,
  requested_start: true,
  requested_end: true,
  listings: {
    select: APPLICATION_LISTING_SELECT,
  },
  staff_assignments: {
    select: {
      assignment_id: true,
      staff_id: true,
    },
  },
  contracts: {
    select: {
      id: true,
      status: true,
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

    const filters: Prisma.rental_applicationsWhereInput[] = [];
    if (input.status !== undefined) {
      filters.push({ status: input.status });
    }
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
    if (input.assignmentIds.length === 0) {
      return { items: [], nextCursor: null };
    }

    const where: Prisma.rental_applicationsWhereInput = {
      assignment_id: { in: [...input.assignmentIds] },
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

  async setAssignmentId(
    input: AssignApplicationInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ApplicationRecord> {
    const db: DbClient = tx ?? this.prisma;
    try {
      const updated = await db.rental_applications.updateMany({
        where: {
          id: input.applicationId,
          status: 'landlord_approved',
          assignment_id: null,
        },
        data: {
          assignment_id: input.assignmentId,
        },
      });

      if (updated.count === 0) {
        const existing = await db.rental_applications.findUnique({
          where: { id: input.applicationId },
          select: { status: true, assignment_id: true },
        });

        if (!existing) {
          throw DomainError.notFound(
            'APPLICATION_NOT_FOUND',
            'Rental application not found.',
          );
        }

        if (existing.status !== 'landlord_approved') {
          throw DomainError.conflict(
            'APPLICATION_NOT_LANDLORD_APPROVED',
            'Only landlord-approved applications can be assigned to staff.',
          );
        }

        throw DomainError.conflict(
          'APPLICATION_ALREADY_ASSIGNED',
          'Rental application already has an assigned staff member.',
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

  const dbError = parsePrismaError(error);
  if (!dbError) {
    throw error;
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
