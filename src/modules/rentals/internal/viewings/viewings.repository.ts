import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { parsePrismaError } from '../../../../platform/database/prisma-error.mapper.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type {
  ApplicationForViewingRefRecord,
  AssignViewingInput,
  CreateViewingRequestInput,
  KeysetCursorInput,
  KeysetPageResult,
  ListLandlordViewingsInput,
  ListModerationViewingsInput,
  ListMyViewingsInput,
  ListStaffViewingsInput,
  OpenViewingCancellationRecord,
  RecordViewingOutcomeInput,
  ScheduleViewingAppointmentInput,
  TransitionViewingStatusInput,
  ViewingAccessRecord,
  ViewingRequestRecord,
} from './viewings.types.js';

type DbClient = PrismaService | Prisma.TransactionClient;

const VIEWING_APPOINTMENT_SELECT = {
  request_id: true,
  scheduled_start: true,
  scheduled_end: true,
  outcome: true,
  note: true,
  created_at: true,
  updated_at: true,
} as const satisfies Prisma.viewing_appointmentsSelect;

const VIEWING_APPLICATION_REF_SELECT = {
  id: true,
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
} as const satisfies Prisma.rental_applicationsSelect;

const VIEWING_REQUEST_SELECT = {
  id: true,
  assignment_id: true,
  status: true,
  rental_application_id: true,
  requested_time: true,
  note: true,
  created_at: true,
  updated_at: true,
  rental_applications: {
    select: VIEWING_APPLICATION_REF_SELECT,
  },
  viewing_appointments: {
    select: VIEWING_APPOINTMENT_SELECT,
  },
} as const satisfies Prisma.viewing_requestsSelect;

const VIEWING_ACCESS_SELECT = {
  id: true,
  assignment_id: true,
  status: true,
  rental_application_id: true,
  rental_applications: {
    select: VIEWING_APPLICATION_REF_SELECT,
  },
  staff_assignments: {
    select: {
      assignment_id: true,
      staff_id: true,
    },
  },
  viewing_appointments: {
    select: {
      request_id: true,
      outcome: true,
    },
  },
} as const satisfies Prisma.viewing_requestsSelect;

const OPEN_VIEWING_CANCELLATION_SELECT = {
  id: true,
  assignment_id: true,
  status: true,
  viewing_appointments: {
    select: {
      request_id: true,
      outcome: true,
    },
  },
} as const satisfies Prisma.viewing_requestsSelect;

@Injectable()
export class ViewingsRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  async runInTransaction<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(fn);
  }

  async findApplicationForViewing(
    applicationId: bigint,
    tx?: Prisma.TransactionClient,
  ): Promise<ApplicationForViewingRefRecord | null> {
    const db: DbClient = tx ?? this.prisma;
    return db.rental_applications.findUnique({
      where: { id: applicationId },
      select: {
        id: true,
        user_id: true,
        status: true,
      },
    });
  }

  async createViewingRequest(
    input: CreateViewingRequestInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ViewingRequestRecord> {
    const db: DbClient = tx ?? this.prisma;
    try {
      return await db.viewing_requests.create({
        data: {
          rental_application_id: input.rentalApplicationId,
          assignment_id: null,
          status: 'pending',
          requested_time: input.requestedTime,
          note: input.note ?? null,
        },
        select: VIEWING_REQUEST_SELECT,
      });
    } catch (error: unknown) {
      mapViewingsPersistenceError(error);
    }
  }

  async findViewingById(
    requestId: bigint,
    tx?: Prisma.TransactionClient,
  ): Promise<ViewingRequestRecord | null> {
    const db: DbClient = tx ?? this.prisma;
    return db.viewing_requests.findUnique({
      where: { id: requestId },
      select: VIEWING_REQUEST_SELECT,
    });
  }

  async findViewingAccessById(
    requestId: bigint,
    tx?: Prisma.TransactionClient,
  ): Promise<ViewingAccessRecord | null> {
    const db: DbClient = tx ?? this.prisma;
    return db.viewing_requests.findUnique({
      where: { id: requestId },
      select: VIEWING_ACCESS_SELECT,
    });
  }

  async findOpenViewingByApplicationId(
    applicationId: bigint,
    tx?: Prisma.TransactionClient,
  ): Promise<OpenViewingCancellationRecord | null> {
    const db: DbClient = tx ?? this.prisma;
    return db.viewing_requests.findFirst({
      where: {
        rental_application_id: applicationId,
        status: { in: ['pending', 'landlord_approved', 'approved'] },
      },
      select: OPEN_VIEWING_CANCELLATION_SELECT,
    });
  }

  async cancelOpenViewingForApplication(
    input: {
      readonly applicationId: bigint;
      readonly note?: string | undefined;
    },
    tx: Prisma.TransactionClient,
  ): Promise<OpenViewingCancellationRecord | null> {
    const open = await this.findOpenViewingByApplicationId(
      input.applicationId,
      tx,
    );
    if (!open) {
      return null;
    }

    await tx.viewing_requests.updateMany({
      where: {
        id: open.id,
        status: { in: ['pending', 'landlord_approved', 'approved'] },
      },
      data: {
        status: 'cancelled',
        ...(input.note !== undefined ? { note: input.note } : {}),
      },
    });

    if (
      open.viewing_appointments &&
      open.viewing_appointments.outcome === null
    ) {
      await tx.viewing_appointments.updateMany({
        where: {
          request_id: open.id,
          outcome: null,
        },
        data: {
          outcome: 'cancelled',
          ...(input.note !== undefined ? { note: input.note } : {}),
        },
      });
    }

    return open;
  }

  async cancelAppointmentIfOpen(
    requestId: bigint,
    note: string | undefined,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const db: DbClient = tx ?? this.prisma;
    await db.viewing_appointments.updateMany({
      where: {
        request_id: requestId,
        outcome: null,
      },
      data: {
        outcome: 'cancelled',
        ...(note !== undefined ? { note } : {}),
      },
    });
  }

  async findMyViewingsKeyset(
    input: ListMyViewingsInput,
  ): Promise<KeysetPageResult<ViewingRequestRecord>> {
    const where: Prisma.viewing_requestsWhereInput = {
      rental_applications: {
        user_id: input.userId,
      },
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.cursor ? buildCreatedAtKeysetWhere(input.cursor) : {}),
    };

    const rows = await this.prisma.viewing_requests.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: VIEWING_REQUEST_SELECT,
    });

    return toCreatedAtKeysetPageResult(rows, input.limit);
  }

  async findLandlordViewingsKeyset(
    input: ListLandlordViewingsInput,
  ): Promise<KeysetPageResult<ViewingRequestRecord>> {
    const where: Prisma.viewing_requestsWhereInput = {
      ...(input.status !== undefined ? { status: input.status } : {}),
      rental_applications: {
        ...(input.listingId !== undefined
          ? { listing_id: input.listingId }
          : {}),
        listings: {
          ...(input.apartmentId !== undefined
            ? { apartment_id: input.apartmentId }
            : {}),
          apartments: {
            landlord_id: input.landlordId,
          },
        },
      },
      ...(input.cursor ? buildCreatedAtKeysetWhere(input.cursor) : {}),
    };

    const rows = await this.prisma.viewing_requests.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: VIEWING_REQUEST_SELECT,
    });

    return toCreatedAtKeysetPageResult(rows, input.limit);
  }

  async findModerationViewingsKeyset(
    input: ListModerationViewingsInput,
  ): Promise<KeysetPageResult<ViewingRequestRecord>> {
    const filters: Prisma.viewing_requestsWhereInput[] = [
      { status: 'landlord_approved' },
    ];
    if (input.unassigned === true) {
      filters.push({ assignment_id: null });
    } else if (input.unassigned === false) {
      filters.push({ assignment_id: { not: null } });
    }
    if (input.listingId !== undefined) {
      filters.push({
        rental_applications: {
          listing_id: input.listingId,
        },
      });
    }
    if (input.cursor) {
      filters.push(buildCreatedAtKeysetWhere(input.cursor));
    }

    const rows = await this.prisma.viewing_requests.findMany({
      where: { AND: filters },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: VIEWING_REQUEST_SELECT,
    });

    return toCreatedAtKeysetPageResult(rows, input.limit);
  }

  async findStaffViewingsKeyset(
    input: ListStaffViewingsInput,
  ): Promise<KeysetPageResult<ViewingRequestRecord>> {
    if (input.assignmentIds.length === 0) {
      return { items: [], nextCursor: null };
    }

    const where: Prisma.viewing_requestsWhereInput = {
      assignment_id: { in: [...input.assignmentIds] },
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.cursor ? buildCreatedAtKeysetWhere(input.cursor) : {}),
    };

    const rows = await this.prisma.viewing_requests.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: VIEWING_REQUEST_SELECT,
    });

    return toCreatedAtKeysetPageResult(rows, input.limit);
  }

  async updateStatus(
    input: TransitionViewingStatusInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ViewingRequestRecord> {
    const db: DbClient = tx ?? this.prisma;
    const statusFilter =
      typeof input.expectedStatus === 'string'
        ? input.expectedStatus
        : { in: [...input.expectedStatus] };

    try {
      const updated = await db.viewing_requests.updateMany({
        where: {
          id: input.requestId,
          status: statusFilter,
        },
        data: {
          status: input.nextStatus,
          ...(input.note !== undefined ? { note: input.note } : {}),
        },
      });

      if (updated.count === 0) {
        const existing = await db.viewing_requests.findUnique({
          where: { id: input.requestId },
          select: { status: true },
        });

        if (!existing) {
          throw DomainError.notFound(
            'VIEWING_NOT_FOUND',
            'Viewing request not found.',
          );
        }

        throw DomainError.conflict(
          'INVALID_VIEWING_TRANSITION',
          `Viewing request cannot transition from '${existing.status}' to '${input.nextStatus}'.`,
        );
      }

      return await db.viewing_requests.findUniqueOrThrow({
        where: { id: input.requestId },
        select: VIEWING_REQUEST_SELECT,
      });
    } catch (error: unknown) {
      mapViewingsPersistenceError(error);
    }
  }

  async setAssignmentId(
    input: AssignViewingInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ViewingRequestRecord> {
    const db: DbClient = tx ?? this.prisma;
    try {
      const updated = await db.viewing_requests.updateMany({
        where: {
          id: input.requestId,
          status: 'landlord_approved',
          assignment_id: null,
        },
        data: {
          assignment_id: input.assignmentId,
        },
      });

      if (updated.count === 0) {
        const existing = await db.viewing_requests.findUnique({
          where: { id: input.requestId },
          select: { status: true, assignment_id: true },
        });

        if (!existing) {
          throw DomainError.notFound(
            'VIEWING_NOT_FOUND',
            'Viewing request not found.',
          );
        }

        if (existing.status !== 'landlord_approved') {
          throw DomainError.conflict(
            'VIEWING_NOT_LANDLORD_APPROVED',
            'Only landlord-approved viewing requests can be assigned to staff.',
          );
        }

        throw DomainError.conflict(
          'VIEWING_ALREADY_ASSIGNED',
          'Viewing request already has an assigned staff member.',
        );
      }

      return await db.viewing_requests.findUniqueOrThrow({
        where: { id: input.requestId },
        select: VIEWING_REQUEST_SELECT,
      });
    } catch (error: unknown) {
      mapViewingsPersistenceError(error);
    }
  }

  async scheduleAppointment(
    input: ScheduleViewingAppointmentInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ViewingRequestRecord> {
    const db: DbClient = tx ?? this.prisma;
    try {
      const updated = await db.viewing_requests.updateMany({
        where: {
          id: input.requestId,
          status: 'landlord_approved',
        },
        data: {
          status: 'approved',
          ...(input.note !== undefined ? { note: input.note } : {}),
        },
      });

      if (updated.count === 0) {
        const existing = await db.viewing_requests.findUnique({
          where: { id: input.requestId },
          select: { status: true },
        });

        if (!existing) {
          throw DomainError.notFound(
            'VIEWING_NOT_FOUND',
            'Viewing request not found.',
          );
        }

        throw DomainError.conflict(
          'INVALID_VIEWING_TRANSITION',
          `Viewing request cannot be scheduled from '${existing.status}' status.`,
        );
      }

      await db.viewing_appointments.create({
        data: {
          request_id: input.requestId,
          scheduled_start: input.scheduledStart,
          scheduled_end: input.scheduledEnd,
          outcome: null,
          note: input.note ?? null,
        },
      });

      return await db.viewing_requests.findUniqueOrThrow({
        where: { id: input.requestId },
        select: VIEWING_REQUEST_SELECT,
      });
    } catch (error: unknown) {
      mapViewingsPersistenceError(error);
    }
  }

  async recordOutcome(
    input: RecordViewingOutcomeInput,
    tx?: Prisma.TransactionClient,
  ): Promise<ViewingRequestRecord> {
    const db: DbClient = tx ?? this.prisma;
    try {
      const updatedAppointment = await db.viewing_appointments.updateMany({
        where: {
          request_id: input.requestId,
          outcome: null,
          viewing_requests: {
            status: 'approved',
          },
        },
        data: {
          outcome: input.outcome,
          ...(input.note !== undefined ? { note: input.note } : {}),
        },
      });

      if (updatedAppointment.count === 0) {
        const existing = await db.viewing_requests.findUnique({
          where: { id: input.requestId },
          select: {
            status: true,
            viewing_appointments: {
              select: { outcome: true },
            },
          },
        });

        if (!existing) {
          throw DomainError.notFound(
            'VIEWING_NOT_FOUND',
            'Viewing request not found.',
          );
        }

        if (existing.status !== 'approved') {
          throw DomainError.conflict(
            'INVALID_VIEWING_TRANSITION',
            `Cannot record outcome for viewing request in '${existing.status}' status.`,
          );
        }

        if (!existing.viewing_appointments) {
          throw DomainError.conflict(
            'VIEWING_APPOINTMENT_NOT_FOUND',
            'Viewing request does not have a scheduled appointment.',
          );
        }

        throw DomainError.conflict(
          'VIEWING_OUTCOME_ALREADY_RECORDED',
          `Viewing appointment already has recorded outcome '${existing.viewing_appointments.outcome}'.`,
        );
      }

      if (input.outcome === 'cancelled') {
        await db.viewing_requests.updateMany({
          where: {
            id: input.requestId,
            status: 'approved',
          },
          data: {
            status: 'cancelled',
            ...(input.note !== undefined ? { note: input.note } : {}),
          },
        });
      }

      return await db.viewing_requests.findUniqueOrThrow({
        where: { id: input.requestId },
        select: VIEWING_REQUEST_SELECT,
      });
    } catch (error: unknown) {
      mapViewingsPersistenceError(error);
    }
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

function mapViewingsPersistenceError(error: unknown): never {
  if (error instanceof DomainError) {
    throw error;
  }

  const dbError = parsePrismaError(error);
  if (!dbError) {
    throw error;
  }

  if (dbError.kind === 'UNIQUE') {
    if (dbError.target.includes('uq_viewing_requests_open_application')) {
      throw DomainError.conflict(
        'OPEN_VIEWING_EXISTS',
        'An open viewing request already exists for this rental application.',
        { field: 'rental_application_id' },
      );
    }
    if (dbError.target.includes('uq_viewing_requests_assignment')) {
      throw DomainError.conflict(
        'VIEWING_ASSIGNMENT_CONFLICT',
        'This assignment is already linked to another viewing request.',
        { field: 'assignment_id' },
      );
    }
    if (dbError.target.includes('pk_viewing_appointments')) {
      throw DomainError.conflict(
        'VIEWING_APPOINTMENT_EXISTS',
        'A viewing appointment already exists for this request.',
      );
    }
    throw DomainError.conflict(
      'CONFLICT',
      'A conflicting viewing request already exists.',
    );
  }

  if (dbError.kind === 'FOREIGN_KEY') {
    if (dbError.target.includes('fk_viewing_requests_rental_application')) {
      throw DomainError.notFound(
        'APPLICATION_NOT_FOUND',
        'Rental application not found.',
      );
    }
    if (dbError.target.includes('fk_viewing_requests_assignment')) {
      throw DomainError.notFound(
        'ASSIGNMENT_NOT_FOUND',
        'Staff assignment not found.',
      );
    }
  }

  if (dbError.kind === 'CHECK') {
    throw DomainError.validation(
      'VIEWING_CONSTRAINT_VIOLATION',
      'Viewing appointment window or field violates database constraints.',
    );
  }

  throw error;
}
