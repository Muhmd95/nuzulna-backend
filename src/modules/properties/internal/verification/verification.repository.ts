import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../../../generated/prisma/client.js';
import type {
  verification_request_status,
  verification_result,
} from '../../../../generated/prisma/enums.js';
import {
  parsePgRaiseMessage,
  parsePrismaError,
} from '../../../../platform/database/prisma-error.mapper.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import { throwIfOperationsPgRaiseError } from '../../../operations/public/operations-pg-error.js';
import type {
  ApartmentAccessRecord,
  ApartmentVerificationRecord,
  AssignVerificationRequestInput,
  CancelVerificationRequestInput,
  CompleteVerificationInput,
  CreateVerificationRequestInput,
  KeysetCursorInput,
  KeysetPageResult,
  ListApartmentVerificationRequestsInput,
  ListModerationVerificationRequestsInput,
  ListStaffVerificationRequestsInput,
  RejectVerificationRequestInput,
  VerificationRequestAccessRecord,
  VerificationRequestRecord,
} from './verification.types.js';

type DbClient = PrismaService | Prisma.TransactionClient;

interface AssignedVerificationRawRow {
  readonly id: bigint | string;
  readonly apartment_id: bigint | string;
  readonly assignment_id: bigint | string | null;
  readonly status: verification_request_status;
  readonly requested_date: Date | string | null;
  readonly notes: string | null;
  readonly cancelled_at: Date | string | null;
  readonly cancel_reason: string | null;
  readonly created_at: Date | string;
  readonly updated_at: Date | string;
}

interface VerifiedVerificationRawRow extends AssignedVerificationRawRow {
  readonly ver_request_id: bigint | string;
  readonly ver_verification_date: Date | string;
  readonly ver_result: verification_result;
  readonly ver_findings: string | null;
  readonly ver_created_at: Date | string;
  readonly ver_updated_at: Date | string;
}

const APARTMENT_VERIFICATION_SELECT = {
  request_id: true,
  verification_date: true,
  result: true,
  findings: true,
  created_at: true,
  updated_at: true,
} as const satisfies Prisma.apartment_verificationsSelect;

const VERIFICATION_REQUEST_SELECT = {
  id: true,
  apartment_id: true,
  assignment_id: true,
  status: true,
  requested_date: true,
  notes: true,
  cancelled_at: true,
  cancel_reason: true,
  created_at: true,
  updated_at: true,
  apartment_verifications: {
    select: APARTMENT_VERIFICATION_SELECT,
  },
} as const satisfies Prisma.verification_requestsSelect;

const VERIFICATION_REQUEST_ACCESS_SELECT = {
  id: true,
  apartment_id: true,
  assignment_id: true,
  status: true,
  apartments: {
    select: {
      id: true,
      landlord_id: true,
    },
  },
} as const satisfies Prisma.verification_requestsSelect;

@Injectable()
export class VerificationRepository {
  constructor(
    @Inject(PrismaService)
    private readonly prisma: PrismaService,
  ) {}

  async runInTransaction<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(fn);
  }

  async findApartmentAccessInfo(
    apartmentId: bigint,
    tx?: Prisma.TransactionClient,
  ): Promise<ApartmentAccessRecord | null> {
    const db: DbClient = tx ?? this.prisma;
    return db.apartments.findUnique({
      where: { id: apartmentId },
      select: {
        id: true,
        landlord_id: true,
      },
    });
  }

  async createVerificationRequest(
    input: CreateVerificationRequestInput,
    tx?: Prisma.TransactionClient,
  ): Promise<VerificationRequestRecord> {
    const db: DbClient = tx ?? this.prisma;
    try {
      return await db.verification_requests.create({
        data: {
          apartment_id: input.apartmentId,
          assignment_id: null,
          status: 'pending',
          requested_date: input.requestedDate ?? null,
          notes: input.notes ?? null,
        },
        select: VERIFICATION_REQUEST_SELECT,
      });
    } catch (error: unknown) {
      mapVerificationPersistenceError(error);
    }
  }

  async findVerificationRequestAccessInfo(
    requestId: bigint,
    tx?: Prisma.TransactionClient,
  ): Promise<VerificationRequestAccessRecord | null> {
    const db: DbClient = tx ?? this.prisma;
    return db.verification_requests.findUnique({
      where: { id: requestId },
      select: VERIFICATION_REQUEST_ACCESS_SELECT,
    });
  }

  async findVerificationRequestById(
    requestId: bigint,
    tx?: Prisma.TransactionClient,
  ): Promise<VerificationRequestRecord | null> {
    const db: DbClient = tx ?? this.prisma;
    return db.verification_requests.findUnique({
      where: { id: requestId },
      select: VERIFICATION_REQUEST_SELECT,
    });
  }

  async findApartmentVerificationRequestsKeyset(
    input: ListApartmentVerificationRequestsInput,
  ): Promise<KeysetPageResult<VerificationRequestRecord>> {
    const where: Prisma.verification_requestsWhereInput = {
      apartment_id: input.apartmentId,
      ...(input.cursor ? buildCreatedAtKeysetWhere(input.cursor) : {}),
    };

    const rows = await this.prisma.verification_requests.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: VERIFICATION_REQUEST_SELECT,
    });

    return toCreatedAtKeysetPageResult(rows, input.limit);
  }

  async findModerationVerificationRequestsKeyset(
    input: ListModerationVerificationRequestsInput,
  ): Promise<KeysetPageResult<VerificationRequestRecord>> {
    const createdAtFilter: Prisma.DateTimeFilter<'verification_requests'> = {
      ...(input.createdFrom !== undefined ? { gte: input.createdFrom } : {}),
      ...(input.createdTo !== undefined ? { lte: input.createdTo } : {}),
    };

    const filters: Prisma.verification_requestsWhereInput[] = [];
    if (input.status !== undefined) {
      filters.push({ status: input.status });
    }
    if (input.apartmentId !== undefined) {
      filters.push({ apartment_id: input.apartmentId });
    }
    if (input.createdFrom !== undefined || input.createdTo !== undefined) {
      filters.push({ created_at: createdAtFilter });
    }
    if (input.cursor) {
      filters.push(buildCreatedAtKeysetWhere(input.cursor));
    }

    const rows = await this.prisma.verification_requests.findMany({
      ...(filters.length > 0 ? { where: { AND: filters } } : {}),
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: VERIFICATION_REQUEST_SELECT,
    });

    return toCreatedAtKeysetPageResult(rows, input.limit);
  }

  async findStaffVerificationRequestsKeyset(
    input: ListStaffVerificationRequestsInput,
  ): Promise<KeysetPageResult<VerificationRequestRecord>> {
    if (input.assignmentIds.length === 0) {
      return { items: [], nextCursor: null };
    }

    const where: Prisma.verification_requestsWhereInput = {
      assignment_id: { in: [...input.assignmentIds] },
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.cursor ? buildCreatedAtKeysetWhere(input.cursor) : {}),
    };

    const rows = await this.prisma.verification_requests.findMany({
      where,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
      select: VERIFICATION_REQUEST_SELECT,
    });

    return toCreatedAtKeysetPageResult(rows, input.limit);
  }

  async assignVerificationRequest(
    input: AssignVerificationRequestInput,
    tx?: Prisma.TransactionClient,
  ): Promise<VerificationRequestRecord> {
    const db: DbClient = tx ?? this.prisma;
    try {
      const rows = await db.$queryRaw<AssignedVerificationRawRow[]>`
        SELECT
          id,
          apartment_id,
          assignment_id,
          status,
          requested_date,
          notes,
          cancelled_at,
          cancel_reason,
          created_at,
          updated_at
        FROM assign_verification_request(
          ${input.requestId}::bigint,
          ${input.staffId}::bigint,
          ${input.assignedByModId ?? null}::bigint,
          ${input.actorUserId ?? null}::bigint,
          ${input.priority}::assignment_priority,
          ${input.scheduledStart ?? null}::timestamptz,
          ${input.scheduledEnd ?? null}::timestamptz,
          ${input.dueAt ?? null}::timestamptz,
          ${input.notes ?? null}::text
        )
      `;

      const row = rows[0];
      if (!row) {
        throw DomainError.notFound(
          'VERIFICATION_REQUEST_NOT_FOUND',
          'Verification request not found.',
        );
      }

      return mapRawVerificationRequest(row);
    } catch (error: unknown) {
      mapVerificationPersistenceError(error);
    }
  }

  async cancelVerificationRequest(
    input: CancelVerificationRequestInput,
    tx?: Prisma.TransactionClient,
  ): Promise<VerificationRequestRecord> {
    return this.markRequestCancelled(
      {
        requestId: input.requestId,
        actorUserId: input.actorUserId,
        accessMode: input.accessMode,
        action: 'cancel',
        cancelledAt: input.cancelledAt,
        cancelReason: input.cancelReason,
        assignmentClosureReason: input.assignmentClosureReason,
      },
      tx,
    );
  }

  async rejectVerificationRequest(
    input: RejectVerificationRequestInput,
    tx?: Prisma.TransactionClient,
  ): Promise<VerificationRequestRecord> {
    return this.markRequestCancelled(
      {
        requestId: input.requestId,
        actorUserId: input.actorUserId,
        accessMode: input.accessMode,
        action: 'reject',
        cancelledAt: input.cancelledAt,
        cancelReason: input.cancelReason,
      },
      tx,
    );
  }

  async completeVerificationWithReport(
    input: CompleteVerificationInput,
    tx?: Prisma.TransactionClient,
  ): Promise<VerificationRequestRecord> {
    const db: DbClient = tx ?? this.prisma;
    try {
      const rows = await db.$queryRaw<VerifiedVerificationRawRow[]>`
        SELECT
          id,
          apartment_id,
          assignment_id,
          status,
          requested_date,
          notes,
          cancelled_at,
          cancel_reason,
          created_at,
          updated_at,
          ver_request_id,
          ver_verification_date,
          ver_result,
          ver_findings,
          ver_created_at,
          ver_updated_at
        FROM verify_verification_request(
          ${input.requestId}::bigint,
          ${input.actorUserId}::bigint,
          ${input.isPrivileged}::boolean,
          ${input.verificationDate}::timestamptz,
          ${input.findings ?? null}::text
        )
      `;

      const row = rows[0];
      if (!row) {
        throw DomainError.notFound(
          'VERIFICATION_REQUEST_NOT_FOUND',
          'Verification request not found.',
        );
      }

      return mapRawVerificationRequest(row, {
        request_id: BigInt(row.ver_request_id),
        verification_date: toDate(row.ver_verification_date),
        result: row.ver_result,
        findings: row.ver_findings,
        created_at: toDate(row.ver_created_at),
        updated_at: toDate(row.ver_updated_at),
      });
    } catch (error: unknown) {
      mapVerificationPersistenceError(error);
    }
  }

  async findApartmentVerifications(
    apartmentId: bigint,
  ): Promise<readonly ApartmentVerificationRecord[]> {
    return this.prisma.apartment_verifications.findMany({
      where: {
        verification_requests: {
          apartment_id: apartmentId,
        },
      },
      orderBy: [{ verification_date: 'desc' }, { request_id: 'desc' }],
      select: APARTMENT_VERIFICATION_SELECT,
    });
  }

  async findLatestApartmentVerification(
    apartmentId: bigint,
  ): Promise<ApartmentVerificationRecord | null> {
    return this.prisma.apartment_verifications.findFirst({
      where: {
        result: 'passed',
        verification_requests: {
          apartment_id: apartmentId,
        },
      },
      orderBy: [{ verification_date: 'desc' }, { request_id: 'desc' }],
      select: APARTMENT_VERIFICATION_SELECT,
    });
  }

  private async markRequestCancelled(
    input: {
      readonly requestId: bigint;
      readonly actorUserId: bigint;
      readonly accessMode: 'privileged' | 'owner' | 'assigned_staff';
      readonly action: 'cancel' | 'reject';
      readonly cancelledAt: Date;
      readonly cancelReason?: string | undefined;
      readonly assignmentClosureReason?: string | undefined;
    },
    tx?: Prisma.TransactionClient,
  ): Promise<VerificationRequestRecord> {
    const db: DbClient = tx ?? this.prisma;
    try {
      const rows = await db.$queryRaw<AssignedVerificationRawRow[]>`
        SELECT
          id,
          apartment_id,
          assignment_id,
          status,
          requested_date,
          notes,
          cancelled_at,
          cancel_reason,
          created_at,
          updated_at
        FROM cancel_verification_request(
          ${input.requestId}::bigint,
          ${input.actorUserId}::bigint,
          ${input.accessMode}::text,
          ${input.action}::text,
          ${input.cancelledAt}::timestamptz,
          ${input.cancelReason ?? null}::text,
          ${input.assignmentClosureReason ?? null}::text
        )
      `;

      const row = rows[0];
      if (!row) {
        throw DomainError.notFound(
          'VERIFICATION_REQUEST_NOT_FOUND',
          'Verification request not found.',
        );
      }

      return mapRawVerificationRequest(row);
    } catch (error: unknown) {
      mapVerificationPersistenceError(error);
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

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

function mapRawVerificationRequest(
  row: AssignedVerificationRawRow,
  verification: ApartmentVerificationRecord | null = null,
): VerificationRequestRecord {
  return {
    id: BigInt(row.id),
    apartment_id: BigInt(row.apartment_id),
    assignment_id:
      row.assignment_id !== null ? BigInt(row.assignment_id) : null,
    status: row.status,
    requested_date:
      row.requested_date !== null ? toDate(row.requested_date) : null,
    notes: row.notes,
    cancelled_at: row.cancelled_at !== null ? toDate(row.cancelled_at) : null,
    cancel_reason: row.cancel_reason,
    created_at: toDate(row.created_at),
    updated_at: toDate(row.updated_at),
    apartment_verifications: verification,
  };
}

function mapVerificationFunctionError(error: unknown): void {
  throwIfOperationsPgRaiseError(error);

  const rawMessage = parsePgRaiseMessage(error);
  if (!rawMessage) {
    return;
  }

  const tokenMatch = /([A-Z_]+(?::[a-z0-9_]+)*)/.exec(rawMessage);
  const [code, arg1, arg2] = (tokenMatch?.[1] ?? rawMessage).split(':');

  switch (code) {
    case 'VERIFICATION_REQUEST_NOT_FOUND':
      throw DomainError.notFound(
        'VERIFICATION_REQUEST_NOT_FOUND',
        'Verification request not found.',
      );
    case 'VERIFICATION_ACCESS_DENIED':
      if (arg1 === 'staff') {
        throw DomainError.forbidden(
          'VERIFICATION_ACCESS_DENIED',
          'You are not assigned to this verification request.',
        );
      }
      throw DomainError.forbidden(
        'VERIFICATION_ACCESS_DENIED',
        'You do not have permission to access this verification request.',
      );
    case 'INVALID_VERIFICATION_TRANSITION':
      if (arg1 && arg2) {
        throw DomainError.unprocessable(
          'INVALID_VERIFICATION_TRANSITION',
          `Cannot ${arg1} verification request in '${arg2}' status.`,
        );
      }
      if (arg1) {
        throw DomainError.unprocessable(
          'INVALID_VERIFICATION_TRANSITION',
          `Cannot assign verification request in '${arg1}' status.`,
        );
      }
      return;
    default:
      return;
  }
}

function mapVerificationPersistenceError(error: unknown): never {
  if (error instanceof DomainError) {
    throw error;
  }

  mapVerificationFunctionError(error);

  const dbError = parsePrismaError(error);
  if (!dbError) {
    throw error;
  }

  if (dbError.kind === 'UNIQUE') {
    if (dbError.target.includes('uq_verification_requests_open_apartment')) {
      throw DomainError.conflict(
        'VERIFICATION_REQUEST_ALREADY_OPEN',
        'An open verification request already exists for this apartment.',
        { field: 'apartment_id' },
      );
    }
    if (dbError.target.includes('uq_verification_requests_assignment')) {
      throw DomainError.conflict(
        'VERIFICATION_ASSIGNMENT_CONFLICT',
        'This assignment is already linked to another verification request.',
        { field: 'assignment_id' },
      );
    }
    if (dbError.target.includes('pk_apartment_verifications')) {
      throw DomainError.conflict(
        'APARTMENT_ALREADY_VERIFIED',
        'This verification request has already been verified.',
      );
    }
    throw DomainError.conflict(
      'CONFLICT',
      'A conflicting verification record already exists.',
    );
  }

  if (dbError.kind === 'FOREIGN_KEY') {
    if (dbError.target.includes('fk_verification_requests_apartment')) {
      throw DomainError.notFound('APARTMENT_NOT_FOUND', 'Apartment not found.');
    }
    if (dbError.target.includes('fk_verification_requests_assignment')) {
      throw DomainError.notFound(
        'ASSIGNMENT_NOT_FOUND',
        'Staff assignment not found.',
      );
    }
    if (dbError.target.includes('fk_staff_assignments_assigned_by')) {
      throw DomainError.forbidden(
        'MODERATOR_NOT_FOUND',
        'Moderator record not found.',
      );
    }
    if (dbError.target.includes('fk_apartment_verifications_request')) {
      throw DomainError.notFound(
        'VERIFICATION_REQUEST_NOT_FOUND',
        'Verification request not found.',
      );
    }
    throw DomainError.notFound(
      'RESOURCE_NOT_FOUND',
      'Referenced record was not found.',
    );
  }

  if (dbError.kind === 'CHECK') {
    if (dbError.target.includes('chk_verification_requests_')) {
      throw DomainError.unprocessable(
        'INVALID_VERIFICATION_STATE',
        'Verification request violates database state constraints.',
      );
    }
    throw DomainError.validation(
      'CONSTRAINT_VIOLATION',
      'Input violates database constraints.',
    );
  }

  if (dbError.kind === 'NOT_FOUND') {
    throw DomainError.notFound(
      'VERIFICATION_REQUEST_NOT_FOUND',
      'Verification request not found.',
    );
  }

  throw error;
}
