import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { DomainError } from '../../../../shared/errors/index.js';
import type {
  AuthenticatedUser,
  AuthUserRole,
} from '../../../identity/public/auth.types.js';
import { OperationsFacade } from '../../../operations/operations.facade.js';
import {
  ApartmentVerificationResponseDto,
  AssignVerificationDto,
  CancelVerificationRequestDto,
  CreateVerificationRequestDto,
  ListApartmentVerificationRequestsQueryDto,
  ListApartmentVerificationsResponseDto,
  ListModerationVerificationRequestsQueryDto,
  ListStaffVerificationRequestsQueryDto,
  ListVerificationRequestsResponseDto,
  RejectVerificationRequestDto,
  VerificationRequestResponseDto,
  VerifyApartmentDto,
} from './dto/verification.dto.js';
import { VerificationRepository } from './verification.repository.js';
import type {
  ApartmentVerificationRecord,
  KeysetCursorInput,
  VerificationRequestAccessRecord,
  VerificationRequestRecord,
} from './verification.types.js';

/** Staff inspection findings, verification request lifecycle, and prerequisites for listing publication. */
@Injectable()
export class VerificationService {
  constructor(
    @Inject(VerificationRepository)
    private readonly repository: VerificationRepository,
    @Inject(OperationsFacade)
    private readonly operationsFacade: OperationsFacade,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  async createVerificationRequest(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
    dto: CreateVerificationRequestDto,
  ): Promise<VerificationRequestResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    const landlordId = await this.assertApartmentOwner(apartmentId, user);

    const created = await this.repository.createVerificationRequest({
      apartmentId,
      ...(dto.requested_date !== undefined
        ? { requestedDate: new Date(dto.requested_date) }
        : {}),
      ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
    });

    this.logger.log(
      {
        landlordId: landlordId.toString(),
        requestId: created.id.toString(),
        apartmentId: apartmentIdRaw,
      },
      'Apartment verification request created',
    );
    return toVerificationRequestDto(created);
  }

  async listApartmentVerificationRequests(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
    query: ListApartmentVerificationRequestsQueryDto,
  ): Promise<ListVerificationRequestsResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    await this.assertApartmentReadAccess(apartmentId, user, [
      'moderator',
      'admin',
    ]);

    const cursor = parseKeysetCursor(query);
    const page = await this.repository.findApartmentVerificationRequestsKeyset({
      apartmentId,
      cursor,
      limit: query.limit,
    });

    return ListVerificationRequestsResponseDto.create({
      items: page.items.map(toVerificationRequestDto),
      next_cursor: toNextCursorDto(page.nextCursor),
    } satisfies ListVerificationRequestsResponseDto);
  }

  async getVerificationRequestById(
    user: AuthenticatedUser,
    requestIdRaw: string,
  ): Promise<VerificationRequestResponseDto> {
    const requestId = parseBigIntId(requestIdRaw, 'requestId');
    await this.assertVerificationRequestAccess(requestId, user, [
      'moderator',
      'admin',
    ]);

    const request =
      await this.repository.findVerificationRequestById(requestId);
    if (!request) {
      throw DomainError.notFound(
        'VERIFICATION_REQUEST_NOT_FOUND',
        'Verification request not found.',
      );
    }

    return toVerificationRequestDto(request);
  }

  async cancelVerificationRequest(
    user: AuthenticatedUser,
    requestIdRaw: string,
    dto: CancelVerificationRequestDto,
  ): Promise<VerificationRequestResponseDto> {
    const requestId = parseBigIntId(requestIdRaw, 'requestId');
    const callerId = parseBigIntUserId(user.userId);

    const cancelled = await this.repository.runInTransaction(async (tx) => {
      const access = await this.repository.findVerificationRequestAccessInfo(
        requestId,
        tx,
      );
      if (!access) {
        throw DomainError.notFound(
          'VERIFICATION_REQUEST_NOT_FOUND',
          'Verification request not found.',
        );
      }

      assertOwnerOrRole(access, callerId, user, ['moderator', 'admin']);

      if (access.status !== 'pending' && access.status !== 'assigned') {
        throw DomainError.unprocessable(
          'INVALID_VERIFICATION_TRANSITION',
          `Cannot cancel verification request in '${access.status}' status.`,
        );
      }

      if (access.assignment_id !== null) {
        await this.operationsFacade.cancelAssignment(
          {
            assignmentId: access.assignment_id,
            actorUserId: callerId,
            closureReason:
              dto.cancel_reason ?? 'Verification request cancelled',
          },
          tx,
        );
      }

      return this.repository.cancelVerificationRequest(
        {
          requestId,
          cancelledAt: new Date(),
          ...(dto.cancel_reason !== undefined
            ? { cancelReason: dto.cancel_reason }
            : {}),
        },
        tx,
      );
    });

    this.logger.log(
      {
        actorId: callerId.toString(),
        requestId: requestIdRaw,
        apartmentId: cancelled.apartment_id.toString(),
      },
      'Verification request cancelled',
    );
    return toVerificationRequestDto(cancelled);
  }

  async listModerationVerificationRequests(
    user: AuthenticatedUser,
    query: ListModerationVerificationRequestsQueryDto,
  ): Promise<ListVerificationRequestsResponseDto> {
    assertRole(user, ['moderator', 'admin']);
    const cursor = parseKeysetCursor(query);

    const page = await this.repository.findModerationVerificationRequestsKeyset(
      {
        ...(query.status !== undefined ? { status: query.status } : {}),
        ...(query.apartment_id !== undefined
          ? { apartmentId: parseBigIntId(query.apartment_id, 'apartment_id') }
          : {}),
        ...(query.created_from !== undefined
          ? { createdFrom: new Date(query.created_from) }
          : {}),
        ...(query.created_to !== undefined
          ? { createdTo: new Date(query.created_to) }
          : {}),
        cursor,
        limit: query.limit,
      },
    );

    return ListVerificationRequestsResponseDto.create({
      items: page.items.map(toVerificationRequestDto),
      next_cursor: toNextCursorDto(page.nextCursor),
    } satisfies ListVerificationRequestsResponseDto);
  }

  async assignVerificationRequest(
    user: AuthenticatedUser,
    requestIdRaw: string,
    dto: AssignVerificationDto,
  ): Promise<VerificationRequestResponseDto> {
    const callerId = assertRole(user, ['moderator', 'admin']);
    const requestId = parseBigIntId(requestIdRaw, 'requestId');
    const staffId = parseBigIntId(dto.staff_id, 'staff_id');
    const isModerator = hasAnyRole(user, ['moderator']);

    const assigned = await this.repository.runInTransaction(async (tx) => {
      const access = await this.repository.findVerificationRequestAccessInfo(
        requestId,
        tx,
      );
      if (!access) {
        throw DomainError.notFound(
          'VERIFICATION_REQUEST_NOT_FOUND',
          'Verification request not found.',
        );
      }

      if (access.status !== 'pending') {
        throw DomainError.unprocessable(
          'INVALID_VERIFICATION_TRANSITION',
          `Cannot assign verification request in '${access.status}' status.`,
        );
      }

      const assignment = await this.operationsFacade.createAssignment(
        {
          staffId,
          concernCode: 'verification',
          actorUserId: callerId,
          ...(isModerator ? { assignedByModId: callerId } : {}),
          priority: dto.priority,
          ...(dto.scheduled_start !== undefined
            ? { scheduledStart: new Date(dto.scheduled_start) }
            : {}),
          ...(dto.scheduled_end !== undefined
            ? { scheduledEnd: new Date(dto.scheduled_end) }
            : {}),
          ...(dto.due_at !== undefined ? { dueAt: new Date(dto.due_at) } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
        },
        tx,
      );

      return this.repository.assignVerificationRequest(
        {
          requestId,
          assignmentId: assignment.assignmentId,
        },
        tx,
      );
    });

    this.logger.log(
      {
        actorId: callerId.toString(),
        requestId: requestIdRaw,
        assignmentId: assigned.assignment_id?.toString(),
        staffId: dto.staff_id,
      },
      'Verification request assigned to field staff',
    );
    return toVerificationRequestDto(assigned);
  }

  async listStaffVerificationRequests(
    user: AuthenticatedUser,
    query: ListStaffVerificationRequestsQueryDto,
  ): Promise<ListVerificationRequestsResponseDto> {
    const staffId = assertRole(user, ['staff']);
    const cursor = parseKeysetCursor(query);

    const assignments = await this.operationsFacade.listStaffAssignments({
      staffId,
      concernCode: 'verification',
    });
    const assignmentIds = assignments.map((item) => item.assignmentId);

    const page = await this.repository.findStaffVerificationRequestsKeyset({
      assignmentIds,
      ...(query.status !== undefined ? { status: query.status } : {}),
      cursor,
      limit: query.limit,
    });

    return ListVerificationRequestsResponseDto.create({
      items: page.items.map(toVerificationRequestDto),
      next_cursor: toNextCursorDto(page.nextCursor),
    } satisfies ListVerificationRequestsResponseDto);
  }

  async getStaffVerificationRequestById(
    user: AuthenticatedUser,
    requestIdRaw: string,
  ): Promise<VerificationRequestResponseDto> {
    const callerId = assertRole(user, ['staff', 'moderator', 'admin']);
    const requestId = parseBigIntId(requestIdRaw, 'requestId');

    const access =
      await this.repository.findVerificationRequestAccessInfo(requestId);
    if (!access) {
      throw DomainError.notFound(
        'VERIFICATION_REQUEST_NOT_FOUND',
        'Verification request not found.',
      );
    }

    await this.assertStaffOrModAccess(access, callerId, user);

    const request =
      await this.repository.findVerificationRequestById(requestId);
    if (!request) {
      throw DomainError.notFound(
        'VERIFICATION_REQUEST_NOT_FOUND',
        'Verification request not found.',
      );
    }

    return toVerificationRequestDto(request);
  }

  async verifyVerificationRequest(
    user: AuthenticatedUser,
    requestIdRaw: string,
    dto: VerifyApartmentDto,
  ): Promise<VerificationRequestResponseDto> {
    const callerId = assertRole(user, ['staff', 'moderator', 'admin']);
    const requestId = parseBigIntId(requestIdRaw, 'requestId');

    const verified = await this.repository.runInTransaction(async (tx) => {
      const access = await this.repository.findVerificationRequestAccessInfo(
        requestId,
        tx,
      );
      if (!access) {
        throw DomainError.notFound(
          'VERIFICATION_REQUEST_NOT_FOUND',
          'Verification request not found.',
        );
      }

      await this.assertStaffOrModAccess(access, callerId, user);

      if (access.status !== 'assigned' || access.assignment_id === null) {
        throw DomainError.unprocessable(
          'INVALID_VERIFICATION_TRANSITION',
          `Cannot verify verification request in '${access.status}' status.`,
        );
      }

      const verificationDate =
        dto.verification_date !== undefined
          ? new Date(dto.verification_date)
          : new Date();

      const completed = await this.repository.completeVerificationWithReport(
        {
          requestId,
          verificationDate,
          ...(dto.findings !== undefined ? { findings: dto.findings } : {}),
        },
        tx,
      );

      await this.operationsFacade.completeAssignment(
        {
          assignmentId: access.assignment_id,
          actorUserId: callerId,
          ...(dto.findings !== undefined
            ? { outcomeSummary: dto.findings }
            : {}),
        },
        tx,
      );

      return completed;
    });

    this.logger.log(
      {
        actorId: callerId.toString(),
        requestId: requestIdRaw,
        apartmentId: verified.apartment_id.toString(),
        assignmentId: verified.assignment_id?.toString(),
      },
      'Apartment verification passed',
    );
    return toVerificationRequestDto(verified);
  }

  async rejectVerificationRequest(
    user: AuthenticatedUser,
    requestIdRaw: string,
    dto: RejectVerificationRequestDto,
  ): Promise<VerificationRequestResponseDto> {
    const callerId = assertRole(user, ['staff', 'moderator', 'admin']);
    const requestId = parseBigIntId(requestIdRaw, 'requestId');

    const rejected = await this.repository.runInTransaction(async (tx) => {
      const access = await this.repository.findVerificationRequestAccessInfo(
        requestId,
        tx,
      );
      if (!access) {
        throw DomainError.notFound(
          'VERIFICATION_REQUEST_NOT_FOUND',
          'Verification request not found.',
        );
      }

      await this.assertStaffOrModAccess(access, callerId, user);

      if (access.status !== 'pending' && access.status !== 'assigned') {
        throw DomainError.unprocessable(
          'INVALID_VERIFICATION_TRANSITION',
          `Cannot reject verification request in '${access.status}' status.`,
        );
      }

      if (access.assignment_id !== null) {
        await this.operationsFacade.cancelAssignment(
          {
            assignmentId: access.assignment_id,
            actorUserId: callerId,
            closureReason: dto.reason,
          },
          tx,
        );
      }

      return this.repository.rejectVerificationRequest(
        {
          requestId,
          cancelledAt: new Date(),
          cancelReason: dto.reason,
        },
        tx,
      );
    });

    this.logger.log(
      {
        actorId: callerId.toString(),
        requestId: requestIdRaw,
        apartmentId: rejected.apartment_id.toString(),
      },
      'Verification request rejected',
    );
    return toVerificationRequestDto(rejected);
  }

  async listApartmentVerifications(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
  ): Promise<ListApartmentVerificationsResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    await this.assertApartmentReadAccess(apartmentId, user, [
      'staff',
      'moderator',
      'admin',
    ]);

    const items = await this.repository.findApartmentVerifications(apartmentId);

    return ListApartmentVerificationsResponseDto.create({
      items: items.map(toApartmentVerificationDto),
    } satisfies ListApartmentVerificationsResponseDto);
  }

  async getLatestApartmentVerification(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
  ): Promise<ApartmentVerificationResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    await this.assertApartmentReadAccess(apartmentId, user, [
      'staff',
      'moderator',
      'admin',
    ]);

    const latest =
      await this.repository.findLatestApartmentVerification(apartmentId);
    if (!latest) {
      throw DomainError.notFound(
        'VERIFICATION_NOT_FOUND',
        'Apartment has no passed verification record.',
      );
    }

    return toApartmentVerificationDto(latest);
  }

  private async assertApartmentOwner(
    apartmentId: bigint,
    user: AuthenticatedUser,
  ): Promise<bigint> {
    const callerId = assertRole(user, ['landlord']);
    const apartment =
      await this.repository.findApartmentAccessInfo(apartmentId);

    if (!apartment) {
      throw DomainError.notFound('APARTMENT_NOT_FOUND', 'Apartment not found.');
    }

    if (apartment.landlord_id !== callerId) {
      throw DomainError.forbidden(
        'APARTMENT_ACCESS_DENIED',
        'You do not have permission to request verification for this apartment.',
      );
    }

    return callerId;
  }

  private async assertApartmentReadAccess(
    apartmentId: bigint,
    user: AuthenticatedUser,
    allowedRoles: readonly AuthUserRole[],
  ): Promise<bigint> {
    const callerId = parseBigIntUserId(user.userId);
    const apartment =
      await this.repository.findApartmentAccessInfo(apartmentId);

    if (!apartment) {
      throw DomainError.notFound('APARTMENT_NOT_FOUND', 'Apartment not found.');
    }

    if (apartment.landlord_id !== callerId && !hasAnyRole(user, allowedRoles)) {
      throw DomainError.forbidden(
        'APARTMENT_ACCESS_DENIED',
        'You do not have permission to access this apartment.',
      );
    }

    return callerId;
  }

  private async assertVerificationRequestAccess(
    requestId: bigint,
    user: AuthenticatedUser,
    allowedRoles: readonly AuthUserRole[],
  ): Promise<{
    readonly callerId: bigint;
    readonly access: VerificationRequestAccessRecord;
  }> {
    const callerId = parseBigIntUserId(user.userId);
    const access =
      await this.repository.findVerificationRequestAccessInfo(requestId);

    if (!access) {
      throw DomainError.notFound(
        'VERIFICATION_REQUEST_NOT_FOUND',
        'Verification request not found.',
      );
    }

    assertOwnerOrRole(access, callerId, user, allowedRoles);
    return { callerId, access };
  }

  private async assertStaffOrModAccess(
    access: VerificationRequestAccessRecord,
    callerId: bigint,
    user: AuthenticatedUser,
  ): Promise<void> {
    if (hasAnyRole(user, ['moderator', 'admin'])) {
      return;
    }

    if (access.assignment_id === null) {
      throw DomainError.forbidden(
        'VERIFICATION_ACCESS_DENIED',
        'You are not assigned to this verification request.',
      );
    }

    const assignment = await this.operationsFacade.getAssignmentSummary(
      access.assignment_id,
    );
    if (!assignment || assignment.staffId !== callerId) {
      throw DomainError.forbidden(
        'VERIFICATION_ACCESS_DENIED',
        'You are not assigned to this verification request.',
      );
    }
  }
}

function assertOwnerOrRole(
  access: VerificationRequestAccessRecord,
  callerId: bigint,
  user: AuthenticatedUser,
  allowedRoles: readonly AuthUserRole[],
): void {
  const isOwner = access.apartments.landlord_id === callerId;
  if (!isOwner && !hasAnyRole(user, allowedRoles)) {
    throw DomainError.forbidden(
      'VERIFICATION_ACCESS_DENIED',
      'You do not have permission to access this verification request.',
    );
  }
}

function parseBigIntUserId(userId: string): bigint {
  if (!/^[1-9]\d*$/.test(userId)) {
    throw DomainError.unauthorized(
      'INVALID_OR_EXPIRED_ACCESS_TOKEN',
      'Access token is invalid or has expired.',
    );
  }
  return BigInt(userId);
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

function hasAnyRole(
  user: AuthenticatedUser,
  allowedRoles: readonly AuthUserRole[],
): boolean {
  return (
    allowedRoles.includes(user.roleType) ||
    user.roles.some((role) => allowedRoles.includes(role))
  );
}

function assertRole(
  user: AuthenticatedUser,
  allowedRoles: readonly AuthUserRole[],
): bigint {
  const callerId = parseBigIntUserId(user.userId);
  if (!hasAnyRole(user, allowedRoles)) {
    throw DomainError.forbidden(
      'INSUFFICIENT_ROLE',
      'You do not have permission to perform this action.',
    );
  }
  return callerId;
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

function toApartmentVerificationDto(
  record: ApartmentVerificationRecord,
): ApartmentVerificationResponseDto {
  return ApartmentVerificationResponseDto.create({
    request_id: record.request_id.toString(),
    verification_date: record.verification_date.toISOString(),
    result: record.result,
    findings: record.findings,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  } satisfies ApartmentVerificationResponseDto);
}

function toVerificationRequestDto(
  record: VerificationRequestRecord,
): VerificationRequestResponseDto {
  return VerificationRequestResponseDto.create({
    request_id: record.id.toString(),
    apartment_id: record.apartment_id.toString(),
    assignment_id:
      record.assignment_id !== null ? record.assignment_id.toString() : null,
    status: record.status,
    requested_date: record.requested_date
      ? record.requested_date.toISOString()
      : null,
    notes: record.notes,
    cancelled_at: record.cancelled_at
      ? record.cancelled_at.toISOString()
      : null,
    cancel_reason: record.cancel_reason,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
    verification: record.apartment_verifications
      ? toApartmentVerificationDto(record.apartment_verifications)
      : null,
  } satisfies VerificationRequestResponseDto);
}
