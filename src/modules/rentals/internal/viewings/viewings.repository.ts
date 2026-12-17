import { Inject, Injectable } from '@nestjs/common';
import type {
  appointment_outcome,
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
  ApplicationForViewingRefRecord,
  CreateViewingRequestInput,
  KeysetCursorInput,
  KeysetPageResult,
  ListLandlordViewingsInput,
  ListModerationViewingsInput,
  ListMyViewingsInput,
  ListStaffViewingsInput,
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
  ...VIEWING_REQUEST_SELECT,
  staff_assignments: {
    select: {
      assignment_id: true,
      staff_id: true,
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

  async assignViewingAtomic(input: {
    readonly requestId: bigint;
    readonly staffId: bigint;
    readonly assignedByModId?: bigint | undefined;
    readonly actorUserId: bigint;
    readonly priority: assignment_priority;
    readonly dueAt?: Date | undefined;
    readonly notes?: string | undefined;
  }): Promise<{
    readonly user_id: bigint;
    readonly listing_id: bigint;
    readonly assignment_id: bigint;
  }> {
    try {
      const rows = await this.prisma.$queryRaw<
        Array<{
          readonly user_id: bigint;
          readonly listing_id: bigint;
          readonly assignment_id: bigint;
        }>
      >`
        SELECT user_id, listing_id, assignment_id
        FROM rentals_assign_viewing(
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
          'VIEWING_NOT_FOUND',
          'Viewing request not found.',
        );
      }
      return row;
    } catch (error: unknown) {
      mapViewingsPersistenceError(error);
    }
  }

  async closeViewingAtomic(input: {
    readonly requestId: bigint;
    readonly actorUserId: bigint;
    readonly isModOrAdmin: boolean;
    readonly action: 'cancel' | 'staff_refuse' | 'outcome';
    readonly outcome?: appointment_outcome | undefined;
    readonly note?: string | undefined;
  }): Promise<{
    readonly user_id: bigint;
    readonly listing_id: bigint;
    readonly assignment_id: bigint | null;
  }> {
    try {
      const rows = await this.prisma.$queryRaw<
        Array<{
          readonly user_id: bigint;
          readonly listing_id: bigint;
          readonly assignment_id: bigint | null;
        }>
      >`
        SELECT user_id, listing_id, assignment_id
        FROM rentals_close_viewing(
          ${input.requestId}::bigint,
          ${input.actorUserId}::bigint,
          ${input.isModOrAdmin}::boolean,
          ${input.action}::text,
          ${input.outcome ?? null}::appointment_outcome,
          ${input.note ?? null}::text
        )
      `;
      const row = rows[0];
      if (!row) {
        throw DomainError.notFound(
          'VIEWING_NOT_FOUND',
          'Viewing request not found.',
        );
      }
      return row;
    } catch (error: unknown) {
      mapViewingsPersistenceError(error);
    }
  }

  async cancelOpenViewingForApplicationAtomic(
    input: {
      readonly applicationId: bigint;
      readonly actorUserId: bigint;
      readonly closureReason: string;
    },
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const db: DbClient = tx ?? this.prisma;
    try {
      await db.$executeRaw`
        SELECT rentals_cancel_open_viewing_for_application(
          ${input.applicationId}::bigint,
          ${input.actorUserId}::bigint,
          ${input.closureReason}::text
        )
      `;
    } catch (error: unknown) {
      mapViewingsPersistenceError(error);
    }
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
    const where: Prisma.viewing_requestsWhereInput = {
      staff_assignments: {
        is: {
          staff_id: input.staffId,
          concern_code: 'viewing',
        },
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

  throwIfOperationsPgRaiseError(error);

  const raiseMessage = parsePgRaiseMessage(error);
  if (raiseMessage) {
    const [code, arg1, arg2] = raiseMessage.split(':');
    switch (code) {
      case 'VIEWING_NOT_FOUND':
        throw DomainError.notFound(
          'VIEWING_NOT_FOUND',
          'Viewing request not found.',
        );
      case 'VIEWING_NOT_LANDLORD_APPROVED':
        throw DomainError.conflict(
          'VIEWING_NOT_LANDLORD_APPROVED',
          'Only landlord-approved viewing requests can be assigned to staff.',
        );
      case 'VIEWING_ALREADY_ASSIGNED':
        throw DomainError.conflict(
          'VIEWING_ALREADY_ASSIGNED',
          'Viewing request already has an assigned staff member.',
        );
      case 'VIEWING_ACCESS_DENIED':
        throw DomainError.forbidden(
          'VIEWING_ACCESS_DENIED',
          arg1 === 'cancel'
            ? 'You can only cancel your own viewing requests.'
            : 'You must be the assigned staff member, a moderator, or an admin.',
        );
      case 'INVALID_VIEWING_TRANSITION':
        throw DomainError.conflict(
          'INVALID_VIEWING_TRANSITION',
          arg1 === 'outcome'
            ? `Cannot record outcome for viewing request in '${arg2 ?? 'unknown'}' status.`
            : `Cannot ${arg1 ?? 'transition'} viewing request in '${arg2 ?? 'unknown'}' status.`,
        );
      case 'VIEWING_APPOINTMENT_NOT_FOUND':
        throw DomainError.conflict(
          'VIEWING_APPOINTMENT_NOT_FOUND',
          'Viewing request does not have a scheduled appointment.',
        );
      case 'VIEWING_OUTCOME_ALREADY_RECORDED':
        throw DomainError.conflict(
          'VIEWING_OUTCOME_ALREADY_RECORDED',
          `Viewing appointment already has recorded outcome '${arg1 ?? 'unknown'}'.`,
        );
      default:
        break;
    }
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
