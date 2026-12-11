import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { parsePrismaError } from '../../../../platform/database/prisma-error.mapper.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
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
      return await db.verification_requests.update({
        where: { id: input.requestId },
        data: {
          assignment_id: input.assignmentId,
          status: 'assigned',
        },
        select: VERIFICATION_REQUEST_SELECT,
      });
    } catch (error: unknown) {
      mapVerificationPersistenceError(error);
    }
  }

  async cancelVerificationRequest(
    input: CancelVerificationRequestInput,
    tx?: Prisma.TransactionClient,
  ): Promise<VerificationRequestRecord> {
    return this.markRequestCancelled(
      input.requestId,
      input.cancelledAt,
      input.cancelReason,
      tx,
    );
  }

  async rejectVerificationRequest(
    input: RejectVerificationRequestInput,
    tx?: Prisma.TransactionClient,
  ): Promise<VerificationRequestRecord> {
    return this.markRequestCancelled(
      input.requestId,
      input.cancelledAt,
      input.cancelReason,
      tx,
    );
  }

  async completeVerificationWithReport(
    input: CompleteVerificationInput,
    tx?: Prisma.TransactionClient,
  ): Promise<VerificationRequestRecord> {
    const db: DbClient = tx ?? this.prisma;
    try {
      await db.apartment_verifications.create({
        data: {
          request_id: input.requestId,
          verification_date: input.verificationDate,
          result: 'passed',
          findings: input.findings ?? null,
        },
        select: { request_id: true },
      });

      return await db.verification_requests.update({
        where: { id: input.requestId },
        data: {
          status: 'completed',
        },
        select: VERIFICATION_REQUEST_SELECT,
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
    requestId: bigint,
    cancelledAt: Date,
    cancelReason: string | undefined,
    tx?: Prisma.TransactionClient,
  ): Promise<VerificationRequestRecord> {
    const db: DbClient = tx ?? this.prisma;
    try {
      return await db.verification_requests.update({
        where: { id: requestId },
        data: {
          status: 'cancelled',
          cancelled_at: cancelledAt,
          cancel_reason: cancelReason ?? null,
        },
        select: VERIFICATION_REQUEST_SELECT,
      });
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

function mapVerificationPersistenceError(error: unknown): never {
  if (error instanceof DomainError) {
    throw error;
  }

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
